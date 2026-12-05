import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import type { WebSession } from '../src/app/runtime';
import type { BillingApi } from '../src/features/billing/types';
import { createNotificationApi } from '../src/features/notification/api';
import {
  NotificationBell,
  NotificationProvider,
} from '../src/features/notification/NotificationProvider';
import { NotificationsPage } from '../src/features/notification/NotificationsPage';
import {
  notificationTarget,
  resolveNotificationTarget,
} from '../src/features/notification/targets';
import type {
  NotificationApi,
  UserNotification,
} from '../src/features/notification/types';

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const patient: WebSession = {
  userId: uuid(90),
  actorType: 'PATIENT',
  capabilities: [],
};
const first: UserNotification = {
  id: uuid(1),
  kind: 'APPOINTMENT',
  title: 'Lịch khám có cập nhật',
  body: 'Mở ứng dụng để xem trạng thái đã được hệ thống xác nhận.',
  payload: { appointmentId: uuid(101) },
  readAt: null,
  createdAt: '2026-12-01T03:00:00Z',
};
const second: UserNotification = {
  ...first,
  id: uuid(2),
  title: 'Viện phí có cập nhật',
  kind: 'BILLING',
  payload: { chargeId: uuid(201) },
  readAt: '2026-12-01T02:00:00Z',
  createdAt: '2026-12-01T01:00:00Z',
};
const billingApi = { getCharge: vi.fn() } as unknown as BillingApi;
function fakeApi(initial = [first, second]): NotificationApi {
  let rows = initial.map((row) => ({ ...row }));
  return {
    list: vi.fn(async (query = {}) => {
      const matching = query.unreadOnly
        ? rows.filter((row) => !row.readAt)
        : rows;
      const start = ((query.page ?? 1) - 1) * (query.limit ?? 20);
      return {
        items: matching.slice(start, start + (query.limit ?? 20)),
        total: matching.length,
      };
    }),
    markRead: vi.fn(async (id: string) => {
      const readAt =
        rows.find((row) => row.id === id)?.readAt || '2026-12-01T04:00:00Z';
      rows = rows.map((row) => (row.id === id ? { ...row, readAt } : row));
      return { notificationId: id, readAt };
    }),
  };
}
function LocationProbe() {
  const location = useLocation();
  return (
    <output aria-label="Trang đích">
      {location.pathname + location.search}
    </output>
  );
}
function Tree({
  api,
  session = patient,
}: {
  api: NotificationApi;
  session?: WebSession;
}) {
  return (
    <NotificationProvider
      key={session?.userId || 'public'}
      api={api}
      userId={session?.userId}
    >
      <NotificationBell />
      <Routes>
        <Route
          path="/notifications"
          element={
            <NotificationsPage
              session={session}
              billingApi={billingApi}
              homePath="/patient/home"
            />
          }
        />
        <Route path="*" element={<LocationProbe />} />
      </Routes>
    </NotificationProvider>
  );
}
function show(api: NotificationApi, path = '/notifications') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Tree api={api} />
    </MemoryRouter>,
  );
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

it('lists the authenticated account, shows read states and updates the real unread badge', async () => {
  const api = fakeApi();
  show(api);
  await screen.findByRole('button', { name: `Chọn thông báo: ${first.title}` });
  expect(
    screen.getByRole('link', { name: 'Thông báo' }).getAttribute('title'),
  ).toBe('1 thông báo chưa đọc');
  expect(api.list).toHaveBeenCalledWith(
    { page: 1, limit: 20, unreadOnly: false },
    expect.any(AbortSignal),
  );
  expect(
    screen.getByText('Chưa đọc', { selector: '.hn-read-state' }),
  ).toBeTruthy();
  expect(
    screen.getByText('Đã đọc', { selector: '.hn-read-state' }),
  ).toBeTruthy();
});

it('waits for PATCH before changing read state and blocks repeated clicks', async () => {
  const api = fakeApi();
  const original = vi.mocked(api.markRead).getMockImplementation()!;
  let finish!: () => void;
  vi.mocked(api.markRead).mockImplementation(async (...args) => {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    return original(...args);
  });
  show(api);
  const button = await screen.findByRole('button', {
    name: /Đánh dấu thông báo này đã đọc/,
  });
  await waitFor(() => expect(button.matches(':disabled')).toBe(false));
  fireEvent.click(button);
  fireEvent.click(button);
  expect(api.markRead).toHaveBeenCalledTimes(1);
  expect(
    screen.getByText('Chưa đọc', { selector: '.hn-read-state' }),
  ).toBeTruthy();
  await act(async () => finish());
  await waitFor(() =>
    expect(
      screen.queryByText('Chưa đọc', { selector: '.hn-read-state' }),
    ).toBeNull(),
  );
  expect(button.matches(':disabled')).toBe(true);
  await waitFor(() =>
    expect(
      screen.getByRole('link', { name: 'Thông báo' }).getAttribute('title'),
    ).toBe('0 thông báo chưa đọc'),
  );
});

it('keeps unread state on failure and reuses the same idempotency key on retry', async () => {
  const api = fakeApi();
  const original = vi.mocked(api.markRead).getMockImplementation()!;
  vi.mocked(api.markRead)
    .mockRejectedValueOnce(new Error('Mất kết nối'))
    .mockImplementation(original);
  show(api);
  await screen.findByRole('button', { name: `Chọn thông báo: ${first.title}` });
  const button = screen.getByRole('button', {
    name: /Đánh dấu thông báo này đã đọc/,
  });
  fireEvent.click(button);
  await screen.findByText('Mất kết nối');
  expect(
    screen.getByText('Chưa đọc', { selector: '.hn-read-state' }),
  ).toBeTruthy();
  fireEvent.click(button);
  await waitFor(() => expect(api.markRead).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(api.markRead).mock.calls;
  expect(calls[1][0]).toBe(calls[0][0]);
  expect(calls[1][1]).toBe(calls[0][1]);
});

it('filters unread through the server and shows the read-all empty state after marking the last item', async () => {
  const api = fakeApi();
  show(api, '/notifications?filter=unread');
  await screen.findByRole('button', { name: `Chọn thông báo: ${first.title}` });
  expect(
    screen.queryByRole('button', { name: `Chọn thông báo: ${second.title}` }),
  ).toBeNull();
  fireEvent.click(
    screen.getByRole('button', { name: /Đánh dấu thông báo này đã đọc/ }),
  );
  expect(await screen.findByText('Bạn đã đọc hết thông báo')).toBeTruthy();
  expect(api.list).toHaveBeenCalledWith(
    { page: 1, limit: 20, unreadOnly: true },
    expect.any(AbortSignal),
  );
});

it('selects a notification without marking other rows read and leaves already-read rows unchanged', async () => {
  const api = fakeApi();
  show(api);
  fireEvent.click(
    await screen.findByRole('button', {
      name: `Chọn thông báo: ${second.title}`,
    }),
  );
  expect(
    screen
      .getByRole('button', { name: /Đánh dấu thông báo này đã đọc/ })
      .matches(':disabled'),
  ).toBe(true);
  expect(api.markRead).not.toHaveBeenCalled();
});

it('opens a verified appointment destination only after the unread PATCH succeeds', async () => {
  const api = fakeApi();
  show(api);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xem lịch khám →' }),
  );
  expect((await screen.findByLabelText('Trang đích')).textContent).toBe(
    `/patient/appointments/${uuid(101)}`,
  );
  expect(api.markRead).toHaveBeenCalledTimes(1);
});

it('does not navigate after a failed mark-read request', async () => {
  const api = fakeApi();
  vi.mocked(api.markRead).mockRejectedValue(new Error('Không cập nhật được'));
  show(api);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xem lịch khám →' }),
  );
  await screen.findByText('Không cập nhật được');
  expect(screen.queryByLabelText('Trang đích')).toBeNull();
});

it('shows loading and recoverable errors instead of reporting an empty inbox', async () => {
  const api = fakeApi();
  vi.mocked(api.list).mockImplementation(async (query) => {
    if (query?.limit === 1) return { items: [], total: 0 };
    throw new Error('Dịch vụ tạm thời chưa sẵn sàng');
  });
  show(api);
  expect(await screen.findByRole('alert')).toBeTruthy();
  expect(screen.queryByText('Bạn chưa có thông báo')).toBeNull();
  vi.mocked(api.list).mockResolvedValue({ items: [], total: 0 });
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  expect(await screen.findByText('Bạn chưa có thông báo')).toBeTruthy();
});

it('keeps previously loaded notifications when a manual refresh fails', async () => {
  const api = fakeApi();
  show(api);
  await screen.findByRole('button', { name: `Chọn thông báo: ${first.title}` });
  vi.mocked(api.list).mockRejectedValue(new Error('Lỗi tải lại'));
  fireEvent.click(screen.getByRole('button', { name: 'Tải lại' }));
  await screen.findByText('Lỗi tải lại');
  expect(
    screen.getByRole('button', { name: `Chọn thông báo: ${first.title}` }),
  ).toBeTruthy();
});

it('blocks item selection and opening during a list refresh without aborting that read', async () => {
  const api = fakeApi();
  show(api);
  await screen.findByRole('button', { name: `Chọn thông báo: ${first.title}` });
  const original = vi.mocked(api.list).getMockImplementation()!;
  let finish!: () => void;
  let readSignal: AbortSignal | undefined;
  vi.mocked(api.list).mockImplementation(async (query, signal) => {
    if (query?.limit === 20) {
      readSignal = signal;
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
    }
    return original(query, signal);
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tải lại' }));
  await screen.findByText('Đang tải thông báo…');
  const select = screen.getByRole('button', {
    name: `Chọn thông báo: ${second.title}`,
  });
  const open = screen.getByRole('button', { name: 'Xem lịch khám →' });
  expect(select.matches(':disabled')).toBe(true);
  expect(open.matches(':disabled')).toBe(true);
  fireEvent.click(select);
  fireEvent.click(open);
  expect(api.markRead).not.toHaveBeenCalled();
  expect(readSignal?.aborted).toBe(false);
  await act(async () => finish());
  await waitFor(() => expect(open.matches(':disabled')).toBe(false));
});

it('requests later pages from the server without treating page-one totals as unread counts', async () => {
  const api = fakeApi(
    Array.from({ length: 21 }, (_, i) => ({
      ...first,
      id: uuid(i + 1),
      readAt: i === 20 ? null : first.createdAt,
    })),
  );
  show(api);
  fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
  await waitFor(() =>
    expect(api.list).toHaveBeenCalledWith(
      { page: 2, limit: 20, unreadOnly: false },
      expect.any(AbortSignal),
    ),
  );
  expect(
    screen.getByRole('link', { name: 'Thông báo' }).getAttribute('title'),
  ).toBe('1 thông báo chưa đọc');
});

it('aborts in-flight page reads on unmount', async () => {
  const api = fakeApi();
  let signal: AbortSignal | undefined;
  vi.mocked(api.list).mockImplementation(async (query, current) => {
    if (query?.limit === 1) return { items: [], total: 0 };
    signal = current;
    return new Promise(() => {});
  });
  const view = show(api);
  await act(async () => {});
  view.unmount();
  expect(signal?.aborted).toBe(true);
});

it('clears previous-account content and ignores its late response after switching accounts', async () => {
  const oldApi = fakeApi();
  let finish!: (value: { items: UserNotification[]; total: number }) => void;
  vi.mocked(oldApi.list).mockImplementation(
    async () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const newApi = fakeApi([]);
  const view = render(
    <MemoryRouter initialEntries={['/notifications']}>
      <Tree api={oldApi} />
    </MemoryRouter>,
  );
  await act(async () => {});
  view.rerender(
    <MemoryRouter initialEntries={['/notifications']}>
      <Tree api={newApi} session={{ ...patient, userId: uuid(91) }} />
    </MemoryRouter>,
  );
  await screen.findByText('Bạn chưa có thông báo');
  await act(async () => finish({ items: [first], total: 1 }));
  expect(
    screen.queryByRole('button', { name: `Chọn thông báo: ${first.title}` }),
  ).toBeNull();
});

it('maps known reference IDs to internal routes and rejects arbitrary payload URLs', () => {
  const malicious = {
    ...first,
    kind: 'SYSTEM',
    payload: {
      url: 'javascript:alert(1)',
      route: '//evil.example',
      href: 'https://evil.example',
    },
  };
  expect(notificationTarget(malicious, patient)).toBeUndefined();
  expect(
    notificationTarget(
      { ...first, payload: { appointmentId: '../../staff/cashier' } },
      patient,
    ),
  ).toBeUndefined();
  const pharmacy = notificationTarget(
    { ...first, kind: 'PHARMACY', payload: { prescriptionId: uuid(400) } },
    patient,
  );
  expect(pharmacy?.to).toBe(`/patient/medications?prescriptionId=${uuid(400)}`);
  const lab = notificationTarget(
    { ...first, kind: 'DIAGNOSTIC', payload: { orderId: uuid(500) } },
    patient,
  );
  expect(lab?.to).toBe('/patient/lab-results');
  expect(lab?.note).toContain('Chọn hồ sơ');
  expect(
    notificationTarget(second, {
      ...patient,
      actorType: 'DOCTOR',
      capabilities: ['CASHIER'],
    }),
  ).toBeUndefined();
});

it('only allows cashier deep links for actual STAFF CASHIER sessions', () => {
  const cashier = {
    ...patient,
    actorType: 'STAFF' as const,
    capabilities: ['CASHIER'],
  };
  expect(notificationTarget(second, cashier)?.to).toBe(
    `/staff/cashier?tab=charges&chargeId=${uuid(201)}`,
  );
  expect(
    notificationTarget(second, { ...cashier, capabilities: [] }),
  ).toBeUndefined();
});

it('resolves patient billing references through Billing without guessing an appointment', async () => {
  const api = {
    getCharge: vi.fn().mockResolvedValue({
      charge: {
        id: uuid(201),
        patientId: uuid(301),
        sourceId: uuid(101),
        sourceType: 'APPOINTMENT',
      },
    }),
  } as unknown as BillingApi;
  const target = notificationTarget(second, patient)!;
  expect(
    await resolveNotificationTarget(target, api, new AbortController().signal),
  ).toBe(`/patient/appointments/${uuid(101)}`);
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { id: uuid(202) },
  } as never);
  await expect(
    resolveNotificationTarget(target, api, new AbortController().signal),
  ).rejects.toThrow('Chưa xác minh');
});

it('uses the exact Notification API contract, transport and idempotency header without a lease', async () => {
  const transport = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({ data: { items: [first], total: 1 } }),
    );
  const api = createNotificationApi(transport);
  const signal = new AbortController().signal;
  expect(
    (await api.list({ page: 2, limit: 20, unreadOnly: true }, signal)).items,
  ).toEqual([first]);
  expect(transport).toHaveBeenCalledWith(
    '/api/v1/notifications?page=2&limit=20&unreadOnly=true',
    { signal },
  );
  transport.mockImplementation(async () =>
    Response.json({
      data: { notificationId: first.id, readAt: '2026-12-01T04:00:00Z' },
    }),
  );
  await api.markRead(first.id, 'same-intent', signal);
  expect(transport).toHaveBeenLastCalledWith(
    `/api/v1/notifications/${first.id}/read`,
    { method: 'PATCH', signal, headers: { 'Idempotency-Key': 'same-intent' } },
  );
});

it('rejects malformed lists and mismatched mark-read acknowledgments', async () => {
  const transport = vi.fn().mockResolvedValue(
    Response.json({
      data: { items: [{ ...first, readAt: 'not-a-date' }], total: 1 },
    }),
  );
  const api = createNotificationApi(transport);
  await expect(api.list()).rejects.toMatchObject({
    status: 502,
    code: 'INVALID_RESPONSE',
  });
  transport.mockResolvedValue(
    Response.json({
      data: { notificationId: second.id, readAt: first.createdAt },
    }),
  );
  await expect(api.markRead(first.id, 'key')).rejects.toMatchObject({
    status: 502,
  });
});

it('preserves 401/403/404 error status and correlation IDs from the API', async () => {
  for (const status of [401, 403, 404]) {
    const api = createNotificationApi(async () =>
      Response.json(
        {
          error: { code: 'DENIED', message: 'Không thực hiện được' },
          meta: { correlationId: 'trace-1' },
        },
        { status },
      ),
    );
    await expect(api.markRead(first.id, 'key')).rejects.toMatchObject({
      status,
      correlationId: 'trace-1',
    });
  }
});

it('does not request inbox data for an unauthenticated visitor', async () => {
  const api = fakeApi();
  render(
    <MemoryRouter>
      <NotificationProvider api={api}>
        <NotificationsPage billingApi={billingApi} homePath="/login" />
        <NotificationBell />
      </NotificationProvider>
    </MemoryRouter>,
  );
  await screen.findByText(
    'Đăng nhập để xem thông báo dành cho tài khoản của bạn.',
  );
  expect(api.list).not.toHaveBeenCalled();
  expect(
    screen.getByRole('link', { name: 'Thông báo' }).getAttribute('href'),
  ).toBe('/login');
});

it('renders legacy HTML-like titles as text and never follows a raw payload href', async () => {
  const api = fakeApi([
    {
      ...first,
      kind: 'SYSTEM',
      title: '<img src=x onerror=alert(1)>',
      payload: { href: 'https://evil.example' },
    },
  ]);
  show(api);
  const list = await screen.findByRole('list', { name: 'Danh sách thông báo' });
  expect(within(list).getByText('<img src=x onerror=alert(1)>')).toBeTruthy();
  expect(list.querySelector('img')).toBeNull();
  expect(list.querySelector('a[href^="http"]')).toBeNull();
});

it('routes LAB_ORDER and MED_HOLD billing notifications to /patient/billing and supports DOCTOR/RECEPTION/PHARMACY targets', async () => {
  const api = {
    getCharge: vi.fn().mockResolvedValue({
      charge: {
        id: uuid(201),
        patientId: uuid(301),
        sourceId: uuid(101),
        sourceType: 'MED_HOLD',
      },
    }),
  } as unknown as BillingApi;
  const target = notificationTarget(second, patient)!;
  expect(
    await resolveNotificationTarget(target, api, new AbortController().signal),
  ).toBe(`/patient/billing?patientId=${uuid(301)}&chargeId=${uuid(201)}`);

  expect(
    notificationTarget(
      { ...first, kind: 'CLINICAL', payload: {} },
      { userId: uuid(10), actorType: 'DOCTOR', capabilities: [] },
    )?.to,
  ).toBe('/doctor/clinical');
  expect(
    notificationTarget(
      { ...first, kind: 'APPOINTMENT', payload: {} },
      { userId: uuid(11), actorType: 'STAFF', capabilities: ['RECEPTION'] },
    )?.to,
  ).toBe('/staff/reception');
  expect(
    notificationTarget(
      { ...first, kind: 'PHARMACY', payload: {} },
      { userId: uuid(12), actorType: 'STAFF', capabilities: ['PHARMACY'] },
    )?.to,
  ).toBe('/staff/pharmacy');
});
