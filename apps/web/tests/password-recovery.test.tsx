import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { ForgotPasswordPage } from '../src/features/identity/ForgotPasswordPage';
import { ResetPasswordPage } from '../src/features/identity/ResetPasswordPage';

afterEach(cleanup);

it('verifies RESET before collecting matching passwords, then waits for IA-008 and returns to OTP on expiry', async () => {
  const request = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      Response.json({ data: { accepted: true, retryAfterSeconds: 60 } }),
    )
    .mockResolvedValueOnce(Response.json({ data: { verified: true } }))
    .mockResolvedValueOnce(
      Response.json({ error: { code: 'OTP_EXPIRED' } }, { status: 409 }),
    )
    .mockResolvedValueOnce(Response.json({ data: { verified: true } }))
    .mockResolvedValueOnce(Response.json({ data: { changed: true } }));
  render(
    <MemoryRouter initialEntries={['/forgot-password']}>
      <Routes>
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/forgot-password/reset" element={<ResetPasswordPage />} />
      </Routes>
    </MemoryRouter>,
  );

  fireEvent.change(screen.getByLabelText(/Số điện thoại/), {
    target: { value: '0912 345 678' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Gửi mã xác thực qua email' }),
  );
  fireEvent.change(await screen.findByLabelText(/Mã xác thực/), {
    target: { value: '123456' },
  });
  expect(screen.queryByLabelText(/^Mật khẩu mới/)).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Xác thực mã' }));
  fireEvent.change(await screen.findByLabelText(/^Mật khẩu mới/), {
    target: { value: 'demo-password' },
  });
  fireEvent.change(screen.getByLabelText(/^Nhập lại mật khẩu/), {
    target: { value: 'different' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  expect(screen.getByRole('alert').textContent).toContain('không khớp');
  expect(request).toHaveBeenCalledTimes(2);
  fireEvent.change(screen.getByLabelText(/^Nhập lại mật khẩu/), {
    target: { value: 'demo-password' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  expect((await screen.findByRole('alert')).textContent).toContain('hết hạn');
  expect(screen.queryByLabelText(/^Mật khẩu mới/)).toBeNull();
  expect(screen.getByLabelText(/Mã xác thực/)).toHaveProperty('value', '');
  expect(request).toHaveBeenNthCalledWith(
    2,
    '/api/v1/auth/otp/verify',
    expect.objectContaining({
      body: JSON.stringify({
        phone: '0912345678',
        purpose: 'RESET',
        otpCode: '123456',
      }),
    }),
  );
  expect(request).toHaveBeenNthCalledWith(
    3,
    '/api/v1/auth/password/reset',
    expect.objectContaining({
      body: JSON.stringify({
        phone: '0912345678',
        otpCode: '123456',
        newPassword: 'demo-password',
      }),
    }),
  );

  fireEvent.change(screen.getByLabelText(/Mã xác thực/), {
    target: { value: '654321' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Xác thực mã' }));
  expect(await screen.findByLabelText(/^Mật khẩu mới/)).toHaveProperty(
    'value',
    '',
  );
  expect(
    screen.queryByRole('heading', { name: 'Đặt lại mật khẩu thành công' }),
  ).toBeNull();
  for (const label of [/^Mật khẩu mới/, /^Nhập lại mật khẩu/]) {
    fireEvent.change(screen.getByLabelText(label), {
      target: { value: 'demo-password' },
    });
  }
  fireEvent.click(screen.getByRole('button', { name: 'Lưu mật khẩu mới' }));
  await screen.findByRole('heading', { name: 'Đặt lại mật khẩu thành công' });
  expect(screen.getByLabelText('Ngôn ngữ')).toBeTruthy();
  expect(screen.getByText('Thông tin của bạn luôn được bảo mật')).toBeTruthy();
  expect(screen.queryByLabelText(/Mã xác thực/)).toBeNull();
  expect(screen.queryByLabelText(/^Mật khẩu mới/)).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'Quay lại đăng nhập' })
      .getAttribute('href'),
  ).toBe('/login');
  for (const [, init] of request.mock.calls) {
    expect(new Headers(init?.headers).get('Idempotency-Key')).toMatch(
      /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i,
    );
  }
});
