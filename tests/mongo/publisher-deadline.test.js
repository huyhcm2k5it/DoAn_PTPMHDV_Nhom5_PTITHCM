const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const { mongoHarness } = require('./test-harness');
const { ensurePatientStorage } = require('../../services/patient/src/dbs/indexes');
const {
  publishPatientOutboxBatch,
} = require('../../services/patient/src/workers/outbox-publisher.worker');
const {
  publishOutboxBatch,
} = require('../../services/appointment/src/workers/outbox-publisher.worker');
const {
  publishPharmacyOutboxBatch,
} = require('../../services/pharmacy/src/workers/outbox-publisher.worker');
const { createOutboxPublishJob } = require('../../mongo/confirmed-publish');
const { startBackgroundJobs } = require('../../mongo/background-jobs');
const h = mongoHarness(ensurePatientStorage, 'patient_db');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function channel() {
  const c = new EventEmitter();
  c.assertExchange = async () => {};
  c.publish = () => {};
  c.waitForConfirms = async () => {};
  c.close = async () => {
    c.emit('close');
  };
  return c;
}
for (const [owner, publish, type] of [
  ['patient', publishPatientOutboxBatch, 'PatientAccessChanged'],
  ['appointment', publishOutboxBatch, 'AppointmentChanged'],
  ['pharmacy', publishPharmacyOutboxBatch, 'MedicationHoldChanged'],
]) {
  for (const fault of ['confirm', 'assert', 'nack'])
    test(`${owner}: ${fault} keeps pending; late completion cannot publish; retry preserves ID`, async () => {
      const id = randomUUID(),
        now = new Date();
      await h.connection.collection('outbox').insertOne({
        message_id: id,
        message_kind: 'EVENT',
        message_type: type,
        schema_version: 1,
        producer: owner,
        aggregate_id: randomUUID(),
        aggregate_version: 1,
        correlation_id: randomUUID(),
        occurred_at: now,
        payload: {},
        published_at: null,
      });
      const c = channel();
      let release;
      const gate = new Promise((r) => {
        release = r;
      });
      let sent = 0,
        closed = 0;
      c.publish = () => {
        sent++;
      };
      c.close = async () => {
        closed++;
      };
      if (fault === 'confirm') c.waitForConfirms = () => gate;
      else if (fault === 'assert') c.assertExchange = () => gate;
      else
        c.waitForConfirms = async () => {
          throw new Error('NACK');
        };
      await assert.rejects(
        publish({ connection: h.connection, channel: c, now, publishTimeoutMs: 40 }),
        fault === 'nack' ? /NACK/ : { code: 'OUTBOX_PUBLISH_TIMEOUT' },
      );
      let row = await h.connection.collection('outbox').findOne({ message_id: id });
      assert.equal(row.published_at, null);
      assert.equal(row.claim_worker_id, null);
      assert.equal(row.attempts, 1);
      assert(row.next_attempt_at instanceof Date);
      release();
      await sleep(15);
      row = await h.connection.collection('outbox').findOne({ message_id: id });
      assert.equal(row.published_at, null);
      assert.equal(c.listenerCount('return'), 0);
      if (fault === 'assert') assert.equal(sent, 0);
      if (fault !== 'nack') assert.equal(closed, 1);
      const good = channel();
      let retriedId;
      good.publish = (_e, _k, _b, p) => {
        retriedId = p.messageId;
      };
      assert.equal(
        await publish({
          connection: h.connection,
          channel: good,
          now: new Date(now.getTime() + 6000),
        }),
        1,
      );
      assert.equal(retriedId, id);
    });
}
test('publisher replaces failed channel while independent expiry keeps running without overlap', async () => {
  let created = 0,
    expiry = 0,
    active = 0,
    peak = 0;
  const channels = [];
  const broker = {
    createConfirmChannel: async () => {
      created++;
      const c = channel();
      channels.push(c);
      return c;
    },
  };
  const publisher = createOutboxPublishJob({
    broker,
    publishBatch: async () => {
      throw new Error('NACK');
    },
  });
  await assert.rejects(publisher.run(), /NACK/);
  await assert.rejects(publisher.run(), /NACK/);
  assert.equal(created, 2);
  assert.notEqual(channels[0], channels[1]);
  await publisher.close();
  const stuck = createOutboxPublishJob({
    broker,
    timeoutMs: 40,
    publishBatch: async (c) => {
      const { confirmedPublish } = require('../../mongo/confirmed-publish');
      c.waitForConfirms = () => new Promise(() => {});
      await confirmedPublish(c, async () => {}, 40);
    },
  });
  const publishing = startBackgroundJobs({ intervalMs: 5, jobs: [stuck.run], onError: () => {} });
  const expiryJobs = startBackgroundJobs({
    intervalMs: 2,
    jobs: [
      async () => {
        active++;
        peak = Math.max(active, peak);
        expiry++;
        await sleep(5);
        active--;
      },
    ],
  });
  await sleep(95);
  await Promise.all([publishing.close(), expiryJobs.close()]);
  await stuck.close();
  assert(expiry >= 3);
  assert.equal(peak, 1);
});
