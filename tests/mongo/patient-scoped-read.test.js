const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const Ajv = require('ajv/dist/2020');
const addFormats = require('ajv-formats');
const { mongoHarness } = require('./test-harness');
const { ensurePatientStorage } = require('../../services/patient/src/dbs/indexes');
const { createApp } = require('../../services/patient/src/app');
const { createScopedReadPolicy } = require('../../services/patient/src/auth/scoped-read.policy');
const contract = require('../../contracts/http/patient.openapi.json');
const h = mongoHarness(ensurePatientStorage, 'patient_db');
const patientId = randomUUID();
const claims = Object.fromEntries(
  [
    ['owner', 'PATIENT', []],
    ['otherOwner', 'PATIENT', []],
    ['doctor', 'DOCTOR', []],
    ['tech', 'STAFF', ['LAB_TECH']],
    ['reviewer', 'STAFF', ['LAB_REVIEW']],
    ['reception', 'STAFF', ['RECEPTION']],
    ['cashier', 'STAFF', ['CASHIER']],
    ['mixed', 'STAFF', ['RECEPTION', 'LAB_TECH']],
  ].map(([name, actorType, capabilities]) => [
    name,
    { sub: randomUUID(), actorType, capabilities, tokenVersion: 1 },
  ]),
);
const ajv = new Ajv({ strict: false });
addFormats(ajv);
const validate = ajv.compile({
  ...contract.paths['/api/v1/patients/{patientId}'].get.responses['200'].content['application/json']
    .schema,
  components: contract.components,
});
const summaryKeys = ['birthDate', 'fullName', 'id', 'sex'];

async function seed() {
  await h.connection.collection('user_access_projection').insertMany(
    Object.values(claims).map((c) => ({
      userId: c.sub,
      actorType: c.actorType,
      status: 'ACTIVE',
      tokenVersion: c.tokenVersion,
      capabilities: c.capabilities,
    })),
  );
  await h.connection.collection('patients').insertOne({
    id: patientId,
    ownerUserId: claims.owner.sub,
    relation: 'SELF',
    fullName: 'Scoped Patient',
    birthDate: new Date('2000-02-29T00:00:00Z'),
    sex: 'FEMALE',
    active: true,
    version: 1,
    policyVersion: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    address: 'Private address',
    contactPhone: '0900000000',
    bhytSelfDeclared: 'PRIVATE-INSURANCE',
  });
}

async function serve(t, authorizeCareRead, options = {}) {
  const app = createApp({
    connection: h.connection,
    authorizeCareRead,
    verifyBearerToken: async (token) => claims[token],
    ...options,
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return async (actor, id = patientId, extraHeaders = {}) => {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/api/v1/patients/${id}`,
      {
        headers: { authorization: `Bearer ${actor}`, ...extraHeaders },
      },
    );
    return { status: response.status, body: await response.json() };
  };
}

for (const actor of ['doctor', 'tech', 'reviewer']) {
  test(`PT-004: ${actor} reads only identity fields for the verified patient`, async (t) => {
    await seed();
    const calls = [];
    const read = await serve(t, async (request) => {
      calls.push(request);
      return request.authContext.userId === claims[actor].sub && request.patientId === patientId;
    });
    const response = await read(actor);
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.body.data.patient).sort(), summaryKeys);
    assert.deepEqual(response.body.data.patient, {
      id: patientId,
      fullName: 'Scoped Patient',
      birthDate: '2000-02-29',
      sex: 'FEMALE',
    });
    assert.ok(validate(response.body), JSON.stringify(validate.errors));
    assert.equal(calls[0].authContext.userId, claims[actor].sub);
    assert.deepEqual(calls[0].authContext.capabilities, claims[actor].capabilities);
    const other = await read(actor, randomUUID());
    assert.equal(other.status, 403);
    assert.equal(other.body.data, undefined);
  });
}

test('PT-004: care revocation is checked again on a repeated read', async (t) => {
  await seed();
  let allowed = true,
    calls = 0;
  const read = await serve(t, async () => {
    calls++;
    return allowed;
  });
  assert.equal((await read('doctor')).status, 200);
  allowed = false;
  assert.equal((await read('doctor')).status, 403);
  assert.equal(calls, 2);
});

test('PT-004: missing adapter never trusts doctor scopes or patient headers', async (t) => {
  await seed();
  const read = await serve(t, undefined, {
    verifyBearerToken: async () => ({ ...claims.doctor, scopes: [`patient:${patientId}`] }),
  });
  const response = await read('doctor', patientId, {
    'x-patient-scope': patientId,
    'x-user-id': claims.owner.sub,
  });
  assert.equal(response.status, 503);
  assert.equal(response.body.data, undefined);
  assert.equal((await (await serve(t))('tech')).status, 503);
});

test('PT-004: adapter exceptions and non-boolean responses fail closed without leaking errors', async (t) => {
  await seed();
  for (const value of ['true', 1, {}, null, undefined]) {
    const response = await (await serve(t, async () => value))('doctor');
    assert.equal(response.status, 503);
    assert.equal(response.body.data, undefined);
  }
  const response = await (
    await serve(t, async () => {
      throw new Error('PRIVATE adapter internals');
    })
  )('doctor');
  assert.equal(response.status, 503);
  assert.doesNotMatch(JSON.stringify(response.body), /PRIVATE/);
});

test('PT-004: revoked Identity and LAB capability deny before calling care verification', async (t) => {
  await seed();
  let calls = 0;
  const read = await serve(t, async () => {
    calls++;
    return true;
  });
  for (const patch of [
    { status: 'BLOCKED' },
    { status: 'ACTIVE', tokenVersion: 2 },
    { tokenVersion: 1, capabilities: [] },
    { capabilities: ['LAB_TECH'], actorType: 'PATIENT' },
  ]) {
    await h.connection
      .collection('user_access_projection')
      .updateOne({ userId: claims.tech.sub }, { $set: patch });
    assert.equal((await read('tech')).status, 403);
  }
  assert.equal(calls, 0);
  assert.equal((await read('cashier')).status, 403);
  assert.equal(calls, 0);
});

test('PT-004: LAB capability must exist in both token and projection', async (t) => {
  await seed();
  let calls = 0;
  await h.connection
    .collection('user_access_projection')
    .updateOne({ userId: claims.cashier.sub }, { $set: { capabilities: ['LAB_TECH'] } });
  const read = await serve(t, async () => {
    calls++;
    return true;
  });
  assert.equal((await read('cashier')).status, 403);
  assert.equal(calls, 0);
});

test('PT-004: revoked RECEPTION cannot expose full profile through remaining LAB permission', async (t) => {
  await seed();
  await h.connection
    .collection('user_access_projection')
    .updateOne({ userId: claims.mixed.sub }, { $set: { capabilities: ['LAB_TECH'] } });
  const read = await serve(t, async ({ authContext }) => {
    assert.deepEqual(authContext.capabilities, ['LAB_TECH']);
    return true;
  });
  const response = await read('mixed');
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(response.body.data.patient).sort(), summaryKeys);
});

test('PT-004: owner and RECEPTION preserve full responses and foreign ownership stays hidden', async (t) => {
  await seed();
  const read = await serve(t, async () => {
    throw new Error('must not be called');
  });
  for (const actor of ['owner', 'reception']) {
    const response = await read(actor);
    assert.equal(response.status, 200);
    assert.equal(response.body.data.patient.ownerUserId, claims.owner.sub);
    assert.equal(response.body.data.patient.address, 'Private address');
    assert.ok(validate(response.body), JSON.stringify(validate.errors));
  }
  assert.equal((await read('otherOwner')).status, 404);
});

test('PT-004: absent sex stays explicit null in the minimal DTO', async (t) => {
  await seed();
  await h.connection.collection('patients').updateOne({ id: patientId }, { $unset: { sex: '' } });
  const response = await (await serve(t, async () => true))('doctor');
  assert.equal(response.status, 200);
  assert.equal(response.body.data.patient.sex, null);
  assert.ok(validate(response.body), JSON.stringify(validate.errors));
});

test('PT-004: missing Identity projection returns 503 without care verification', async (t) => {
  await seed();
  await h.connection.collection('user_access_projection').deleteOne({ userId: claims.doctor.sub });
  const read = await serve(t, async () => {
    throw new Error('must not be called');
  });
  assert.equal((await read('doctor')).status, 503);
});

test('PT-004: Identity lookup failure in the default policy returns a generic 503', async () => {
  let called = false;
  const policy = createScopedReadPolicy(
    {
      collection: () => ({
        findOne: async () => {
          throw new Error('PRIVATE database URL');
        },
      }),
    },
    {
      authorizeCareRead: async () => {
        called = true;
        return true;
      },
    },
  );
  await assert.rejects(
    policy({ authContext: { userId: claims.doctor.sub }, patientId }),
    (error) => error.status === 503 && !error.message.includes('PRIVATE'),
  );
  assert.equal(called, false);
});

test('PT-004: legacy full-policy override errors and truthy values do not permit reads', async (t) => {
  await seed();
  for (const authorizeScopedRead of [
    async () => 'yes',
    async () => {
      throw new Error('PRIVATE verifier');
    },
  ]) {
    const response = await (await serve(t, undefined, { authorizeScopedRead }))('doctor');
    assert.equal(response.status, 503);
    assert.equal(response.body.data, undefined);
    assert.doesNotMatch(JSON.stringify(response.body), /PRIVATE/);
  }
});
