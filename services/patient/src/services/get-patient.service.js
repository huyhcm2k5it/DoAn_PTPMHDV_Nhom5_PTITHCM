const { ApiError } = require('../core/errors.js');
const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
async function getPatient({
  repository,
  authContext,
  patientId,
  authorizeScopedRead,
  authorization,
}) {
  if (!UUID.test(patientId))
    throw new ApiError(400, 'VALIDATION_ERROR', 'patientId must be a UUID.');
  let allowed =
    authContext.actorType === 'PATIENT' && Boolean(authContext.userId);
  if (
    authContext.actorType !== 'PATIENT' &&
    typeof authorizeScopedRead === 'function'
  )
    try {
      allowed = await authorizeScopedRead({
        authContext,
        patientId,
        authorization,
      });
    } catch (error) {
      if (error instanceof ApiError && error.status === 503) throw error;
      throw new ApiError(
        503,
        'SERVICE_UNAVAILABLE',
        'Patient access verification is unavailable.',
      );
    }
  if (typeof allowed !== 'boolean')
    throw new ApiError(
      503,
      'SERVICE_UNAVAILABLE',
      'Patient access verification is unavailable.',
    );
  if (!allowed)
    throw new ApiError(
      403,
      'FORBIDDEN',
      'Actor is not allowed to read this patient.',
    );
  const patient =
    authContext.actorType === 'PATIENT'
      ? await repository.findOwned(patientId, authContext.userId)
      : await repository.findById(patientId);
  if (!patient)
    throw new ApiError(404, 'NOT_FOUND', 'Patient record not found.');
  if (
    authContext.actorType === 'DOCTOR' ||
    (authContext.actorType === 'STAFF' &&
      !authContext.capabilities?.includes('RECEPTION'))
  )
    return {
      id: patient.id,
      fullName: patient.fullName,
      birthDate: patient.birthDate,
      sex: patient.sex ?? null,
    };
  return patient;
}
module.exports = { getPatient, UUID };
