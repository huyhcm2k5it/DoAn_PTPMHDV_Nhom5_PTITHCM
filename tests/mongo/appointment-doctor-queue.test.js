const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID: id } = require('node:crypto');
const { mongoHarness } = require('./test-harness');
const { ensureAppointmentStorage } = require('../../services/appointment/src/dbs/indexes');
const { createApp } = require('../../services/appointment/src/app');
const { getAppointmentModel } = require('../../services/appointment/src/models/appointment.model');
const {
  enqueueClinicalTicket,
} = require('../../services/appointment/src/services/clinical-ticket-feed');
const h = mongoHarness(ensureAppointmentStorage, 'appointment_doctor_queue');
const now = new Date('2026-12-01T03:00:00Z');

async function setup(t) {
  const user = id(),
    otherUser = id(),
    doctor = id(),
    otherDoctor = id(),
    reception = id();
  const department = id(),
    service = id(),
    ticket = id(),
    otherTicket = id();
  const claims = {
    doctor: { sub: user, actorType: 'DOCTOR', tokenVersion: 1, capabilities: [] },
    forged: {
      sub: user,
      actorType: 'DOCTOR',
      tokenVersion: 1,
      capabilities: [],
      scopes: ['doctor:' + otherDoctor],
    },
    reception: { sub: reception, actorType: 'STAFF', tokenVersion: 1, capabilities: ['RECEPTION'] },
    patient: { sub: id(), actorType: 'PATIENT', tokenVersion: 1, capabilities: [] },
  };
  await h.connection.collection('user_access_projection').insertMany(
    [claims.doctor, claims.reception, claims.patient].map((c) => ({
      userId: c.sub,
      actorType: c.actorType,
      tokenVersion: 1,
      capabilities: c.capabilities,
      status: 'ACTIVE',
    })),
  );
  for (const [doctorId, userId, ticketId, age] of [
    [doctor, user, ticket, 0],
    [otherDoctor, otherUser, otherTicket, 1000],
  ]) {
    await h.connection.collection('catalog_projection').insertOne({
      entityKey: 'DOCTOR:' + doctorId,
      entityType: 'DOCTOR',
      entityId: doctorId,
      entityVersion: 1,
      active: true,
      fullSnapshot: {
        id: doctorId,
        identityUserId: userId,
        departmentId: department,
        status: 'ACTIVE',
      },
    });
    const appointmentId = id(),
      patientId = id(),
      slotId = id();
    await h.connection.collection('slots').insertOne({
      id: slotId,
      scheduleId: id(),
      startAt: now,
      endAt: new Date(+now + 600000),
      capacity: 1,
      heldCount: 0,
      confirmedCount: 1,
      version: 1,
    });
    await getAppointmentModel(h.connection).create({
      id: appointmentId,
      holdId: id(),
      patientId,
      slotId,
      doctorId,
      serviceId: service,
      state: 'CONFIRMED',
      version: 1,
      priceSnapshotVnd: 100n,
      slotHistory: [],
      expiresAt: new Date(+now + 600000),
      priceVersion: id(),
      settlementState: 'SUCCEEDED',
      settlementVersion: 1,
    });
    await h.connection.collection('queue_tickets').insertOne({
      id: ticketId,
      appointmentId,
      ticketType: 'FIRST',
      returnRound: 0,
      state: 'WAITING',
      version: 1,
    });
    await enqueueClinicalTicket(
      h.connection,
      undefined,
      {
        id: ticketId,
        appointmentId,
        patientId,
        doctorId,
        doctorUserId: userId,
        departmentId: department,
        ticketType: 'FIRST',
        state: 'WAITING',
        version: 1,
      },
      new Date(+now - age),
    );
  }
  await h.connection.collection('projection_checkpoints').insertOne({
    projectionName: 'CatalogChanged',
    gap: false,
    lastCheckpointAt: now,
  });
  const server = createApp({
    connection: h.connection,
    now: () => now,
    verifyBearerToken: async (token) => claims[token],
    verifyAuthorizationLease: async (_token, opts) => ({
      sub: opts.subject,
      tokenVersion: opts.tokenVersion,
      action: opts.action,
      tokenType: 'LEASE',
      iat: +now / 1000,
      exp: +now / 1000 + 30,
    }),
  }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  async function request(doctorId, { call = false, actor = 'doctor', key = id() } = {}) {
    const path = call ? '/call-next' : '/today' + (doctorId == null ? '' : '?doctorId=' + doctorId);
    const response = await fetch(
      'http://127.0.0.1:' + server.address().port + '/api/v1/queues' + path,
      {
        method: call ? 'POST' : 'GET',
        headers: {
          authorization: 'Bearer ' + actor,
          'content-type': 'application/json',
          'x-authorization-lease': 'test',
          'idempotency-key': key,
        },
        ...(call ? { body: JSON.stringify({ doctorId, ticketType: 'FIRST' }) } : {}),
      },
    );
    return { status: response.status, body: await response.json() };
  }
  return { request, doctor, otherDoctor, ticket, otherTicket, user };
}

test('doctor without JWT scopes lists/calls only the mapped queue; call replay is idempotent', async (t) => {
  const s = await setup(t);
  const listed = await s.request(s.doctor);
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.total, 1);
  assert.equal(listed.body.data.items[0].ticketId, s.ticket);
  const key = id();
  const called = await s.request(s.doctor, { call: true, key });
  assert.equal(called.status, 200);
  assert.equal(called.body.data.ticket.ticketId, s.ticket);
  assert.equal(called.body.data.ticket.state, 'CALLED');
  const replay = await s.request(s.doctor, { call: true, key });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.data.ticket.version, called.body.data.ticket.version);
  assert.equal(
    (await h.connection.collection('queue_tickets').findOne({ id: s.otherTicket })).state,
    'WAITING',
  );
});

test('foreign/missing doctor IDs and forged scopes cannot grant queue access; reception still works', async (t) => {
  const s = await setup(t);
  for (const doctorId of [s.otherDoctor, undefined, id()]) {
    for (const call of [false, true]) {
      const denied = await s.request(doctorId, { call, actor: 'forged' });
      assert.equal(denied.status, 403);
    }
  }
  assert.equal((await s.request(s.doctor, { actor: 'patient' })).status, 403);
  const listed = await s.request(undefined, { actor: 'reception' });
  assert.equal(listed.status, 200);
  assert.equal(listed.body.data.total, 2);
  const called = await s.request(undefined, { call: true, actor: 'reception' });
  assert.equal(called.status, 200);
  assert.equal(called.body.data.ticket.ticketId, s.otherTicket);
});

test('mapping revocation denies both queue endpoints, including a previously successful call replay', async (t) => {
  const s = await setup(t);
  const key = id();
  assert.equal((await s.request(s.doctor, { call: true, key })).status, 200);
  for (const changes of [
    { active: false },
    { active: true, 'fullSnapshot.status': 'INACTIVE' },
    { 'fullSnapshot.status': 'ACTIVE', 'fullSnapshot.identityUserId': id() },
  ]) {
    await h.connection
      .collection('catalog_projection')
      .updateOne({ entityId: s.doctor }, { $set: changes });
    assert.equal((await s.request(s.doctor)).status, 403);
    assert.equal((await s.request(s.doctor, { call: true, key })).status, 403);
  }
  await h.connection.collection('catalog_projection').deleteOne({ entityId: s.doctor });
  assert.equal((await s.request(s.doctor)).status, 403);
});

test('stale/gapped/missing Catalog checkpoints fail closed without calling a ticket', async (t) => {
  const s = await setup(t);
  for (const checkpoint of [
    { gap: true, lastCheckpointAt: now },
    { gap: false, lastCheckpointAt: new Date(+now - 30001) },
    { gap: false, lastCheckpointAt: new Date(+now + 1000) },
    { gap: false, lastCheckpointAt: 'invalid' },
    null,
  ]) {
    await h.connection.collection('projection_checkpoints').deleteMany({});
    if (checkpoint)
      await h.connection
        .collection('projection_checkpoints')
        .insertOne({ projectionName: 'CatalogChanged', ...checkpoint });
    for (const call of [false, true]) {
      const denied = await s.request(s.doctor, { call });
      assert.equal(denied.status, 503);
      assert.equal(denied.body.error.code, 'CATALOG_PROJECTION_STALE');
    }
  }
  assert.equal(
    await h.connection.collection('queue_tickets').countDocuments({ state: 'WAITING' }),
    2,
  );
});
