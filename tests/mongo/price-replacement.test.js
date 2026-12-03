const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { mongoHarness } = require('./test-harness');
const { ensureAppointmentStorage } = require('../../services/appointment/src/dbs/indexes');
const { applyCatalogChanged, resolveCatalogPrice } = require('../../mongo/catalog-projection');
const h = mongoHarness(ensureAppointmentStorage, 'appointment_db');
test('real Catalog replacement events keep immutable snapshots and switch EXAM/LAB/MEDICINE quotes at the boundary', async () => {
  const path =
    process.env.PRICE_CHANGE_EVIDENCE_FILE ||
    require('node:path').resolve(__dirname, '../fixtures/catalog-price-replacement.json');
  const evidence = JSON.parse(readFileSync(path));
  const before = new Date(evidence.beforeAt),
    at = new Date(evidence.changeAt),
    old = evidence.oldPrice;
  // Reverse delivery exercises the same shared consumer used by Appointment and Pharmacy.
  for (const message of [...evidence.events].reverse())
    await applyCatalogChanged({ connection: h.connection, message, now: before });
  const sequence = evidence.events.at(-1).payload.streamSequence;
  async function heartbeat(now) {
    const cp = {
      ...evidence.events[0],
      messageId: require('node:crypto').randomUUID(),
      aggregateId: '00000000-0000-4000-8000-000000000000',
      aggregateVersion: 1,
      payload: {
        entityType: 'STREAM',
        entityId: '00000000-0000-4000-8000-000000000000',
        entityVersion: 1,
        mode: 'CHECKPOINT',
        streamSequence: sequence,
        effectiveAt: now.toISOString(),
        fullSnapshot: { sequence, at: now.toISOString() },
      },
    };
    await applyCatalogChanged({ connection: h.connection, message: cp, now });
  }
  await heartbeat(before);
  const frozen = await resolveCatalogPrice(h.connection, old.itemId, { now: before });
  assert.equal(frozen.amountVnd, 95000);
  assert.equal(frozen.priceVersionId, old.priceVersionId);
  const stored = JSON.stringify(frozen);
  await heartbeat(at);
  const quote = await resolveCatalogPrice(h.connection, old.itemId, { now: at });
  assert.equal(quote.amountVnd, 125000);
  assert.notEqual(quote.priceVersionId, old.priceVersionId);
  assert.equal(JSON.stringify(frozen), stored, 'a locked quote must not be repriced');
  const oldRow = await h.connection
    .collection('catalog_projection')
    .findOne({ entityId: old.priceVersionId });
  assert.deepEqual(
    {
      ...oldRow.fullSnapshot,
      effectiveFrom: new Date(oldRow.fullSnapshot.effectiveFrom).toISOString(),
    },
    { ...old, effectiveFrom: new Date(old.effectiveFrom).toISOString() },
  );
  const justBefore = new Date(at.getTime() - 1);
  await heartbeat(justBefore);
  const lastOld = await resolveCatalogPrice(h.connection, old.itemId, { now: justBefore });
  assert.equal(lastOld.amountVnd, 95000);
  assert.equal(lastOld.expiresAt, at.toISOString());
  // Delayed duplicate UPSERT cannot resurrect the withdrawn version.
  const tombstone = evidence.events.find((e) => e.payload.entityId === old.priceVersionId);
  const delayed = {
    ...tombstone,
    messageId: require('node:crypto').randomUUID(),
    aggregateVersion: old.revision,
    payload: {
      ...tombstone.payload,
      entityVersion: old.revision,
      mode: 'UPSERT',
      effectiveAt: old.effectiveFrom,
      streamSequence: sequence + 1,
    },
  };
  await applyCatalogChanged({ connection: h.connection, message: delayed, now: at });
  assert.equal(
    +new Date(
      (
        await h.connection
          .collection('catalog_projection')
          .findOne({ entityId: old.priceVersionId })
      ).withdrawnAt,
    ),
    +at,
  );
});
