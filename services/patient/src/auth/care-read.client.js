const { ApiError } = require('../core/errors');

// One bounded, read-only authorization hop. It never reads another service's DB.
function createCareReadClient({
  clinicalUrl,
  diagnosticUrl,
  fetchImpl = fetch,
  timeoutMs = 6000,
} = {}) {
  const unavailable = () =>
    new ApiError(
      503,
      'SERVICE_UNAVAILABLE',
      'Care access verification is unavailable.',
    );
  function endpoint(value, patientId) {
    if (!value) throw unavailable();
    const url = new URL(value);
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    )
      throw unavailable();
    url.pathname =
      '/internal/patients/' + encodeURIComponent(patientId) + '/care-access';
    return url;
  }
  return async ({ authContext, patientId, authorization }) => {
    if (!/^Bearer [^\s]+$/i.test(authorization || '')) throw unavailable();
    if (!/^[0-9a-f-]{36}$/i.test(patientId || '')) throw unavailable();
    const base =
      authContext.actorType === 'DOCTOR'
        ? clinicalUrl
        : authContext.actorType === 'STAFF'
          ? diagnosticUrl
          : null;
    let response;
    try {
      response = await fetchImpl(endpoint(base, patientId), {
        method: 'GET',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Authorization: authorization, Accept: 'application/json' },
      });
      if (response.status === 401 || response.status === 403) return false;
      if (response.status !== 200) throw unavailable();
      const body = await response.json();
      if (typeof body?.data?.allowed !== 'boolean') throw unavailable();
      return body.data.allowed;
    } catch {
      throw unavailable();
    }
  };
}
module.exports = { createCareReadClient };
