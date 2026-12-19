function patientDto(patient) {
  if (!patient) return null;
  const { _id, ...data } = patient;
  if (data.birthDate instanceof Date)
    data.birthDate = data.birthDate.toISOString().slice(0, 10);
  // MongoDB can persist undefined as null in idempotency receipts.
  for (const field of ['sex', 'bhytSelfDeclared', 'contactPhone', 'address']) {
    if (data[field] == null) delete data[field];
  }
  return data;
}
module.exports = { patientDto };
