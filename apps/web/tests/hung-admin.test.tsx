import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { createIdentityAdminApi } from '../src/features/identity/adminApi';
import type {
  IdentityAdminApi,
  StaffAccount,
} from '../src/features/identity/adminApi';
import { StaffPermissionsPage } from '../src/features/identity/StaffPermissionsPage';
import { AuditPage } from '../src/features/identity/AuditPage';
import { BillingReportPage } from '../src/features/billing/BillingReportPage';
import type { BillingApi } from '../src/features/billing/types';
import type { AppointmentApi } from '../src/features/appointment/types';
import { App } from '../src/app/App';
import type { WebSession } from '../src/app/runtime';

const staffId = '00000000-0000-4000-8000-000000000001';
const otherId = '00000000-0000-4000-8000-000000000002';
const staff: StaffAccount = {
  id: staffId,
  phone: '0900000001',
  actorType: 'STAFF',
  status: 'ACTIVE',
  version: 3,
  capabilities: [{ capability: 'ADMIN', scopeKey: 'GLOBAL', enabled: true }],
};
const response = (data: unknown) => Response.json({ data });
const failure = (code: string, status = 409) =>
  Object.assign(new Error(code), { status, code });
const mockApi = () => ({
  listStaff: vi.fn().mockResolvedValue({ items: [staff], total: 1 }),
  updateRoles: vi.fn().mockResolvedValue({
    staffId,
    version: 4,
    capabilities: staff.capabilities,
  }),
  listAudit: vi.fn().mockResolvedValue({ items: [], total: 0 }),
});
const wrap = (element: React.ReactNode) =>
  render(<MemoryRouter>{element}</MemoryRouter>);
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

it('rejects mismatched role acknowledgments and malformed audit dates', async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(
      response({ staffId: otherId, version: 4, capabilities: [] }),
    )
    .mockResolvedValueOnce(
      response({
        items: [
          {
            id: staffId,
            actorUserId: null,
            targetId: null,
            action: 'LOGIN',
            detail: {},
            correlationId: 'trace',
            at: 'invalid',
          },
        ],
        total: 1,
      }),
    );
  const api = createIdentityAdminApi(transport, async () => 'lease');
  await expect(
    api.updateRoles(staffId, { expectedVersion: 3, capabilities: [] }, 'key'),
  ).rejects.toMatchObject({ status: 502 });
  await expect(api.listAudit({ page: 1, limit: 20 })).rejects.toMatchObject({
    status: 502,
  });
});

it.each([
  undefined,
  { userId: otherId, actorType: 'PATIENT', capabilities: ['ADMIN'] },
  { userId: otherId, actorType: 'DOCTOR', capabilities: ['ADMIN'] },
] as Array<WebSession | undefined>)(
  'requires the STAFF actor even if another actor claims ADMIN: %j',
  (session) => {
    window.history.replaceState({}, '', '/staff/permissions');
    const transport = vi
      .fn()
      .mockResolvedValue(response({ items: [], total: 0 }));
    render(<App runtime={{ transport, session, onUnauthorized: vi.fn() }} />);
    expect(
      screen.getByRole('heading', { name: 'Không đủ quyền' }),
    ).toBeTruthy();
    expect(
      transport.mock.calls.some((call) => String(call[0]).includes('/admin/')),
    ).toBe(false);
  },
);

it('opens the authorized route and discards its account data and pending reads after access is revoked', async () => {
  window.history.replaceState({}, '', '/staff/permissions');
  const transport = vi.fn(async (url: string) =>
    response(
      url.includes('/admin/staff')
        ? { items: [staff], total: 1 }
        : { items: [], total: 0 },
    ),
  );
  const runtime = {
    transport,
    session: {
      userId: staffId,
      actorType: 'STAFF' as const,
      capabilities: ['ADMIN'],
      tokenVersion: 3,
    },
    onUnauthorized: vi.fn(),
  };
  const view = render(<App runtime={runtime} />);
  expect(await screen.findByText(staff.phone)).toBeTruthy();
  const call = transport.mock.calls.findIndex(([url]) =>
    url.includes('/admin/staff'),
  );
  view.rerender(
    <App
      runtime={{
        ...runtime,
        session: {
          ...runtime.session,
          capabilities: ['CASHIER'],
          tokenVersion: 4,
        },
      }}
    />,
  );
  expect(screen.getByRole('heading', { name: 'Không đủ quyền' })).toBeTruthy();
  expect(screen.queryByText(staff.phone)).toBeNull();
  expect(call).toBeGreaterThanOrEqual(0);
});

it('uses Identity routes, lease, version, idempotency and filters without changing their contracts', async () => {
  const transport = vi
    .fn()
    .mockResolvedValueOnce(response({ items: [staff], total: 21 }))
    .mockResolvedValueOnce(
      response({ staffId, version: 4, capabilities: staff.capabilities }),
    )
    .mockResolvedValueOnce(response({ items: [], total: 0 }));
  const lease = vi.fn().mockResolvedValue('lease');
  const api = createIdentityAdminApi(transport, lease);
  const signal = new AbortController().signal;
  await api.listStaff({ page: 2, limit: 20, departmentId: otherId }, signal);
  expect(transport).toHaveBeenNthCalledWith(
    1,
    `/api/v1/admin/staff?page=2&limit=20&departmentId=${otherId}`,
    { signal },
  );
  const input = {
    expectedVersion: 3,
    capabilities: [{ capability: 'ADMIN', scopeKey: 'GLOBAL', enabled: false }],
  };
  await api.updateRoles(staffId, input, 'same-key', signal);
  expect(lease).toHaveBeenCalledWith('IA-012');
  expect(transport).toHaveBeenNthCalledWith(
    2,
    `/api/v1/admin/staff/${staffId}/roles`,
    expect.objectContaining({
      method: 'PUT',
      signal,
      body: JSON.stringify(input),
      headers: expect.objectContaining({
        'Idempotency-Key': 'same-key',
        'X-Authorization-Lease': 'lease',
      }),
    }),
  );
  await api.listAudit(
    {
      page: 1,
      limit: 20,
      from: '2026-12-01',
      to: '2026-12-02',
      actorUserId: otherId,
      action: 'STAFF_ROLES_CHANGED',
    },
    signal,
  );
  expect(transport.mock.calls[2][0]).toBe(
    `/api/v1/admin/audit?page=1&limit=20&from=2026-12-01&to=2026-12-02&actorUserId=${otherId}&action=STAFF_ROLES_CHANGED`,
  );
});

it('does not send a role update without a valid lease and rejects malformed lists', async () => {
  const transport = vi
    .fn()
    .mockResolvedValue(
      response({ items: [{ ...staff, version: '3' }], total: 1 }),
    );
  const api = createIdentityAdminApi(transport);
  await expect(
    api.updateRoles(staffId, { expectedVersion: 3, capabilities: [] }, 'key'),
  ).rejects.toMatchObject({ requestNotSent: true });
  expect(transport).not.toHaveBeenCalled();
  await expect(api.listStaff({ page: 1, limit: 20 })).rejects.toMatchObject({
    status: 502,
  });
});

it('preserves conflict codes and correlation IDs from Identity', async () => {
  const api = createIdentityAdminApi(
    vi.fn().mockResolvedValue(
      Response.json(
        {
          error: {
            code: 'LAST_ADMIN_REQUIRED',
            message: 'Không được thu hồi ADMIN cuối cùng.',
          },
          meta: { correlationId: 'lookup' },
        },
        { status: 409 },
      ),
    ),
    async () => 'lease',
  );
  await expect(
    api.updateRoles(staffId, { expectedVersion: 3, capabilities: [] }, 'key'),
  ).rejects.toMatchObject({
    status: 409,
    code: 'LAST_ADMIN_REQUIRED',
    correlationId: 'lookup',
  });
});

async function editStaff() {
  fireEvent.click(
    await screen.findByRole('button', { name: 'Chỉnh sửa quyền 0900000001' }),
  );
  fireEvent.change(screen.getByLabelText('Phạm vi (scopeKey)'), {
    target: { value: 'GLOBAL' },
  });
  return screen.getByRole('button', { name: 'Lưu quyền' });
}

it('explains permissions and displays a last-admin rejection as an unsuccessful action', async () => {
  const api = mockApi();
  api.updateRoles.mockRejectedValue(failure('LAST_ADMIN_REQUIRED'));
  wrap(<StaffPermissionsPage api={api} userId={otherId} />);
  fireEvent.click(screen.getByText('Ý nghĩa quyền và phạm vi'));
  expect(screen.getByText(/Duyệt độc lập với người đóng góp/)).toBeTruthy();
  const save = await editStaff();
  fireEvent.change(screen.getByLabelText('Quyền'), {
    target: { value: 'ADMIN' },
  });
  fireEvent.change(screen.getByLabelText('Trạng thái cấp quyền'), {
    target: { value: 'false' },
  });
  fireEvent.click(save);
  await screen.findByRole('heading', {
    name: 'Không thể thu hồi ADMIN cuối cùng',
  });
  expect(screen.getByRole('alert').textContent).toContain(
    'Quyền chưa được thay đổi',
  );
  expect(screen.queryByText('Đã lưu quyền nhân viên.')).toBeNull();
  expect(
    screen.queryByRole('heading', { name: 'Chưa tải được dữ liệu' }),
  ).toBeNull();
  expect(api.updateRoles).toHaveBeenCalledWith(
    staffId,
    {
      expectedVersion: 3,
      capabilities: [
        { capability: 'ADMIN', scopeKey: 'GLOBAL', enabled: false },
      ],
    },
    expect.any(String),
    expect.any(AbortSignal),
  );
});

it('blocks duplicate submissions and refreshes our own session only after the server accepts', async () => {
  const api = mockApi();
  let finish!: (value: unknown) => void;
  api.updateRoles.mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const refresh = vi.fn().mockResolvedValue(undefined);
  wrap(
    <StaffPermissionsPage
      api={api as IdentityAdminApi}
      userId={staffId}
      onOwnPermissionsChanged={refresh}
    />,
  );
  const save = await editStaff();
  fireEvent.click(save);
  fireEvent.click(save);
  expect(api.updateRoles).toHaveBeenCalledTimes(1);
  expect(refresh).not.toHaveBeenCalled();
  finish({ staffId, version: 4, capabilities: staff.capabilities });
  await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
  expect(
    await screen.findByText('Đã lưu quyền và cập nhật phiên của bạn.'),
  ).toBeTruthy();
});

it('retries an ambiguous write with the identical version, assignment and key', async () => {
  const api = mockApi();
  api.updateRoles.mockRejectedValueOnce(new TypeError('network'));
  wrap(<StaffPermissionsPage api={api as IdentityAdminApi} userId={otherId} />);
  fireEvent.click(await editStaff());
  const retry = await screen.findByRole('button', {
    name: 'Thử lại cùng yêu cầu',
  });
  expect(screen.getByLabelText('Phạm vi (scopeKey)')).toHaveProperty(
    'disabled',
    true,
  );
  fireEvent.click(retry);
  await screen.findByText('Đã lưu quyền nhân viên.');
  const first = api.updateRoles.mock.calls[0];
  const second = api.updateRoles.mock.calls[1];
  expect(second.slice(0, 3)).toEqual(first.slice(0, 3));
});

it.each(['STAFF_VERSION_CONFLICT', 'LAST_ADMIN_REQUIRED'])(
  'requires a reload after %s and keeps the last accepted capabilities',
  async (code) => {
    const api = mockApi();
    api.updateRoles.mockRejectedValueOnce(failure(code));
    wrap(
      <StaffPermissionsPage api={api as IdentityAdminApi} userId={otherId} />,
    );
    fireEvent.click(await editStaff());
    await screen.findByRole('button', { name: 'Tải lại dữ liệu nhân viên' });
    expect(screen.getByRole('button', { name: 'Lưu quyền' })).toHaveProperty(
      'disabled',
      true,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Tải lại dữ liệu nhân viên' }),
    );
    await waitFor(() => expect(api.listStaff).toHaveBeenCalledTimes(2));
    expect(api.updateRoles).toHaveBeenCalledTimes(1);
  },
);

it('paginates staff on the server and aborts the previous account request', async () => {
  const api = mockApi();
  api.listStaff.mockResolvedValue({ items: [staff], total: 21 });
  const view = wrap(
    <StaffPermissionsPage api={api as IdentityAdminApi} userId={otherId} />,
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
  await waitFor(() =>
    expect(api.listStaff).toHaveBeenLastCalledWith(
      { page: 2, limit: 20, departmentId: '' },
      expect.any(AbortSignal),
    ),
  );
  expect(api.listStaff.mock.calls[0][1].aborted).toBe(true);
  view.unmount();
  expect(api.listStaff.mock.calls[1][1].aborted).toBe(true);
});

it('filters and paginates real Identity audit, renders payload as text and rejects invalid dates', async () => {
  const api = mockApi();
  api.listAudit.mockResolvedValue({
    items: [
      {
        id: staffId,
        actorUserId: otherId,
        action: 'STAFF_ROLES_CHANGED',
        targetId: staffId,
        detail: { via: '<script>alert(1)</script>' },
        correlationId: 'lookup-audit',
        at: '2026-12-01T07:00:00Z',
      },
    ],
    total: 21,
  });
  wrap(<AuditPage api={api as IdentityAdminApi} />);
  expect(await screen.findByText('STAFF_ROLES_CHANGED')).toBeTruthy();
  expect(screen.getByText(/Chưa bao gồm thay đổi giá/)).toBeTruthy();
  expect(document.querySelector('script')).toBeNull();
  fireEvent.change(screen.getByLabelText('Từ ngày'), {
    target: { value: '2026-12-02' },
  });
  fireEvent.change(screen.getByLabelText('Đến trước ngày'), {
    target: { value: '2026-12-01' },
  });
  expect(
    screen.getByRole('button', { name: 'Tra cứu nhật ký' }),
  ).toHaveProperty('disabled', true);
  fireEvent.change(screen.getByLabelText('Từ ngày'), {
    target: { value: '2026-11-30' },
  });
  fireEvent.change(screen.getByLabelText('Mã người thực hiện'), {
    target: { value: otherId },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tra cứu nhật ký' }));
  await waitFor(() =>
    expect(api.listAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({
        from: '2026-11-30',
        to: '2026-12-01',
        actorUserId: otherId,
        page: 1,
      }),
      expect.any(AbortSignal),
    ),
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
  await waitFor(() =>
    expect(api.listAudit).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2, from: '2026-11-30' }),
      expect.any(AbortSignal),
    ),
  );
});

it.each([
  '/staff/summary',
  '/staff/permissions',
  '/staff/audit',
  '/staff/reports',
])(
  'denies unauthorized deep links without calling an admin API: %s',
  async (path) => {
    window.history.replaceState({}, '', path);
    const transport = vi
      .fn()
      .mockResolvedValue(response({ items: [], total: 0 }));
    render(
      <App
        runtime={{
          transport,
          session: {
            userId: otherId,
            actorType: 'STAFF',
            capabilities: ['CASHIER'],
          },
          onUnauthorized: vi.fn(),
        }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Không đủ quyền' }),
    ).toBeTruthy();
    expect(
      transport.mock.calls.some((call) => String(call[0]).includes('/admin/')),
    ).toBe(false);
  },
);

it('keeps each source asOf, displays genuine zero totals, and sends the exclusive day range', async () => {
  const api = {
    getReportSummary: vi.fn().mockResolvedValue({
      receivedVnd: 0,
      refundedVnd: 50000,
      asOf: '2026-12-01T03:00:00Z',
    }),
  };
  const appointments = {
    getAdminSummary: vi.fn().mockResolvedValue({
      booked: 4,
      completed: 2,
      asOf: '2026-12-01T04:00:00Z',
      syncStatus: 'DEGRADED',
    }),
  };
  wrap(
    <BillingReportPage
      api={api as unknown as BillingApi}
      appointmentApi={appointments as unknown as AppointmentApi}
    />,
  );
  await screen.findByText('0 ₫');
  fireEvent.change(screen.getByLabelText('Ngày báo cáo'), {
    target: { value: '2026-12-01' },
  });
  await waitFor(() =>
    expect(api.getReportSummary).toHaveBeenLastCalledWith(
      { from: '2026-12-01', to: '2026-12-02' },
      expect.any(AbortSignal),
    ),
  );
  expect(appointments.getAdminSummary).toHaveBeenLastCalledWith(
    '2026-12-01',
    expect.any(AbortSignal),
  );
  expect(await screen.findByText(/Billing · asOf 10:00/)).toBeTruthy();
  expect(screen.getByText(/Appointment · asOf 11:00/)).toBeTruthy();
  expect(screen.getByText('Đồng bộ cần kiểm tra')).toBeTruthy();
  expect(screen.getByText(/chưa có nguồn tổng hợp/)).toBeTruthy();
  // Refunds may exceed today's receipts; both independent totals use one scale.
  const received = screen.getByRole('meter', {
    name: 'Số tiền đã thu trên cùng thang đo',
  });
  const refunded = screen.getByRole('meter', {
    name: 'Số tiền đã hoàn trên cùng thang đo',
  });
  expect(received.getAttribute('value')).toBe('0');
  expect(refunded.getAttribute('value')).toBe('50000');
  expect(received.getAttribute('max')).toBe('50000');
  expect(refunded.getAttribute('max')).toBe('50000');
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date());
  fireEvent.change(screen.getByLabelText('Ngày báo cáo'), {
    target: { value: '2020-01-01' },
  });
  await screen.findByText('0 ₫');
  fireEvent.click(screen.getByRole('button', { name: 'Hôm nay' }));
  await waitFor(() =>
    expect(api.getReportSummary).toHaveBeenLastCalledWith(
      expect.objectContaining({ from: today }),
      expect.any(AbortSignal),
    ),
  );
});

it('keeps successful Appointment data when Billing fails without showing invented revenue', async () => {
  const api = {
    getReportSummary: vi
      .fn()
      .mockRejectedValue(failure('BILLING_UNAVAILABLE', 503)),
  };
  const appointments = {
    getAdminSummary: vi.fn().mockResolvedValue({
      booked: 4,
      completed: 2,
      asOf: '2026-12-01T04:00:00Z',
      syncStatus: 'UNKNOWN',
    }),
  };
  wrap(
    <BillingReportPage
      api={api as unknown as BillingApi}
      appointmentApi={appointments as unknown as AppointmentApi}
    />,
  );
  await screen.findByText('4');
  await screen.findByRole('alert');
  expect(screen.queryByText('0 ₫')).toBeNull();
  expect(screen.getByRole('button', { name: 'Thử tải lại' })).toBeTruthy();
});

it('refreshes the JWT and replaces stored capabilities after changing our own permissions', async () => {
  vi.resetModules();
  sessionStorage.clear();
  localStorage.clear();
  const session: WebSession = {
    userId: staffId,
    actorType: 'STAFF',
    capabilities: ['ADMIN'],
    tokenVersion: 3,
  };
  const fetchMock = vi
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      response({ accessToken: 'before', refreshToken: 'refresh' }),
    )
    .mockResolvedValueOnce(response(session))
    .mockResolvedValueOnce(
      response({ accessToken: 'after', refreshToken: 'rotated' }),
    )
    .mockResolvedValueOnce(
      response({
        ...session,
        tokenVersion: 4,
        capabilities: [
          { capability: 'CASHIER', scopeKey: 'GLOBAL', enabled: true },
        ],
      }),
    );
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'password');
  await runtime.refreshSessionPermissions();
  expect(fetchMock.mock.calls[2][0]).toBe('/api/v1/auth/refresh');
  expect(runtime.getWebRuntime().session?.capabilities).toEqual(['CASHIER']);
  expect(JSON.parse(sessionStorage.getItem('umc_session')!).tokenVersion).toBe(
    4,
  );
  runtime.clearAuthSession();
});

it('clears old ADMIN access if the refreshed session cannot be confirmed', async () => {
  vi.resetModules();
  sessionStorage.clear();
  localStorage.clear();
  window.history.replaceState({}, '', '/login');
  vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      response({ accessToken: 'before', refreshToken: 'refresh' }),
    )
    .mockResolvedValueOnce(
      response({
        userId: staffId,
        actorType: 'STAFF',
        capabilities: ['ADMIN'],
      }),
    )
    .mockResolvedValueOnce(
      response({ accessToken: 'after', refreshToken: 'rotated' }),
    )
    .mockResolvedValueOnce(
      response({
        userId: otherId,
        actorType: 'STAFF',
        capabilities: ['ADMIN'],
      }),
    );
  const runtime = await import('../src/app/runtime');
  await runtime.loginUser('0900000001', 'password');
  await expect(runtime.refreshSessionPermissions()).rejects.toThrow(
    'Không cập nhật được quyền',
  );
  expect(runtime.getWebRuntime().session).toBeUndefined();
  expect(sessionStorage.getItem('umc_access_token')).toBeNull();
});
