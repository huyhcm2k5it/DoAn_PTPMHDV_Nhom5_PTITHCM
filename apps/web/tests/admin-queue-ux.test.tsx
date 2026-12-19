import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { PrescriptionQueue } from '../src/features/pharmacy/pages/PrescriptionQueue';
import { PrescriptionDetail } from '../src/features/pharmacy/pages/PrescriptionDetail';
import type { PharmacyApi } from '../src/features/pharmacy/types';
import { AdminLayout } from '../src/features/admin/AdminLayout';
import { AdminStaff } from '../src/features/admin/AdminPages';
import {
  createAdminApi,
  type AdminApi,
  type Staff,
} from '../src/features/admin/api';
import type { CatalogApi } from '../src/features/catalog/types';
import { ScheduleAdmin } from '../src/features/appointment/pages/ScheduleAdmin';
import { createAppointmentApi } from '../src/features/appointment/api';
import type { AppointmentApi } from '../src/features/appointment/types';
afterEach(cleanup);
it('edits in Vietnam time and reports invalid ranges next to the fields', async () => {
  const item = {
    id: 's',
    version: 1,
    doctorId: 'd',
    serviceId: 'v',
    room: 'A',
    startAt: '2099-01-01T17:00:00Z',
    endAt: '2099-01-01T18:00:00Z',
    slotMinutes: 15,
    capacityPerSlot: 2,
  };
  const updateSchedule = vi.fn().mockResolvedValue({ ...item, version: 2 });
  const api = {
    listSchedules: vi.fn().mockResolvedValue({ items: [item], total: 1 }),
    updateSchedule,
  } as unknown as AppointmentApi;
  const catalog = {
    departments: async () => [],
    services: async () => [{ id: 'v', name: 'Khám' }],
    doctors: async () => ({
      items: [{ id: 'd', displayName: 'BS A' }],
      total: 1,
    }),
  } as unknown as CatalogApi;
  render(<ScheduleAdmin api={api} catalog={catalog} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Sửa' }));
  const start = screen.getByLabelText('Bắt đầu') as HTMLInputElement;
  expect(start.value).toBe('2099-01-02T00:00');
  expect(screen.getByText(/Giờ Việt Nam/)).toBeTruthy();
  fireEvent.change(start, { target: { value: '2099-01-02T01:30' } });
  fireEvent.submit(start.form!);
  expect(screen.getByRole('alert').textContent).toContain('Giờ kết thúc');
  expect(updateSchedule).not.toHaveBeenCalled();
  fireEvent.change(start, { target: { value: '2099-01-02T00:15' } });
  fireEvent.submit(start.form!);
  await waitFor(() =>
    expect(updateSchedule).toHaveBeenCalledWith(
      's',
      expect.objectContaining({ startAt: '2099-01-01T17:15:00.000Z' }),
      expect.any(String),
    ),
  );
});
it('filters all schedule pages on the server using Vietnamese day bounds', async () => {
  const listSchedules = vi.fn().mockResolvedValue({ items: [], total: 0 });
  render(
    <ScheduleAdmin
      api={{ listSchedules } as unknown as AppointmentApi}
      catalog={
        {
          departments: vi.fn().mockResolvedValue([]),
          services: vi.fn().mockResolvedValue([]),
          doctors: vi.fn().mockResolvedValue({ items: [], total: 0 }),
        } as unknown as CatalogApi
      }
    />,
  );
  await waitFor(() =>
    expect(listSchedules).toHaveBeenCalledWith(
      { page: 1, limit: 20 },
      expect.any(AbortSignal),
    ),
  );
  fireEvent.change(screen.getByLabelText('Lọc theo ngày'), {
    target: { value: '2026-12-31' },
  });
  await waitFor(() =>
    expect(listSchedules).toHaveBeenLastCalledWith(
      { page: 1, limit: 20, from: '2026-12-31', to: '2027-01-01' },
      expect.any(AbortSignal),
    ),
  );
});
it('requests the documented lease actions for schedule changes', async () => {
  const lease = vi.fn().mockResolvedValue('lease');
  const api = createAppointmentApi(
    vi.fn(async () => Response.json({ data: { schedule: { id: 's' } } })),
    lease,
  );
  await api.createSchedule!(
    {
      doctorId: 'd',
      serviceId: 's',
      room: 'A',
      startAt: '2026-11-22T01:00:00Z',
      endAt: '2026-11-22T02:00:00Z',
      capacityPerSlot: 2,
      slotMinutes: 10,
    },
    'one',
  );
  await api.updateSchedule!('s', { room: 'B', expectedVersion: 1 }, 'two');
  expect(lease.mock.calls).toEqual([['AP-005'], ['AP-006']]);
});
it('serializes numeric schedule pagination without dropping date filters', async () => {
  const transport = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ data: { items: [], total: 0 } })),
    );
  await createAppointmentApi(transport).listSchedules!({
    page: 3,
    limit: 20,
    from: '2026-12-01',
    to: '2026-12-02',
  });
  const url = new URL(transport.mock.calls[0][0], 'http://localhost');
  expect(Object.fromEntries(url.searchParams)).toEqual({
    page: '3',
    limit: '20',
    from: '2026-12-01',
    to: '2026-12-02',
  });
});
const rxId = '11111111-1111-4111-8111-111111111111';
const prescription = {
  id: rxId,
  prescriptionId: rxId,
  revision: 1,
  patientId: 'patient',
  itemsSnapshot: [{ medicineCode: 'M1', quantity: 1 }],
};
const dispensed = {
  prescriptionId: rxId,
  revision: 1,
  latestHoldState: 'DISPENSED',
  dispensedAt: '2026-12-01T03:00:00Z',
  view: 'PHARMACY',
  prescription,
  stock: [],
  holds: [],
};
function pharmacy(overrides = {}) {
  return {
    queue: vi.fn().mockResolvedValue({ items: [prescription], total: 41 }),
    detail: vi.fn().mockResolvedValue(dispensed),
    ...overrides,
  } as unknown as PharmacyApi;
}
function queue(api: PharmacyApi, route = '/staff/pharmacy') {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route
          path="/staff/pharmacy"
          element={<PrescriptionQueue api={api} />}
        />
        <Route
          path="/staff/pharmacy/prescriptions/:prescriptionId"
          element={<PrescriptionQueue api={api} />}
        />
      </Routes>
    </MemoryRouter>,
  );
}
it('loads only visible patients once per page and cancels outstanding reads on navigation', async () => {
  const items = Array.from({ length: 20 }, (_, i) => ({
    ...prescription,
    id: String(i),
    prescriptionId: String(i),
    patientId: i < 2 ? 'same' : String(i),
  }));
  const api = pharmacy({
    queue: vi
      .fn()
      .mockResolvedValueOnce({ items, total: 21 })
      .mockResolvedValueOnce({ items: [prescription], total: 21 }),
  });
  let reveal!: (nodes: Element[]) => void;
  const disconnect = vi.fn();
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(callback: (entries: unknown[]) => void) {
        reveal = (nodes) =>
          callback(nodes.map((target) => ({ target, isIntersecting: true })));
      }
      observe() {}
      disconnect = disconnect;
    },
  );
  try {
    const getById = vi.fn().mockImplementation((id) =>
      id === 'same'
        ? Promise.resolve({
            id,
            fullName: 'Tên trùng hồ sơ',
            birthDate: '2000-01-01',
          })
        : new Promise(() => {}),
    );
    render(
      <MemoryRouter>
        <PrescriptionQueue api={api} patientApi={{ list: vi.fn(), getById }} />
      </MemoryRouter>,
    );
    await screen.findByText('1–20 / 21');
    expect(getById).not.toHaveBeenCalled();
    const cards = Array.from(document.querySelectorAll('.prescription-option'));
    expect(cards).toHaveLength(20);
    reveal(cards.slice(0, 3));
    await waitFor(() =>
      expect(screen.getAllByText('Tên trùng hồ sơ')).toHaveLength(2),
    );
    expect(getById).toHaveBeenCalledTimes(2);
    reveal(cards);
    expect(getById).toHaveBeenCalledTimes(4);
    fireEvent.click(screen.getByRole('button', { name: 'Trang toa sau' }));
    await screen.findByText('21–21 / 21');
    expect(getById.mock.calls[1][1].aborted).toBe(true);
    expect(disconnect).toHaveBeenCalled();
    expect(screen.queryByText('Tên trùng hồ sơ')).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
it('loads one server page at a time, keeps the selected prescription across queue pagination, and restores page from URL', async () => {
  const api = pharmacy({
    detail: vi.fn().mockResolvedValue({
      ...dispensed,
      latestHoldState: 'NOT_HELD',
      dispensedAt: null,
    }),
  });
  queue(api, '/staff/pharmacy/prescriptions/' + rxId + '?queuePage=2');
  await screen.findByText('21–40 / 41');
  await waitFor(() => expect(api.detail).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('button', { name: 'Trang toa sau' }));
  await screen.findByText('41–41 / 41');
  expect(api.queue).toHaveBeenCalledWith(3, expect.any(AbortSignal));
  expect(api.detail).toHaveBeenCalledTimes(1);
  expect(
    screen
      .getByRole('button', { name: 'Trang toa sau' })
      .hasAttribute('disabled'),
  ).toBe(true);
});
it('does not auto-select a patient and can look up a dispensed prescription when the waiting queue is empty', async () => {
  const api = pharmacy({
    queue: vi.fn().mockResolvedValue({ items: [], total: 0 }),
  });
  queue(api);
  await screen.findByText('Không có toa chờ cấp');
  expect(api.detail).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Tra cứu mã toa'), {
    target: { value: 'BAD' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Mở toa' }));
  expect(screen.getByRole('alert').textContent).toContain('36 ký tự');
  expect(api.detail).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Tra cứu mã toa'), {
    target: { value: rxId },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Mở toa' }));
  await screen.findByRole('heading', { name: 'Toa đã cấp phát · Chỉ đọc' });
  expect(screen.queryByRole('button', { name: 'Giữ toàn toa' })).toBeNull();
});
it('keeps the selected detail available even when the waiting queue fails', async () => {
  const api = pharmacy({
    queue: vi.fn().mockRejectedValue(new Error('Queue offline')),
  });
  queue(api, '/staff/pharmacy/prescriptions/' + rxId);
  await screen.findByText('Queue offline');
  expect(
    await screen.findByRole('heading', { name: 'Toa đã cấp phát · Chỉ đọc' }),
  ).toBeTruthy();
});
it('blocks a hold when medicine has no confirmed stock row', async () => {
  const api = pharmacy({
    detail: vi.fn().mockResolvedValue({
      ...dispensed,
      latestHoldState: 'NOT_HELD',
      dispensedAt: null,
    }),
  });
  render(
    <MemoryRouter>
      <PrescriptionDetail api={api} prescriptionId={rxId} />
    </MemoryRouter>,
  );
  const hold = await screen.findByRole('button', { name: 'Giữ toàn toa' });
  expect(hold.hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('alert').textContent).toContain('chưa xác nhận');
});
it('does not render protected admin children for an account without ADMIN', () => {
  render(
    <MemoryRouter initialEntries={['/staff/admin/staff']}>
      <Routes>
        <Route
          element={
            <AdminLayout
              session={{
                userId: 'u',
                actorType: 'STAFF',
                capabilities: ['PHARMACY'],
              }}
            />
          }
        >
          <Route
            path="/staff/admin/staff"
            element={<p>Protected staff data</p>}
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByRole('alert').textContent).toContain('Không đủ quyền');
  expect(screen.queryByText('Protected staff data')).toBeNull();
});
it('converts inclusive Vietnamese report/audit dates to exclusive API bounds and sends version, lease and idempotency on role changes', async () => {
  const transport = vi
    .fn()
    .mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify({ data: {} }))),
    );
  const lease = vi.fn().mockResolvedValue('lease');
  const api = createAdminApi(transport, lease);
  await api.revenue('2026-11-01', '2026-11-30');
  expect(transport.mock.calls[0][0]).toContain('from=2026-11-01&to=2026-12-01');
  await api.audit(2, {
    from: '2026-12-01',
    to: '2026-12-01',
    action: 'STAFF_ROLES_CHANGED',
    actorUserId: '',
  });
  expect(transport.mock.calls[1][0]).toContain('to=2026-12-02');
  expect(transport.mock.calls[1][0]).toContain('page=2');
  await api.roles(
    { id: 'staff', version: 7 } as Staff,
    [{ capability: 'RECEPTION', scopeKey: 'GLOBAL', enabled: false }],
    'stable',
  );
  expect(lease).toHaveBeenCalledWith('IA-012');
  expect(transport.mock.calls[2][1].headers).toMatchObject({
    'X-Authorization-Lease': 'lease',
    'Idempotency-Key': 'stable',
  });
  expect(JSON.parse(transport.mock.calls[2][1].body).expectedVersion).toBe(7);
});
const staff: Staff = {
  id: 's1',
  phone: '0900000000',
  actorType: 'STAFF',
  status: 'ACTIVE',
  version: 3,
  capabilities: [
    { capability: 'RECEPTION', scopeKey: 'GLOBAL', enabled: true },
  ],
};
async function openEditor(roles: ReturnType<typeof vi.fn>) {
  const api = {
    staff: vi.fn().mockResolvedValue({ items: [staff], total: 1 }),
    roles,
  } as unknown as AdminApi;
  render(
    <AdminStaff
      api={api}
      catalog={
        { departments: vi.fn().mockResolvedValue([]) } as unknown as CatalogApi
      }
    />,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Phân quyền ' + staff.phone }),
  );
  fireEvent.click(screen.getByRole('checkbox', { name: /Lễ tân/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Xem lại 1 thay đổi' }));
  expect(roles).not.toHaveBeenCalled();
  expect(
    within(
      screen.getByRole('region', { name: 'Xem lại thay đổi quyền' }),
    ).getByText(/Thu hồi Lễ tân/),
  ).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận lưu quyền' }));
  await waitFor(() => expect(roles).toHaveBeenCalledTimes(1));
}
it('requires confirmation and preserves the mutation key on an ambiguous role update retry', async () => {
  const roles = vi.fn().mockRejectedValue(new Error('Network timeout'));
  await openEditor(roles);
  await screen.findByText('Network timeout');
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận lưu quyền' }));
  await waitFor(() => expect(roles).toHaveBeenCalledTimes(2));
  expect(roles.mock.calls[0][2]).toBe(roles.mock.calls[1][2]);
});
it('blocks repeated role updates after a version conflict until staff data is reloaded', async () => {
  const roles = vi
    .fn()
    .mockRejectedValue(
      Object.assign(new Error('Version conflict'), { status: 409 }),
    );
  await openEditor(roles);
  await screen.findByText('Version conflict');
  expect(
    screen
      .getByRole('button', { name: 'Xác nhận lưu quyền' })
      .hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận lưu quyền' }));
  expect(roles).toHaveBeenCalledTimes(1);
});
