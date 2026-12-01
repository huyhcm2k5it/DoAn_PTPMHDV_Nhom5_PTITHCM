/** Restrict return links to patient views owned by this application. */
export function safePatientReturnTo(
  value: string | null | undefined,
): string | undefined {
  if (!value?.startsWith('/patient/') || /[\\\u0000-\u001f]/.test(value))
    return;
  try {
    const url = new URL(value, 'https://patient.local');
    if (url.origin !== 'https://patient.local') return;
    if (
      !/^\/patient\/(?:medical-records|lab-results|medications|appointments(?:\/[a-zA-Z0-9-]+(?:\/(?:cancel|reschedule))?)?)$/.test(
        url.pathname,
      )
    )
      return;
    return url.pathname + url.search + url.hash;
  } catch {
    return;
  }
}
