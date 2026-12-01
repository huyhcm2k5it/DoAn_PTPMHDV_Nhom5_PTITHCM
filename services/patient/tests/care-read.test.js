const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { createCareReadClient } = require('../src/auth/care-read.client');
const { createScopedReadPolicy } = require('../src/auth/scoped-read.policy');

test('combined LAB and PHARMACY capabilities still require an exact grant from an eligible owner', async () => {
  let lab = true,
    pharmacy = false;
  const calls = [];
  const read = createCareReadClient({
    pharmacyUrl: 'http://pharmacy:8003',
    diagnosticUrl: 'http://diagnostic:8009',
    fetchImpl: async (url) => {
      calls.push(url.hostname);
      return Response.json({
        data: { allowed: url.hostname === 'pharmacy' ? pharmacy : lab },
      });
    },
  });
  const input = {
    authContext: { actorType: 'STAFF', capabilities: ['LAB_TECH', 'PHARMACY'] },
    patientId: randomUUID(),
    authorization: 'Bearer verified-access',
  };
  assert.equal(await read(input), true);
  lab = false;
  assert.equal(await read(input), false);
  pharmacy = true;
  assert.equal(await read(input), true);
  assert.equal(calls.length, 6);
});

test('care verifier forwards the verified bearer and exact patient; it does not cache grants', async () => {
  const calls = [];
  let allowed = true;
  const patientId = randomUUID();
  const read = createCareReadClient({
    clinicalUrl: 'http://clinical:8008',
    diagnosticUrl: 'http://diagnostic:8009',
    fetchImpl: async (url, init) => {
      calls.push([url, init]);
      return Response.json({ data: { allowed } });
    },
  });
  const input = {
    authContext: { actorType: 'DOCTOR' },
    patientId,
    authorization: 'Bearer verified-access',
  };
  assert.equal(await read(input), true);
  allowed = false;
  assert.equal(await read(input), false);
  assert.equal(calls.length, 2);
  assert.equal(
    calls[0][0].href,
    'http://clinical:8008/internal/patients/' + patientId + '/care-access',
  );
  assert.equal(calls[0][1].headers.Authorization, input.authorization);
  assert.equal(calls[0][1].redirect, 'error');
  await read({ ...input, authContext: { actorType: 'STAFF' } });
  assert.equal(calls[2][0].hostname, 'diagnostic');
});
test('care verifier fails closed for timeout, redirect, invalid response and missing configuration', async () => {
  const input = {
    authContext: { actorType: 'DOCTOR' },
    patientId: randomUUID(),
    authorization: 'Bearer verified-access',
  };
  for (const fetchImpl of [
    async () => {
      throw Error('upstream secret');
    },
    async () => Response.json({ data: { allowed: 'true' } }),
    async () => new Response(null, { status: 302 }),
    async () => new Response(null, { status: 503 }),
  ]) {
    const read = createCareReadClient({
      clinicalUrl: 'http://clinical:8008',
      fetchImpl,
    });
    await assert.rejects(
      () => read(input),
      (e) => e.status === 503 && !e.message.includes('secret'),
    );
  }
  await assert.rejects(
    () => createCareReadClient()(input),
    (e) => e.status === 503,
  );
});
test('policy checks current account state and passes only authenticated care context', async () => {
  const userId = randomUUID(),
    patientId = randomUUID();
  let calls = 0;
  const current = {
    userId,
    actorType: 'DOCTOR',
    status: 'ACTIVE',
    tokenVersion: 1,
    capabilities: [],
  };
  const connection = { collection: () => ({ findOne: async () => current }) };
  const policy = createScopedReadPolicy(connection, {
    authorizeCareRead: async (input) => {
      calls++;
      assert.equal(input.patientId, patientId);
      assert.equal(input.authorization, 'Bearer verified-access');
      assert.equal(input.authContext.userId, userId);
      return true;
    },
  });
  const input = {
    authContext: {
      userId,
      actorType: 'DOCTOR',
      tokenVersion: 1,
      capabilities: [],
    },
    patientId,
    authorization: 'Bearer verified-access',
  };
  assert.equal(await policy(input), true);
  current.status = 'BLOCKED';
  assert.equal(await policy(input), false);
  assert.equal(calls, 1);
});
