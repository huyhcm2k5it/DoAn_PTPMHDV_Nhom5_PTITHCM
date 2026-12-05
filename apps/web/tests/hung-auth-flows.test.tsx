import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { App } from '../src/app/App';
import {
  clearAuthSession,
  getWebRuntime,
  loginUser,
  subscribeWebRuntime,
} from '../src/app/runtime';
import type { GatewayTransport } from '../src/app/runtime';
import { ChangePasswordPage } from '../src/features/identity/ChangePasswordPage';
import { OtpResendButton } from '../src/features/identity/OtpResendButton';
import { ResetPasswordPage } from '../src/features/identity/ResetPasswordPage';
import { VerifyOtpPage } from '../src/features/identity/VerifyOtpPage';
import { LoginPage } from '../src/features/identity/LoginPage';

afterEach(() => {
  cleanup();
  clearAuthSession();
  vi.useRealTimers();
  window.history.replaceState({}, '', '/');
});

const accepted = () =>
  Response.json({ data: { accepted: true, retryAfterSeconds: 3 } });
const verified = () => Response.json({ data: { verified: true } });
const keyOf = (init?: RequestInit) =>
  new Headers(init?.headers).get('Idempotency-Key');
function deferred() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
async function advance(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += 1000) {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(1000, ms - elapsed));
    });
  }
}
function resend(purpose: 'REGISTER' | 'RESET') {
  const onSent = vi.fn();
  const onBusyChange = vi.fn();
  const view = render(
    <OtpResendButton
      phone="0912345678"
      purpose={purpose}
      onSent={onSent}
      onBusyChange={onBusyChange}
    />,
  );
  return { ...view, onSent, onBusyChange };
}

it.each(['REGISTER', 'RESET'] as const)(
  'resends %s once while pending, retains the key after a lost response and follows the server cooldown',
  async (purpose) => {
    vi.useFakeTimers();
    const pending = deferred();
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new TypeError('Lost response'))
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce(accepted());
    const { onSent } = resend(purpose);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }));
    });
    expect(screen.getByRole('alert').textContent).toContain('giữ nguyên');
    const button = screen.getByRole('button', { name: 'Gửi lại mã' });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(request).toHaveBeenCalledTimes(2);
    expect(keyOf(request.mock.calls[0][1])).toMatch(/^[\da-f-]{36}$/i);
    expect(keyOf(request.mock.calls[1][1])).toBe(
      keyOf(request.mock.calls[0][1]),
    );
    expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({
      phone: '0912345678',
      purpose,
    });
    await act(async () => {
      pending.resolve(accepted());
    });
    expect(onSent).toHaveBeenCalledTimes(1);
    expect(
      (
        screen.getByRole('button', {
          name: 'Gửi lại sau 3 giây',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    await advance(3000);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }));
    });
    expect(keyOf(request.mock.calls[2][1])).not.toBe(
      keyOf(request.mock.calls[1][1]),
    );
    if (purpose === 'RESET')
      expect(screen.getByRole('status').textContent).toContain(
        'Nếu thông tin phù hợp',
      );
  },
);

it.each([
  [409, 'OTP_NOT_RESENDABLE_YET', 4000],
  [429, 'RATE_LIMITED', 4000],
  [503, 'EMAIL_UNAVAILABLE', 0],
] as const)(
  'uses a fresh key after a confirmed cached %s rejection',
  async (status, code, delay) => {
    vi.useFakeTimers();
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json(
          { error: { code } },
          { status, headers: { 'Retry-After': '4' } },
        ),
      )
      .mockResolvedValueOnce(accepted());
    resend('REGISTER');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }));
    });
    if (delay) {
      expect(
        (
          screen.getByRole('button', {
            name: 'Gửi lại sau 4 giây',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true);
      await advance(delay);
    }
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }));
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(keyOf(request.mock.calls[1][1])).not.toBe(
      keyOf(request.mock.calls[0][1]),
    );
  },
);

it('aborts an unmounted resend and ignores a late success', async () => {
  const pending = deferred();
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockReturnValueOnce(pending.promise);
  const view = resend('RESET');
  fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }));
  view.unmount();
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  await act(async () => {
    pending.resolve(accepted());
  });
  expect(view.onSent).not.toHaveBeenCalled();
  expect(view.onBusyChange.mock.calls).toEqual([[true]]);
});

function otpPage(reset: boolean) {
  return render(
    <MemoryRouter
      initialEntries={[{ pathname: '/verify', state: { phone: '0912345678' } }]}
    >
      <Routes>
        <Route
          path="/verify"
          element={reset ? <ResetPasswordPage /> : <VerifyOtpPage />}
        />
      </Routes>
    </MemoryRouter>,
  );
}
it.each([false, true])(
  'handles wrong and expired OTP without advancing (reset=%s)',
  async (reset) => {
    const request = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'VALIDATION_ERROR' } }, { status: 400 }),
      )
      .mockResolvedValueOnce(
        Response.json({ error: { code: 'OTP_EXPIRED' } }, { status: 409 }),
      );
    otpPage(reset);
    fireEvent.change(screen.getByLabelText(/Mã xác thực/), {
      target: { value: '123456' },
    });
    const submit = () =>
      screen.getByRole('button', {
        name: reset ? 'Xác thực mã' : 'Xác thực tài khoản',
      });
    fireEvent.click(submit());
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Không xác thực được mã',
    );
    fireEvent.click(submit());
    await screen.findByText(/Mã đã hết hạn/);
    expect(screen.queryByLabelText(/^Mật khẩu mới/)).toBeNull();
    expect(keyOf(request.mock.calls[1][1])).not.toBe(
      keyOf(request.mock.calls[0][1]),
    );
  },
);

it('returns from new-password entry to empty OTP after a confirmed RESET resend', async () => {
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(verified())
    .mockResolvedValueOnce(accepted());
  otpPage(true);
  fireEvent.change(screen.getByLabelText(/Mã xác thực/), {
    target: { value: '123456' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Xác thực mã' }));
  fireEvent.change(await screen.findByLabelText(/^Mật khẩu mới/), {
    target: { value: 'new-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Gửi lại mã' }));
  expect(await screen.findByLabelText(/Mã xác thực/)).toHaveProperty(
    'value',
    '',
  );
  expect(screen.queryByLabelText(/^Mật khẩu mới/)).toBeNull();
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual({
    phone: '0912345678',
    purpose: 'RESET',
  });
});

function fillPasswords() {
  for (const [label, value] of [
    ['Mật khẩu hiện tại', 'old-password'],
    ['Mật khẩu mới', 'new-password'],
    ['Nhập lại mật khẩu mới', 'new-password'],
  ])
    fireEvent.change(screen.getByLabelText(label, { exact: true }), {
      target: { value },
    });
}
function passwordPage(transport: GatewayTransport, onSessionEnded = vi.fn()) {
  render(
    <MemoryRouter initialEntries={['/account/password']}>
      <Routes>
        <Route
          path="/account/password"
          element={
            <ChangePasswordPage
              transport={transport}
              homePath="/login"
              onSessionEnded={onSessionEnded}
            />
          }
        />
        <Route path="/login" element={<LoginPage />} />
      </Routes>
    </MemoryRouter>,
  );
  return onSessionEnded;
}
it('validates confirmation locally, handles wrong current password and signs out only on confirmed success', async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: 'CURRENT_PASSWORD_MISMATCH' } },
        { status: 409 },
      ),
    )
    .mockResolvedValueOnce(Response.json({ data: { changed: true } }));
  const ended = passwordPage(transport);
  fillPasswords();
  fireEvent.change(screen.getByLabelText('Nhập lại mật khẩu mới'), {
    target: { value: 'mismatch' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  expect(screen.getByRole('alert').textContent).toContain('không khớp');
  expect(transport).not.toHaveBeenCalled();
  fillPasswords();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  expect((await screen.findByRole('alert')).textContent).toContain(
    'hiện tại không đúng',
  );
  expect(ended).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  await screen.findByText(
    'Đã đổi mật khẩu. Vui lòng đăng nhập bằng mật khẩu mới.',
  );
  expect(ended).toHaveBeenCalledTimes(1);
  expect(transport).toHaveBeenLastCalledWith(
    '/api/v1/auth/password',
    expect.objectContaining({
      method: 'PUT',
      body: JSON.stringify({
        currentPassword: 'old-password',
        newPassword: 'new-password',
      }),
    }),
  );
  expect(keyOf(transport.mock.calls[1][1])).not.toBe(
    keyOf(transport.mock.calls[0][1]),
  );
});

it.each([200, 401])(
  'ignores a late password response %s after switching accounts and blocks duplicate submits',
  async (status) => {
    window.history.replaceState({}, '', '/account/password');
    const pending = deferred();
    const transport = vi.fn((url: string, _init?: RequestInit) =>
      url === '/api/v1/auth/password'
        ? pending.promise
        : Promise.resolve(Response.json({ data: { items: [], total: 0 } })),
    );
    const runtime = {
      transport,
      session: {
        userId: 'account-A',
        actorType: 'PATIENT' as const,
        capabilities: [],
      },
      onUnauthorized: vi.fn(),
    };
    const view = render(<App runtime={runtime} />);
    fillPasswords();
    const button = screen.getByRole('button', { name: 'Lưu mật khẩu mới' });
    fireEvent.click(button);
    fireEvent.click(button);
    const calls = transport.mock.calls.filter(
      ([url]) => url === '/api/v1/auth/password',
    );
    expect(calls).toHaveLength(1);
    view.rerender(
      <App
        runtime={{
          ...runtime,
          session: { ...runtime.session, userId: 'account-B' },
        }}
      />,
    );
    expect(calls[0][1]?.signal?.aborted).toBe(true);
    await act(async () => {
      pending.resolve(
        Response.json(
          status === 200
            ? { data: { changed: true } }
            : { error: { code: 'UNAUTHORIZED' } },
          { status },
        ),
      );
    });
    expect(window.location.pathname).toBe('/account/password');
    expect(screen.getByLabelText('Mật khẩu hiện tại')).toHaveProperty(
      'value',
      '',
    );
    expect(screen.getByText('Người dùng #ount-B')).toBeTruthy();
    expect(runtime.onUnauthorized).not.toHaveBeenCalled();
  },
);

it('aborts password submission when leaving the page', async () => {
  const pending = deferred();
  const transport = vi.fn().mockReturnValue(pending.promise);
  const ended = passwordPage(transport);
  fillPasswords();
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  fireEvent.click(screen.getByRole('link', { name: /Quay lại/ }));
  await act(async () => {
    pending.resolve(Response.json({ data: { changed: true } }));
  });
  expect(transport.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(ended).not.toHaveBeenCalled();
});

it('clears the real runtime and both stores, updates the shell and navigates to login without redundant logout', async () => {
  window.history.replaceState({}, '', '/account/password');
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (url) => {
      if (url === '/api/v1/auth/login')
        return Response.json({
          data: { accessToken: 'test-access', refreshToken: 'test-refresh' },
        });
      if (url === '/api/v1/auth/session')
        return Response.json({
          data: { userId: 'account-A', actorType: 'PATIENT', capabilities: [] },
        });
      if (url === '/api/v1/auth/password')
        return Response.json({ data: { changed: true } });
      return Response.json({ data: { items: [], total: 0 } });
    });
  await loginUser('0912345678', 'old-password', true);
  sessionStorage.setItem('umc_access_token', 'stale-token');
  const listener = vi.fn();
  const unsubscribe = subscribeWebRuntime(listener);
  try {
    render(<App />);
    expect(screen.getByLabelText('Menu tài khoản')).toBeTruthy();
    fillPasswords();
    fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
    await screen.findByText(
      'Đã đổi mật khẩu. Vui lòng đăng nhập bằng mật khẩu mới.',
    );
    expect(getWebRuntime().session).toBeUndefined();
    expect(listener).toHaveBeenLastCalledWith(
      expect.objectContaining({ session: undefined }),
    );
    expect(screen.queryByLabelText('Menu tài khoản')).toBeNull();
    for (const storage of [sessionStorage, localStorage])
      for (const key of [
        'umc_access_token',
        'umc_refresh_token',
        'umc_session',
        'umc_remember',
      ])
        expect(storage.getItem(key)).toBeNull();
    expect(
      request.mock.calls.some(([url]) => url === '/api/v1/auth/logout'),
    ).toBe(false);
    const call = request.mock.calls.find(
      ([url]) => url === '/api/v1/auth/password',
    );
    expect(new Headers(call?.[1]?.headers).get('Authorization')).toBe(
      'Bearer test-access',
    );
  } finally {
    unsubscribe();
  }
});

it('redirects a guest account-password route to login without protected writes', async () => {
  window.history.replaceState({}, '', '/account/password');
  const transport = vi.fn(async () =>
    Response.json({ data: { items: [], total: 0 } }),
  );
  render(<App runtime={{ transport, onUnauthorized: vi.fn() }} />);
  await screen.findByRole('button', { name: /Đăng nhập ngay/ });
  expect(window.location.pathname).toBe('/login');
  expect(transport.mock.calls).toHaveLength(0);
});

it('does not render a single-option language dropdown on auth pages', () => {
  render(
    <MemoryRouter initialEntries={['/login']}>
      <LoginPage />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('combobox', { name: /ngôn ngữ/i })).toBeNull();
});

it('shows clear message for 409 OTP_NOT_RESENDABLE_YET on RegisterPage', async () => {
  const { RegisterPage } =
    await import('../src/features/identity/RegisterPage');
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
    Response.json(
      { error: { code: 'OTP_NOT_RESENDABLE_YET' } },
      { status: 409 },
    ),
  );
  render(
    <MemoryRouter initialEntries={['/register']}>
      <RegisterPage />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText(/Số điện thoại/), {
    target: { value: '0912345678' },
  });
  fireEvent.change(screen.getByLabelText(/Email/), {
    target: { value: 'hung@example.com' },
  });
  fireEvent.change(screen.getByLabelText(/Mật khẩu/), {
    target: { value: 'StrongPass123' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: /Gửi mã xác thực qua email/i }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Mã xác thực đã được gửi gần đây',
  );
});
