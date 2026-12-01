const test = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mongoHarness } = require('./test-harness');
const { ensurePharmacyStorage } = require('../../services/pharmacy/src/dbs/indexes');
const { createApp: createPharmacy } = require('../../services/pharmacy/src/app');
const { createApp: createPatient } = require('../../services/patient/src/app');
const { createCareReadClient } = require('../../services/patient/src/auth/care-read.client');
const h = mongoHarness(ensurePharmacyStorage);

async function serve(t, app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('Pharmacy reads only identity fields of a patient with a signed prescription; revocation and outages fail closed', async (t) => {
  const user = randomUUID(),
    patientId = randomUUID(),
    other = randomUUID(),
    owner = randomUUID();
  const claims = { sub: user, actorType: 'STAFF', capabilities: ['PHARMACY'], tokenVersion: 2 };
  const verifyBearerToken = async () => claims;
  await h.connection
    .collection('user_access_projection')
    .insertOne({
      userId: user,
      actorType: 'STAFF',
      capabilities: ['PHARMACY'],
      status: 'ACTIVE',
      tokenVersion: 2,
      policyVersion: 2,
    });
  await h.connection
    .collection('patient_access_projection')
    .insertOne({ patientId, ownerUserId: owner, active: true, policyVersion: 1 });
  await h.connection
    .collection('patients')
    .insertMany(
      [patientId, other].map((id) => ({
        id,
        ownerUserId: owner,
        fullName: 'Patient Name',
        birthDate: '2000-01-02',
        relation: 'OTHER',
        sex: 'MALE',
        address: 'PRIVATE',
        contactPhone: 'PRIVATE',
        bhytSelfDeclared: 'PRIVATE',
        version: 1,
      })),
    );
  const pharmacyUrl = await serve(
    t,
    createPharmacy({ connection: h.connection, verifyBearerToken }),
  );
  const authorizeCareRead = createCareReadClient({ pharmacyUrl });
  const url = await serve(
    t,
    createPatient({ connection: h.connection, verifyBearerToken, authorizeCareRead }),
  );
  const read = (id) =>
    fetch(`${url}/api/v1/patients/${id}`, { headers: { authorization: 'Bearer test' } });
  assert.equal((await read(patientId)).status, 403);
  const rxId = randomUUID();
  // Wire projection stores finalized evidence; state is reconstructed in the DTO.
  const rx = {
    id: rxId,
    prescriptionId: rxId,
    revision: 1,
    visitId: randomUUID(),
    patientId,
    sourceEventId: randomUUID(),
    itemsSnapshot: [{ medicineCode: 'MED-TEST', quantity: 1 }],
  };
  await h.connection.collection('prescription_projection').insertOne(rx);
  const ok = await read(patientId);
  assert.equal(ok.status, 200);
  assert.deepEqual(Object.keys((await ok.json()).data.patient).sort(), [
    'birthDate',
    'fullName',
    'id',
    'sex',
  ]);
  assert.equal((await read(other)).status, 403);
  await h.connection
    .collection('prescription_projection')
    .deleteOne({ prescriptionId: rx.prescriptionId });
  assert.equal((await read(patientId)).status, 403);
  await h.connection.collection('prescription_projection').insertOne(rx);
  await h.connection
    .collection('patient_access_projection')
    .updateOne({ patientId }, { $set: { active: false } });
  assert.equal((await read(patientId)).status, 403);
  await h.connection
    .collection('patient_access_projection')
    .updateOne({ patientId }, { $set: { active: true } });
  await h.connection
    .collection('user_access_projection')
    .updateOne({ userId: user }, { $set: { capabilities: [] } });
  assert.equal((await read(patientId)).status, 403);
  await h.connection
    .collection('user_access_projection')
    .updateOne({ userId: user }, { $set: { capabilities: ['PHARMACY'] } });
  const unavailable = createCareReadClient({
    pharmacyUrl,
    fetchImpl: async () => {
      throw new Error('offline');
    },
  });
  const failedUrl = await serve(
    t,
    createPatient({ connection: h.connection, verifyBearerToken, authorizeCareRead: unavailable }),
  );
  assert.equal(
    (
      await fetch(`${failedUrl}/api/v1/patients/${patientId}`, {
        headers: { authorization: 'Bearer test' },
      })
    ).status,
    503,
  );
});
