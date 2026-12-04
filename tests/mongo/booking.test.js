const {
  getAppointmentRepository,
} = require('../../services/appointment/src/services/appointment.repository');
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { ensureAppointmentStorage } = require('../../services/appointment/src/dbs/indexes.js');
const {
  getScheduleModel,
  getSlotModel,
} = require('../../services/appointment/src/models/appointment.model.js');
const { createApp: createAppointmentApp } = require('../../services/appointment/src/app.js');
const {
  createHold,
  releaseHold,
  expireHolds,
} = require('../../services/appointment/src/services/holds.service.js');
const {
  handleBillingMessage,
} = require('../../services/appointment/src/workers/billing-events.worker.js');
const {
  publishOutboxBatch,
} = require('../../services/appointment/src/workers/outbox-publisher.worker.js');
const {
  checkInAppointment,
  listTodayQueue,
  callNextQueueTicket,
  markNoShow,
} = require('../../services/appointment/src/services/queue.service.js');
const {
  createAppointment,
  rescheduleAppointment,
  cancelAppointment,
} = require('../../services/appointment/src/services/appointments.service.js');
const {
  getAppointmentModel,
  getQueueTicketModel,
} = require('../../services/appointment/src/models/appointment.model.js');
const {
  expirePendingAppointments,
} = require('../../services/appointment/src/workers/appointment-expiry.worker.js');

const ownerA = '11111111-1111-4111-8111-111111111111';
const patientA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const patientB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const doctor = '33333333-3333-4333-8333-333333333333';
const service = '44444444-4444-4444-8444-444444444444';

async function listen(app, t) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(
    () =>
      new Promise((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      ),
  );
  return 'http://127.0.0.1:' + server.address().port;
}

async function setup(t) {
  const mongod = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
    binary: { version: '8.0.16' },
  });
  const connection = await mongoose
    .createConnection(mongod.getUri(), {
      dbName: 'appointment_db',
      autoCreate: false,
      autoIndex: false,
      runtimeAdapters: { os: require('node:os') },
    })
    .asPromise();
  t.after(async () => {
    await connection.close();
    await mongod.stop();
  });
  await ensureAppointmentStorage(connection);
  await connection
    .collection('patient_access_projection')
    .insertOne({ patientId: patientA, ownerUserId: ownerA, active: true, policyVersion: 1 });
  await connection.collection('catalog_projection').insertOne({
    entityKey: 'DOCTOR:' + doctor,
    entityType: 'DOCTOR',
    entityId: doctor,
    active: true,
    entityVersion: 1,
    fullSnapshot: { id: doctor, identityUserId: doctor, departmentId: service, status: 'ACTIVE' },
  });
  const Schedule = getScheduleModel(connection);
  const Slot = getSlotModel(connection);
  await Schedule.create({
    id: 'schedule-1',
    doctorId: doctor,
    serviceId: service,
    startAt: new Date('2026-10-31T01:00:00Z'),
    endAt: new Date('2026-10-31T02:00:00Z'),
    status: 'OPEN',
  });
  await Slot.create({
    id: 'slot-1',
    scheduleId: 'schedule-1',
    startAt: new Date('2026-10-31T01:00:00Z'),
    endAt: new Date('2026-10-31T01:30:00Z'),
    capacity: 1,
    heldCount: 0,
    confirmedCount: 0,
  });
  const verifyBearerToken = async (token) =>
    token === 'a' ? { sub: ownerA, actorType: 'PATIENT' } : null;
  const authorizePatientAccess = async ({ authContext, patientId }) =>
    authContext.userId === ownerA && patientId === patientA;
  const base = await listen(
    createAppointmentApp({
      connection,
      verifyBearerToken,
      verifyAuthorizationLease: async (token, options) =>
        token === 'test-identity-lease'
          ? {
              tokenType: 'LEASE',
              action: options.action,
              sub: options.subject,
              tokenVersion: options.tokenVersion,
              iat: 1793404800,
              exp: 1793404830,
            }
          : null,
      authorizePatientAccess,
      now: () => new Date('2026-10-31T00:00:00Z'),
      resolvePriceSnapshot: async () => ({
        priceVersionId: 'price-1',
        amountVnd: 100000,
        currency: 'VND',
        pricingAt: '2026-10-30T00:00:00.000Z',
        expiresAt: '2026-11-01T00:00:00.000Z',
        snapshotHash: 'hash-1',
      }),
    }),
    t,
  );
  return { connection, Schedule, Slot, base };
}

test('twenty different patients competing for the final slot have exactly one winner', async (t) => {
  const { randomUUID } = require('node:crypto');
  const { connection, Slot } = await setup(t);
  const results = await Promise.allSettled(
    Array.from({ length: 20 }, () =>
      createHold({
        connection,
        patientId: randomUUID(),
        principalId: randomUUID(),
        slotId: 'slot-1',
        idempotencyKey: randomUUID(),
        now: new Date('2026-10-31T00:00:00Z'),
        resolvePriceSnapshot: async () => ({
          amountVnd: 100000,
          snapshotHash: 'contention-fixture',
          priceVersionId: 'price-1',
          currency: 'VND',
        }),
      }),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(rejected.length, 19);
  assert.ok(rejected.every((r) => r.reason.status === 409));
  const slot = await Slot.findOne({ id: 'slot-1' }).lean();
  assert.equal(slot.heldCount, 1);
  assert.equal(slot.confirmedCount, 0);
  assert.equal(await connection.collection('holds').countDocuments({ status: 'HELD' }), 1);
});

test('AP-008 reserves the last slot once and AP-009 releases it', async (t) => {
  const { connection, Slot, base } = await setup(t);
  const hold = await fetch(base + '/api/v1/appointment-holds', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '11111111-1111-4111-8111-111111111111',
    },
    body: JSON.stringify({ patientId: patientA, slotId: 'slot-1' }),
  });
  assert.equal(hold.status, 201);
  const payload = await hold.json();
  assert.equal(payload.data.state, 'HELD');
  assert.equal((await Slot.findOne({ id: 'slot-1' })).heldCount, 1);

  const replay = await fetch(base + '/api/v1/appointment-holds', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '11111111-1111-4111-8111-111111111111',
    },
    body: JSON.stringify({ patientId: patientA, slotId: 'slot-1' }),
  });
  assert.equal(replay.status, 201);
  assert.equal((await replay.json()).data.holdId, payload.data.holdId);
  const changedBody = await fetch(base + '/api/v1/appointment-holds', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '11111111-1111-4111-8111-111111111111',
    },
    body: JSON.stringify({ patientId: patientA, slotId: 'slot-other' }),
  });
  assert.equal(changedBody.status, 409);

  const conflict = await fetch(base + '/api/v1/appointment-holds', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '22222222-2222-4222-8222-222222222222',
    },
    body: JSON.stringify({ patientId: patientA, slotId: 'slot-1' }),
  });
  assert.equal(conflict.status, 409);
  const timeLocks = connection.collection('patient_time_locks');
  const locked = await timeLocks.findOne({ patientId: patientA });
  assert.deepEqual(
    Object.keys(locked)
      .filter((key) => key !== '_id')
      .sort(),
    ['intervals', 'patientId', 'version'],
  );
  assert.equal(locked.intervals[0].holdId, payload.data.holdId);
  assert.equal(locked.intervals[0].state, 'HELD');

  const release = await fetch(base + '/api/v1/appointment-holds/' + payload.data.holdId, {
    method: 'DELETE',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'idempotency-key': '33333333-3333-4333-8333-333333333333',
    },
  });
  assert.equal(release.status, 200);
  assert.deepEqual((await timeLocks.findOne({ patientId: patientA })).intervals, []);
  assert.equal((await Slot.findOne({ id: 'slot-1' })).heldCount, 0);
});

test('AP-010 consumes a hold into PENDING_PAYMENT and AP-011/AP-012 read it', async (t) => {
  const { connection, base } = await setup(t);
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: '44444444-4444-4444-8444-444444444444',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      pricingAt: '2026-10-30T00:00:00.000Z',
      expiresAt: '2026-11-01T00:00:00.000Z',
      snapshotHash: 'hash-1',
    }),
  });
  const appointment = await fetch(base + '/api/v1/appointments', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '55555555-5555-4555-8555-555555555555',
    },
    body: JSON.stringify({ holdId: created.holdId, patientId: patientA }),
  });
  assert.equal(appointment.status, 202);
  const accepted = await appointment.json();
  assert.equal(accepted.data.state, 'PENDING_PAYMENT');
  const savedHold = await connection.collection('holds').findOne({ id: created.holdId });
  assert.equal(savedHold.status, 'CONSUMED');
  assert.ok(savedHold.consumedAt instanceof Date);
  const appointmentReplay = await fetch(base + '/api/v1/appointments', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '55555555-5555-4555-8555-555555555555',
    },
    body: JSON.stringify({ holdId: created.holdId, patientId: patientA }),
  });
  assert.equal(appointmentReplay.status, 202);
  assert.equal((await appointmentReplay.json()).data.appointmentId, accepted.data.appointmentId);
  const detail = await (
    await fetch(base + '/api/v1/appointments/' + accepted.data.appointmentId, {
      headers: { authorization: 'Bearer a' },
    })
  ).json();
  assert.equal(detail.data.appointment.state, 'PENDING_PAYMENT');
  assert.equal(detail.data.appointment.chargeSync, 'PENDING');
  const list = await (
    await fetch(base + '/api/v1/patients/' + patientA + '/appointments', {
      headers: { authorization: 'Bearer a' },
    })
  ).json();
  assert.equal(list.data.total, 1);
  assert.equal(
    await connection.collection('outbox').countDocuments({ message_type: 'RequestCharge' }),
    1,
  );
});

test('expired holds return capacity exactly once', async (t) => {
  const { connection, Slot } = await setup(t);
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: '66666666-6666-4666-8666-666666666666',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'hash-1',
    }),
  });
  assert.equal((await Slot.findOne({ id: 'slot-1' })).heldCount, 1);
  const first = await expireHolds({
    connection,
    now: new Date('2026-10-31T00:11:00Z'),
    batchSize: 10,
  });
  const second = await expireHolds({
    connection,
    now: new Date('2026-10-31T00:12:00Z'),
    batchSize: 10,
  });
  assert.equal(first, 1);
  assert.equal(second, 0);
  assert.equal((await Slot.findOne({ id: 'slot-1' })).heldCount, 0);
});

test('hold fails closed when Catalog price projection is unavailable', async (t) => {
  const { connection, Slot } = await setup(t);
  await assert.rejects(
    createHold({
      connection,
      patientId: patientA,
      slotId: 'slot-1',
      principalId: ownerA,
      idempotencyKey: '66666666-6666-4666-8666-666666666667',
      now: new Date('2026-10-31T00:00:00Z'),
      resolvePriceSnapshot: async () => null,
    }),
    (error) => error.code === 'PRICE_PROJECTION_STALE' && error.status === 503,
  );
  assert.equal((await Slot.findOne({ id: 'slot-1' })).heldCount, 0);
});

test('patient overlap lock rejects a second overlapping slot but allows adjacent time', async (t) => {
  const { connection, Schedule, Slot } = await setup(t);
  await Schedule.create({
    id: 'schedule-2',
    doctorId: doctor,
    serviceId: service,
    startAt: new Date('2026-10-31T02:00:00Z'),
    endAt: new Date('2026-10-31T03:00:00Z'),
    status: 'OPEN',
  });
  await Slot.create({
    id: 'slot-2',
    scheduleId: 'schedule-2',
    startAt: new Date('2026-10-31T02:00:00Z'),
    endAt: new Date('2026-10-31T02:30:00Z'),
    capacity: 1,
    heldCount: 0,
    confirmedCount: 0,
  });
  const price = async () => ({
    priceVersionId: 'price-1',
    amountVnd: 100000,
    currency: 'VND',
    snapshotHash: 'hash-1',
  });
  await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: '66666666-6666-4666-8666-666666666668',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: price,
  });
  await assert.rejects(
    createHold({
      connection,
      patientId: patientA,
      slotId: 'slot-1',
      principalId: ownerA,
      idempotencyKey: '66666666-6666-4666-8666-666666666669',
      now: new Date('2026-10-31T00:00:00Z'),
      resolvePriceSnapshot: price,
    }),
    (error) => error.code === 'PATIENT_TIME_CONFLICT',
  );
  await assert.doesNotReject(
    createHold({
      connection,
      patientId: patientA,
      slotId: 'slot-2',
      principalId: ownerA,
      idempotencyKey: '66666666-6666-4666-8666-666666666670',
      now: new Date('2026-10-31T00:00:00Z'),
      resolvePriceSnapshot: price,
    }),
  );
});

test('Billing messages require matching source and fence before CONFIRMED', async (t) => {
  const { connection, base, Slot } = await setup(t);
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: '77777777-7777-4777-8777-777777777777',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'hash-1',
    }),
  });
  const response = await fetch(base + '/api/v1/appointments', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '88888888-8888-4888-8888-888888888888',
    },
    body: JSON.stringify({ holdId: created.holdId, patientId: patientA }),
  });
  const appointmentId = (await response.json()).data.appointmentId;
  const source = { sourceType: 'APPOINTMENT', sourceId: appointmentId, sourceRevision: 1 };
  assert.deepEqual(
    await handleBillingMessage({
      connection,
      message: {
        messageId: 'msg-charge',
        messageType: 'ChargePrepared',
        payload: { ...source, state: 'CREATED', chargeId: 'charge-1' },
      },
    }),
    { duplicate: false },
  );
  assert.deepEqual(
    await handleBillingMessage({
      connection,
      message: {
        messageId: 'msg-reserve',
        messageType: 'SettlementReserved',
        payload: { ...source, state: 'ACCEPTED', settlementId: 'settlement-1', fence: 1 },
      },
    }),
    { duplicate: false },
  );
  await assert.rejects(
    handleBillingMessage({
      connection,
      message: {
        messageId: 'msg-paid-bad',
        messageType: 'ChargePaid',
        payload: {
          ...source,
          chargeId: 'charge-1',
          settlementId: 'settlement-1',
          fence: 2,
          amountVnd: 100000,
        },
      },
    }),
    (error) => error.code === 'SETTLEMENT_MISMATCH',
  );
  assert.deepEqual(
    await handleBillingMessage({
      connection,
      message: {
        messageId: 'msg-paid',
        messageType: 'ChargePaid',
        payload: {
          ...source,
          chargeId: 'charge-1',
          settlementId: 'settlement-1',
          fence: 1,
          amountVnd: 100000,
        },
      },
    }),
    { duplicate: false },
  );
  assert.deepEqual(
    await handleBillingMessage({
      connection,
      message: {
        messageId: 'msg-paid',
        messageType: 'ChargePaid',
        payload: {
          ...source,
          chargeId: 'charge-1',
          settlementId: 'settlement-1',
          fence: 1,
          amountVnd: 100000,
        },
      },
    }),
    { duplicate: true },
  );
  const row = await connection.collection('appointments').findOne({ id: appointmentId });
  assert.equal(row.state, 'CONFIRMED');
  const events = await connection
    .collection('outbox')
    .find({
      message_type: 'AppointmentChanged',
      aggregate_id: appointmentId,
      'payload.changeType': 'CONFIRMED',
    })
    .toArray();
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].payload, {
    appointmentId,
    patientId: patientA,
    recipientUserId: ownerA,
    changeType: 'CONFIRMED',
    version: row.version,
  });
  const slot = await Slot.findOne({ id: 'slot-1' }).lean();
  assert.equal(slot.heldCount, 0);
  assert.equal(slot.confirmedCount, 1);
});

test('AP-015 check-in is date/payment guarded and creates one FIRST ticket', async (t) => {
  const { connection, base } = await setup(t);
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'hash-1',
    }),
  });
  const response = await fetch(base + '/api/v1/appointments', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02',
    },
    body: JSON.stringify({ holdId: created.holdId, patientId: patientA }),
  });
  const appointmentId = (await response.json()).data.appointmentId;
  const Appointment = getAppointmentModel(connection);
  // Legacy-storage fixture used to test readers during migration.
  await Appointment.collection.updateOne(
    { id: appointmentId },
    { $set: { state: 'CONFIRMED', chargeStatus: 'PAID', chargeSync: 'CREATED' } },
  );
  const first = await checkInAppointment({
    connection,
    appointmentId,
    staffId: 'reception-1',
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa03',
    now: new Date('2026-10-31T00:30:00Z'),
    createId: () => 'ticket-first-1',
  });
  const replay = await checkInAppointment({
    connection,
    appointmentId,
    staffId: 'reception-1',
    idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa04',
    now: new Date('2026-10-31T00:31:00Z'),
    createId: () => 'ticket-first-2',
  });
  assert.equal(first.ticketType, 'FIRST');
  assert.equal(first.state, 'WAITING');
  assert.equal(replay.ticketId, first.ticketId);
  assert.equal(await connection.collection('queue_tickets').countDocuments({ appointmentId }), 1);
  await assert.rejects(
    checkInAppointment({
      connection,
      appointmentId,
      staffId: 'reception-1',
      idempotencyKey: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa05',
      now: new Date('2026-11-01T00:30:00Z'),
    }),
    (error) => error.code === 'CHECKIN_DATE_MISMATCH',
  );
});

test('AP-016/AP-017/AP-018 list, call and no-show use a compare-and-set version', async (t) => {
  const { connection, base } = await setup(t);
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'hash-1',
    }),
  });
  const response = await fetch(base + '/api/v1/appointments', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02',
    },
    body: JSON.stringify({ holdId: created.holdId, patientId: patientA }),
  });
  const appointmentId = (await response.json()).data.appointmentId;
  const Appointment = getAppointmentModel(connection);
  // Legacy-storage fixture used to test readers during migration.
  await Appointment.collection.updateOne(
    { id: appointmentId },
    { $set: { state: 'CONFIRMED', chargeStatus: 'PAID', chargeSync: 'CREATED' } },
  );
  const ticket = await checkInAppointment({
    connection,
    appointmentId,
    staffId: 'reception-2',
    idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb03',
    now: new Date('2026-10-31T00:30:00Z'),
    createId: () => 'ticket-first-2',
  });
  const queue = await listTodayQueue({
    connection,
    actorType: 'STAFF',
    capabilities: ['RECEPTION'],
    date: '2026-10-31',
    now: new Date('2026-10-31T00:30:00Z'),
  });
  assert.equal(queue.total, 1);
  await assert.rejects(
    listTodayQueue({
      connection,
      actorType: 'DOCTOR',
      doctorId: doctor,
      scopes: [],
      date: '2026-10-31',
      now: new Date('2026-10-31T00:30:00Z'),
    }),
    (error) => error.code === 'FORBIDDEN',
  );
  const called = await callNextQueueTicket({
    connection,
    actorType: 'STAFF',
    capabilities: ['RECEPTION'],
    ticketType: 'FIRST',
    calledBy: 'reception-2',
    idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb04',
    now: new Date('2026-10-31T00:35:00Z'),
  });
  assert.equal(called.state, 'CALLED');
  await assert.rejects(
    markNoShow({
      connection,
      ticketId: ticket.ticketId,
      staffId: 'reception-2',
      reasonCode: 'PATIENT_ABSENT',
      expectedVersion: 1,
      idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb05',
      now: new Date('2026-10-31T00:40:00Z'),
    }),
    (error) => error.code === 'VERSION_CONFLICT',
  );
  const noShow = await markNoShow({
    connection,
    ticketId: ticket.ticketId,
    staffId: 'reception-2',
    reasonCode: 'PATIENT_ABSENT',
    expectedVersion: 2,
    idempotencyKey: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb06',
    now: new Date('2026-10-31T00:40:00Z'),
  });
  assert.equal(noShow.state, 'NO_SHOW');
  assert.equal((await Appointment.findOne({ id: appointmentId })).state, 'NO_SHOW');
  assert.equal(
    await getQueueTicketModel(connection).countDocuments({ appointmentId, state: 'NO_SHOW' }),
    1,
  );
});

test('AP-013 reschedules atomically and AP-014 cancels with one refund request', async (t) => {
  const { connection, Schedule, Slot } = await setup(t);
  await Schedule.create({
    id: 'schedule-2',
    doctorId: doctor,
    serviceId: service,
    startAt: new Date('2026-10-31T03:00:00Z'),
    endAt: new Date('2026-10-31T04:00:00Z'),
    status: 'OPEN',
  });
  await Slot.create({
    id: 'slot-2',
    scheduleId: 'schedule-2',
    startAt: new Date('2026-10-31T03:00:00Z'),
    endAt: new Date('2026-10-31T03:30:00Z'),
    capacity: 1,
    heldCount: 0,
    confirmedCount: 0,
  });
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccc01',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'hash-1',
    }),
  });
  const committed = await createAppointment({
    connection,
    principalId: ownerA,
    patientId: patientA,
    holdId: created.holdId,
    idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccc02',
    now: new Date('2026-10-31T00:00:00Z'),
  });
  const Appointment = getAppointmentModel(connection);
  const appointmentId = committed.appointmentId;
  // Legacy-storage fixture used to test readers during migration.
  await Appointment.collection.updateOne(
    { id: appointmentId },
    {
      $set: { state: 'CONFIRMED', chargeStatus: 'PAID', chargeSync: 'CREATED' },
    },
  );
  await Slot.updateOne({ id: 'slot-1' }, { $inc: { heldCount: -1, confirmedCount: 1 } });
  await assert.rejects(
    rescheduleAppointment({
      connection,
      appointmentId,
      principalId: ownerA,
      patientId: patientA,
      newSlotId: 'slot-2',
      expectedVersion: 1,
      idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccc09',
      now: new Date('2026-10-30T00:00:00Z'),
      resolvePriceSnapshot: async () => ({
        priceVersionId: 'changed-price-version',
        amountVnd: 100000,
        currency: 'VND',
        snapshotHash: 'hash-1',
      }),
    }),
    (error) => error.code === 'PRICE_CHANGED',
  );
  assert.equal((await Slot.findOne({ id: 'slot-2' })).confirmedCount, 0);
  const moved = await rescheduleAppointment({
    connection,
    appointmentId,
    principalId: ownerA,
    patientId: patientA,
    newSlotId: 'slot-2',
    expectedVersion: 1,
    idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccc03',
    now: new Date('2026-10-30T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'new-quote-time-hash',
    }),
    createId: () => 'reschedule-event-1',
  });
  assert.equal(moved.state, 'CONFIRMED');
  assert.equal(moved.slotHistory.length, 1);
  assert.equal((await Slot.findOne({ id: 'slot-1' })).confirmedCount, 0);
  assert.equal((await Slot.findOne({ id: 'slot-2' })).confirmedCount, 1);
  const cancelled = await cancelAppointment({
    connection,
    appointmentId,
    principalId: ownerA,
    patientId: patientA,
    reasonCode: 'PATIENT_REQUEST',
    expectedVersion: moved.version,
    idempotencyKey: 'cccccccc-cccc-4ccc-8ccc-cccccccccc04',
    now: new Date('2026-10-30T00:30:00Z'),
    createId: () => 'cancel-event-1',
  });
  const sourceEvent = await connection.collection('outbox').findOne({
    message_type: 'AppointmentChanged',
    'payload.changeType': 'RESCHEDULED',
  });
  const cancelledEvent = await connection.collection('outbox').findOne({
    message_type: 'AppointmentChanged',
    'payload.changeType': 'CANCELLED',
  });
  assert.equal(sourceEvent.payload.sourceRevision, 1);
  assert.equal(cancelledEvent.payload.cancelledSourceRevision, 1);
  assert.equal(cancelled.state, 'CANCELLED');
  assert.equal(cancelled.refundStatus, 'REQUESTED');
  assert.equal((await Slot.findOne({ id: 'slot-2' })).confirmedCount, 0);
  assert.equal((await Appointment.findOne({ id: appointmentId })).state, 'CANCELLED');
  assert.equal(
    await connection.collection('outbox').countDocuments({ message_type: 'AppointmentChanged' }),
    2,
  );
});

test('pending payment expiry releases capacity once and emits AppointmentChanged', async (t) => {
  const { connection, Slot, base } = await setup(t);
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: '77777777-7777-4777-8777-777777777778',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'hash-1',
    }),
  });
  const response = await fetch(base + '/api/v1/appointments', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': '88888888-8888-4888-8888-888888888889',
    },
    body: JSON.stringify({ holdId: created.holdId, patientId: patientA }),
  });
  const appointmentId = (await response.json()).data.appointmentId;
  assert.equal(
    await expirePendingAppointments({ connection, now: new Date('2026-10-31T00:11:00Z') }),
    1,
  );
  assert.equal(
    await expirePendingAppointments({ connection, now: new Date('2026-10-31T00:12:00Z') }),
    0,
  );
  assert.equal(
    (await connection.collection('appointments').findOne({ id: appointmentId })).state,
    'EXPIRED',
  );
  assert.equal((await Slot.findOne({ id: 'slot-1' })).heldCount, 0);
  assert.equal(
    await connection.collection('outbox').countDocuments({ message_type: 'AppointmentChanged' }),
    1,
  );
  const expiryEvent = await connection.collection('outbox').findOne({
    message_type: 'AppointmentChanged',
    'payload.changeType': 'EXPIRED',
  });
  assert.equal(expiryEvent.payload.appointmentId, appointmentId);
  assert.equal(expiryEvent.payload.patientId, patientA);
  assert.equal(expiryEvent.payload.recipientUserId, ownerA);
  assert.equal(expiryEvent.payload.reasonCode, 'PAYMENT_TIMEOUT');
  assert.ok(expiryEvent.payload.cancellationId);
  assert.equal(expiryEvent.payload.sourceRevision, 1);
  await handleBillingMessage({
    connection,
    message: {
      messageId: randomUUID(),
      messageType: 'ChargePrepared',
      payload: {
        sourceType: 'APPOINTMENT',
        sourceId: appointmentId,
        sourceRevision: 1,
        state: 'CREATED',
        chargeId: randomUUID(),
      },
    },
  });
  const expired = await getAppointmentRepository(connection).findOne({ id: appointmentId }).lean();
  assert.equal(expired.state, 'EXPIRED');
  assert.equal(expired.chargeStatus, 'VOID');
});

test('outbox publisher marks RequestCharge only after confirm', async (t) => {
  const { connection, base } = await setup(t);
  const created = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: '99999999-9999-4999-8999-999999999999',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: 'price-1',
      amountVnd: 100000,
      currency: 'VND',
      snapshotHash: 'hash-1',
    }),
  });
  await fetch(base + '/api/v1/appointments', {
    method: 'POST',
    headers: {
      authorization: 'Bearer a',
      'x-authorization-lease': 'test-identity-lease',
      'content-type': 'application/json',
      'idempotency-key': 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    },
    body: JSON.stringify({ holdId: created.holdId, patientId: patientA }),
  });
  const published = [];
  const channel = {
    async assertExchange() {},
    publish(exchange, routingKey, body, options) {
      published.push({ exchange, routingKey, body: JSON.parse(body), options });
      return true;
    },
    async waitForConfirms() {},
  };
  assert.equal(
    await publishOutboxBatch({ connection, channel, now: new Date('2026-10-31T00:01:00Z') }),
    1,
  );
  assert.equal(published[0].routingKey, 'billing.request-charge.v1');
  assert.ok(
    (await connection.collection('outbox').findOne({ message_type: 'RequestCharge' })).published_at,
  );
});

test('holds reject unusable clinical mapping without consuming capacity, then accept a trusted Catalog repair', async (t) => {
  const { connection, Schedule, Slot } = await setup(t);
  const options = {
    connection,
    patientId: patientA,
    principalId: ownerA,
    slotId: 'slot-1',
    idempotencyKey: 'mapping-repair',
    now: new Date('2026-10-31T00:00:00Z'),
    resolvePriceSnapshot: async () => ({ amountVnd: 100000, snapshotHash: 'mapping-test' }),
  };
  const trustedMapping = {
    'fullSnapshot.identityUserId': doctor,
    'fullSnapshot.departmentId': service,
  };
  for (const invalidMapping of [
    { $unset: { 'fullSnapshot.identityUserId': '' } },
    { $unset: { 'fullSnapshot.departmentId': '' } },
    { $set: { 'fullSnapshot.identityUserId': [doctor] } },
    { $set: { 'fullSnapshot.departmentId': [service] } },
    { $set: { 'fullSnapshot.identityUserId': 'not-a-uuid' } },
    { $set: { 'fullSnapshot.departmentId': '' } },
  ]) {
    // Raw collection writes reproduce malformed legacy data without schema coercion.
    await connection
      .collection('catalog_projection')
      .updateOne({ entityKey: 'DOCTOR:' + doctor }, { $set: trustedMapping });
    await connection
      .collection('catalog_projection')
      .updateOne({ entityKey: 'DOCTOR:' + doctor }, invalidMapping);
    await assert.rejects(
      createHold(options),
      (error) => error.status === 409 && error.code === 'CLINICAL_MAPPING_UNAVAILABLE',
    );
    assert.equal((await Slot.findOne({ id: 'slot-1' }).lean()).heldCount, 0);
    assert.equal(await connection.collection('holds').countDocuments({}), 0);
    assert.equal(await connection.collection('idempotency_records').countDocuments({}), 0);
  }
  await connection
    .collection('catalog_projection')
    .updateOne({ entityKey: 'DOCTOR:' + doctor }, { $set: trustedMapping });
  const result = await createHold(options);
  const stored = await connection.collection('holds').findOne({ id: result.holdId });
  assert.deepEqual(
    Object.keys(stored)
      .filter((key) => key !== '_id')
      .sort(),
    [
      'id',
      'slotId',
      'patientId',
      'status',
      'expiresAt',
      'principalId',
      'idempotencyKey',
      'createdAt',
      'priceSnapshot',
    ].sort(),
  );
  assert.equal((await Slot.findOne({ id: 'slot-1' }).lean()).heldCount, 1);
});

test('reception booking sends the patient owner as charge recipient', async (t) => {
  const { connection, Slot } = await setup(t);
  const staff = '00000000-0000-4000-8000-000000000901';
  const now = new Date('2026-10-31T00:00:00Z');
  await Slot.updateOne(
    { id: 'slot-1' },
    {
      $set: { startAt: new Date('2026-10-31T04:00:00Z'), endAt: new Date('2026-10-31T04:30:00Z') },
    },
  );
  const hold = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: staff,
    idempotencyKey: 'reception-hold',
    now,
    resolvePriceSnapshot: async () => ({
      amountVnd: 100000,
      priceVersionId: '41bd471b-486c-4d8a-8688-44676bbcba0d',
      snapshotHash: 'a'.repeat(64),
    }),
  });
  const created = await createAppointment({
    connection,
    principalId: staff,
    patientId: patientA,
    holdId: hold.holdId,
    idempotencyKey: 'reception-book',
    now,
  });
  const event = await connection.collection('outbox').findOne({ message_type: 'RequestCharge' });
  assert.equal(event.payload.recipientUserId, ownerA);
  const stored = await connection
    .collection('appointments')
    .findOne({ id: created.appointmentId }, { useBigInt64: true });
  assert.equal(stored.priceSnapshotVnd, 100000n);
  assert.equal(stored.priceVersion, '41bd471b-486c-4d8a-8688-44676bbcba0d');
  assert.ok(stored.expiresAt instanceof Date);
  assert.equal(Object.hasOwn(stored, 'priceSnapshot'), false);
  assert.equal(Object.hasOwn(stored, 'paymentDueAt'), false);
  await cancelAppointment({
    connection,
    appointmentId: created.appointmentId,
    principalId: staff,
    patientId: patientA,
    reasonCode: 'PATIENT_REQUEST',
    expectedVersion: 1,
    idempotencyKey: 'reception-cancel',
    now,
  });
  const changed = await connection
    .collection('outbox')
    .findOne({ message_type: 'AppointmentChanged' });
  assert.equal(changed.payload.recipientUserId, ownerA);
});

test('past and started slots are unavailable; stale Redis results are filtered at the boundary', async (t) => {
  const { connection, Schedule, Slot } = await setup(t);
  const {
    listAvailableSlots,
  } = require('../../services/appointment/src/services/list-available-slots.service');
  const read = (now) =>
    listAvailableSlots({
      Schedule,
      Slot,
      doctorId: doctor,
      serviceId: service,
      date: '2026-10-31',
      now: new Date(now),
    });
  assert.equal((await read('2026-10-31T00:59:59Z')).length, 1);
  assert.equal((await read('2026-10-31T01:00:00Z')).length, 0);
  const {
    getSlotCache,
    setSlotCache,
  } = require('../../services/appointment/src/services/slot-cache.service');
  const old = getSlotCache();
  t.after(() => setSlotCache(old));
  setSlotCache({
    read: async () => ({
      asOf: '2026-10-31T00:59:59Z',
      items: [{ slotId: 'slot-1', startAt: '2026-10-31T01:00:00Z' }],
    }),
  });
  const {
    createSlotsController,
  } = require('../../services/appointment/src/controllers/slots.controller');
  let body;
  const res = {
    status() {
      return this;
    },
    set() {
      return this;
    },
    json(value) {
      body = value;
    },
  };
  await createSlotsController({ now: () => new Date('2026-10-31T01:00:00Z') }).listAvailable(
    { query: { date: '2026-10-31', doctorId: doctor, serviceId: service } },
    res,
    (e) => {
      throw e;
    },
  );
  assert.equal(body.data.items.length, 0);
});
test('a started slot cannot be held and a hold cannot create a booking after start; rollback preserves capacity', async (t) => {
  const { connection, Slot } = await setup(t);
  const args = {
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: randomUUID(),
    resolvePriceSnapshot: async () => ({
      priceVersionId: randomUUID(),
      amountVnd: 100000,
      snapshotHash: 'hash',
    }),
  };
  await assert.rejects(
    createHold({ ...args, now: new Date('2026-10-31T01:00:00Z') }),
    (e) => e.code === 'SLOT_UNAVAILABLE',
  );
  assert.equal((await Slot.findOne({ id: 'slot-1' }).lean()).heldCount, 0);
  const hold = await createHold({ ...args, now: new Date('2026-10-31T00:55:00Z') });
  await assert.rejects(
    createAppointment({
      connection,
      patientId: patientA,
      holdId: hold.holdId,
      principalId: ownerA,
      idempotencyKey: randomUUID(),
      now: new Date('2026-10-31T01:00:00Z'),
    }),
    (e) => e.code === 'SLOT_UNAVAILABLE',
  );
  assert.equal(await connection.collection('appointments').countDocuments({}), 0);
  assert.equal(
    await connection.collection('outbox').countDocuments({ message_type: 'RequestCharge' }),
    0,
  );
  assert.equal((await connection.collection('holds').findOne({ id: hold.holdId })).status, 'HELD');
  assert.equal((await Slot.findOne({ id: 'slot-1' }).lean()).heldCount, 1);
  await expireHolds({ connection, now: new Date('2026-10-31T01:06:00Z') });
  assert.equal((await Slot.findOne({ id: 'slot-1' }).lean()).heldCount, 0);
});
test('successful booking replay after slot start returns the original result without another charge', async (t) => {
  const { connection } = await setup(t);
  const hold = await createHold({
    connection,
    patientId: patientA,
    slotId: 'slot-1',
    principalId: ownerA,
    idempotencyKey: randomUUID(),
    now: new Date('2026-10-31T00:55:00Z'),
    resolvePriceSnapshot: async () => ({
      priceVersionId: randomUUID(),
      amountVnd: 100000,
      snapshotHash: 'hash',
    }),
  });
  const args = {
    connection,
    patientId: patientA,
    holdId: hold.holdId,
    principalId: ownerA,
    idempotencyKey: randomUUID(),
  };
  const first = await createAppointment({ ...args, now: new Date('2026-10-31T00:56:00Z') });
  assert.deepEqual(
    await createAppointment({ ...args, now: new Date('2026-10-31T01:02:00Z') }),
    first,
  );
  assert.equal(
    await connection.collection('outbox').countDocuments({ message_type: 'RequestCharge' }),
    1,
  );
});
