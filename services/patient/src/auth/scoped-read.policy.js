const { ApiError } = require('../core/errors.js');
function unavailable() {
  return new ApiError(
    503,
    'SERVICE_UNAVAILABLE',
    'Care access verification is unavailable.',
  );
}
function createScopedReadPolicy(connection, { authorizeCareRead } = {}) {
  return async ({ authContext, patientId, authorization }) => {
    let current;
    try {
      current = await connection
        .collection('user_access_projection')
        .findOne({ userId: authContext.userId });
    } catch {
      throw unavailable();
    }
    if (!current)
      throw new ApiError(
        503,
        'AUTH_PROJECTION_UNAVAILABLE',
        'Identity access projection is unavailable.',
      );
    if (
      current.status !== 'ACTIVE' ||
      current.actorType !== authContext.actorType ||
      !Number.isInteger(authContext.tokenVersion) ||
      current.tokenVersion !== authContext.tokenVersion
    )
      return false;
    const capabilities = (authContext.capabilities || []).filter((cap) =>
      current.capabilities?.includes(cap),
    );
    if (authContext.actorType === 'STAFF') {
      if (capabilities.includes('RECEPTION')) return true;
      if (
        !capabilities.some((cap) =>
          ['LAB_TECH', 'LAB_REVIEW', 'PHARMACY'].includes(cap),
        )
      )
        return false;
    } else if (authContext.actorType !== 'DOCTOR') return false;
    // Huy supplies trusted Clinical/Diagnostic evidence. Roles/scopes alone never establish a care relationship.
    if (typeof authorizeCareRead !== 'function') throw unavailable();
    let allowed;
    try {
      allowed = await authorizeCareRead({
        authContext: Object.freeze({ ...authContext, capabilities }),
        patientId,
        authorization,
      });
    } catch {
      throw unavailable();
    }
    if (typeof allowed !== 'boolean') throw unavailable();
    return allowed;
  };
}
module.exports = { createScopedReadPolicy };
