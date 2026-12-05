import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const session = {
  userId: 'remembered-user',
  actorType: 'PATIENT',
  capabilities: [],
  tokenVersion: 1,
};
const tokens = { accessToken: 'test-access', refreshToken: 'test-refresh' };
const rotated = {
  accessToken: 'rotated-access',
  refreshToken: 'rotated-refresh',
};

function loginResponses() {
  return vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ data: tokens }))
    .mockResolvedValueOnce(Response.json({ data: session }));
}

beforeEach(() => {
  vi.resetModules();
  sessionStorage.clear();
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  vi.resetModules();
});

it.each([false, true])(
  'preserves remember=%s through rotation and reload, then clears both stores on logout',
  async (remember) => {
    const fetchMock = loginResponses()
      .mockResolvedValueOnce(Response.json({ data: rotated }))
      .mockResolvedValueOnce(Response.json({ data: {} }));
    const runtime = await import('../src/app/runtime');
    await runtime.loginUser('0900000001', 'test-password', remember);
    const selected = remember ? localStorage : sessionStorage;
    const other = remember ? sessionStorage : localStorage;
    expect(selected.getItem('umc_session')).toBe(JSON.stringify(session));
    expect(other.getItem('umc_access_token')).toBeNull();
    await runtime.refreshAccessToken();
    expect(selected.getItem('umc_access_token')).toBe(rotated.accessToken);
    expect(selected.getItem('umc_refresh_token')).toBe(rotated.refreshToken);
    expect(localStorage.getItem('umc_remember')).toBe(remember ? 'true' : null);
    expect(other.getItem('umc_access_token')).toBeNull();

    vi.resetModules();
    const reloaded = await import('../src/app/runtime');
    expect(reloaded.getWebRuntime().session?.userId).toBe(session.userId);
    expect(reloaded.getWebRuntime().session?.lease).toBeTypeOf('function');
    // Logout must also remove a stale copy in the other store.
    other.setItem('umc_access_token', 'stale-token');
    await reloaded.logoutUser();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/auth/logout',
      expect.objectContaining({
        body: JSON.stringify({ refreshToken: rotated.refreshToken }),
      }),
    );
    for (const store of [sessionStorage, localStorage]) {
      for (const key of [
        'umc_access_token',
        'umc_refresh_token',
        'umc_session',
        'umc_remember',
      ])
        expect(store.getItem(key)).toBeNull();
    }
    expect(reloaded.getWebRuntime().session).toBeUndefined();
  },
);

it.each([false, true])(
  'restores after a new browser session only when remember=%s is enabled',
  async (remember) => {
    loginResponses();
    const runtime = await import('../src/app/runtime');
    await runtime.loginUser('0900000001', 'test-password', remember);
    sessionStorage.clear();
    vi.resetModules();
    const restarted = await import('../src/app/runtime');
    expect(restarted.getWebRuntime().session?.userId).toBe(
      remember ? session.userId : undefined,
    );
  },
);

it('removes an older remembered account when signing in without remember', async () => {
  loginResponses();
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'test-password', true);
  loginResponses();
  await runtime.loginUser('0900000001', 'test-password', false);
  expect(localStorage.getItem('umc_access_token')).toBeNull();
  expect(localStorage.getItem('umc_session')).toBeNull();
  expect(localStorage.getItem('umc_remember')).toBeNull();
  expect(sessionStorage.getItem('umc_access_token')).toBe(tokens.accessToken);
});

it('clears remembered credentials if Identity cannot confirm the new session', async () => {
  const fetchMock = loginResponses();
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'test-password', true);
  fetchMock
    .mockResolvedValueOnce(Response.json({ data: rotated }))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }));
  await expect(
    runtime.loginUser('0900000001', 'test-password', true),
  ).rejects.toThrow();
  expect(localStorage.getItem('umc_access_token')).toBeNull();
  expect(localStorage.getItem('umc_refresh_token')).toBeNull();
  expect(localStorage.getItem('umc_session')).toBeNull();
  expect(localStorage.getItem('umc_remember')).toBeNull();
});

it('keeps a tab session usable when persistent storage is blocked', async () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Storage blocked', 'SecurityError');
  });
  loginResponses();
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'test-password', false);
  expect(sessionStorage.getItem('umc_access_token')).toBe(tokens.accessToken);
  runtime.clearAuthSession();
  expect(sessionStorage.getItem('umc_access_token')).toBeNull();
});

it('keeps session when refresh returns 503 or throws a network error', async () => {
  const fetchMock = loginResponses()
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: 'SERVICE_UNAVAILABLE' } },
        { status: 503 },
      ),
    )
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockRejectedValueOnce(new TypeError('Failed to fetch'));
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'test-password', false);

  const res503 = await runtime.defaultTransport('/api/v1/patients');
  expect(res503.status).toBe(401);
  expect(runtime.getWebRuntime().session?.userId).toBe(session.userId);
  expect(sessionStorage.getItem('umc_access_token')).toBe(tokens.accessToken);

  const resNet = await runtime.defaultTransport('/api/v1/patients');
  expect(resNet.status).toBe(401);
  expect(runtime.getWebRuntime().session?.userId).toBe(session.userId);
  expect(fetchMock).toHaveBeenCalled();
});

it('clears session when refresh returns 401', async () => {
  loginResponses()
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(
      Response.json({ error: { code: 'INVALID_TOKEN' } }, { status: 401 }),
    );
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'test-password', false);

  await runtime.defaultTransport('/api/v1/patients');
  expect(runtime.getWebRuntime().session).toBeUndefined();
  expect(sessionStorage.getItem('umc_access_token')).toBeNull();
});

it('refreshes access token on 401 for PUT /api/v1/auth/password', async () => {
  const fetchMock = loginResponses()
    .mockResolvedValueOnce(
      Response.json({ error: { code: 'UNAUTHORIZED' } }, { status: 401 }),
    )
    .mockResolvedValueOnce(Response.json({ data: rotated }))
    .mockResolvedValueOnce(Response.json({ data: { changed: true } }));
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'test-password', false);

  const response = await runtime.defaultTransport('/api/v1/auth/password', {
    method: 'PUT',
    body: JSON.stringify({
      currentPassword: 'old',
      newPassword: 'new-password',
    }),
  });
  expect(response.status).toBe(200);
  const lastCall = fetchMock.mock.calls.at(-1);
  expect(lastCall?.[0]).toBe('/api/v1/auth/password');
  expect(new Headers(lastCall?.[1]?.headers).get('Authorization')).toBe(
    `Bearer ${rotated.accessToken}`,
  );
});

it('routes STAFF with empty capabilities to /staff/no-access', async () => {
  const { homeForSession } = await import('../src/app/sessionHome');
  expect(
    homeForSession({
      userId: 'staff-empty',
      actorType: 'STAFF',
      capabilities: [],
    }),
  ).toBe('/staff/no-access');
});
