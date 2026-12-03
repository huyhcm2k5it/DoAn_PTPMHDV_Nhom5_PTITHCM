import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AdminSummary } from '../src/features/appointment/pages/AdminSummary';
import { createAppointmentApi } from '../src/features/appointment/api';
import type { AppointmentApi } from '../src/features/appointment/types';
import type { CatalogApi } from '../src/features/catalog/types';
import { createBillingApi } from '../src/features/billing/api';
import { BillingReportPage } from '../src/features/billing/BillingReportPage';
import type { BillingApi } from '../src/features/billing/types';
import { AuditPage } from '../src/features/identity/AuditPage';
import { StaffPermissionsPage } from '../src/features/identity/StaffPermissionsPage';
import type { IdentityAdminApi } from '../src/features/identity/adminApi';

afterEach(cleanup);
const summary = {
  booked: 7,
  checkedIn: 5,
  completed: 3,
  cancelled: 1,
  asOf: '2026-12-02T03:00:00Z',
  syncStatus: 'UNKNOWN',
};
const revenue = {
  receivedVnd: 125000,
  refundedVnd: 0,
  asOf: '2026-12-02T04:00:00Z',
};
const response = (data: unknown) => Response.json({ data });
function sources() {
  return {
    api: { getAdminSummary: vi.fn().mockResolvedValue(summary) },
    catalog: { services: vi.fn().mockResolvedValue([]) },
    transport: vi.fn(async (_url: string, _init?: RequestInit) =>
      response(revenue),
    ),
  };
}
function overview(data = sources(), entry = '/staff/summary?date=2026-12-02') {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route
          path="/staff/summary"
          element={
            <AdminSummary
              api={data.api as unknown as AppointmentApi}
              catalog={data.catalog as unknown as CatalogApi}
              transport={data.transport}
            />
          }
        />
        <Route
          path="/staff/reports"
          element={
            <BillingReportPage
              api={createBillingApi(data.transport)}
              appointmentApi={data.api as unknown as AppointmentApi}
            />
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

it.each([
  ['booked', -1],
  ['completed', 1.5],
  ['checkedIn', '2'],
  ['cancelled', null],
  ['asOf', 'invalid'],
  ['syncStatus', 'READY'],
])(
  'rejects malformed AP-019 field %s at the adapter boundary',
  async (field, value) => {
    const api = createAppointmentApi(
      vi.fn(async () => response({ ...summary, [String(field)]: value })),
    );
    await expect(api.getAdminSummary!('2026-12-02')).rejects.toMatchObject({
      status: 502,
      code: 'INVALID_RESPONSE',
    });
  },
);
it.each([
  ['receivedVnd', -1],
  ['refundedVnd', 0.5],
  ['receivedVnd', Number.MAX_SAFE_INTEGER + 1],
  ['asOf', null],
  ['asOf', 'invalid'],
])(
  'rejects malformed BI-010 field %s at the adapter boundary',
  async (field, value) => {
    const api = createBillingApi(
      vi.fn(async () => response({ ...revenue, [String(field)]: value })),
    );
    await expect(
      api.getReportSummary({ from: '2026-12-02', to: '2026-12-03' }),
    ).rejects.toMatchObject({ status: 502, code: 'INVALID_RESPONSE' });
  },
);

it('preserves the selected day and other sources when another day fails, then retries the week', async () => {
  const data = sources();
  let fail = true;
  data.api.getAdminSummary.mockImplementation(async (day: string) => {
    if (day === '2026-12-01' && fail) throw new Error('One day unavailable');
    return summary;
  });
  overview(data);
  await screen.findByText('125.000 ₫');
  expect(
    screen.getByText('Lịch được đặt').parentElement?.textContent,
  ).toContain('7');
  expect(screen.getAllByRole('meter')).toHaveLength(6);
  expect(screen.getByLabelText('Chưa tải được ngày 2026-12-01')).toBeTruthy();
  expect(screen.getByText(/không phải 0 lượt khám/)).toBeTruthy();
  expect(screen.getByText('Chưa có dịch vụ trong danh mục.')).toBeTruthy();
  fail = false;
  fireEvent.click(screen.getByRole('button', { name: 'Tải lại số liệu tuần' }));
  await screen.findByRole('meter', {
    name: 'Lượt khám hoàn tất ngày 2026-12-01',
  });
  expect(screen.getAllByRole('meter')).toHaveLength(7);
});

it('opens the report with the same date and restores it from a deep link', async () => {
  const data = sources();
  overview(data);
  fireEvent.click(
    await screen.findByRole('link', { name: 'Xem báo cáo trong ngày →' }),
  );
  await screen.findByRole('heading', { name: 'Báo cáo vận hành' });
  expect(screen.getByLabelText('Ngày báo cáo')).toHaveProperty(
    'value',
    '2026-12-02',
  );
  expect(data.transport).toHaveBeenLastCalledWith(
    '/api/v1/admin/reports/summary?from=2026-12-02&to=2026-12-03',
    expect.anything(),
  );
});

it.each(['', '2026-02-30', '9999-12-31'])(
  'does not request or display data for an invalid overview day: %s',
  (day) => {
    const data = sources();
    overview(data, '/staff/summary?date=' + day);
    expect(screen.getByRole('alert').textContent).toContain('Chọn ngày hợp lệ');
    expect(data.api.getAdminSummary).not.toHaveBeenCalled();
    expect(data.transport).not.toHaveBeenCalled();
    expect(data.catalog.services).not.toHaveBeenCalled();
  },
);

it('clears data when the date is emptied and ignores late responses for the previous date', async () => {
  const data = sources();
  let resolve!: (value: typeof summary) => void;
  const pending = new Promise<typeof summary>((done) => {
    resolve = done;
  });
  data.api.getAdminSummary.mockReturnValue(pending);
  overview(data);
  await screen.findByText('125.000 ₫');
  const signal = data.api.getAdminSummary.mock.calls[0][1] as AbortSignal;
  fireEvent.change(screen.getByLabelText('Ngày báo cáo'), {
    target: { value: '' },
  });
  expect(signal.aborted).toBe(true);
  await act(async () => {
    resolve({ ...summary, booked: 999 });
  });
  expect(screen.getByRole('alert').textContent).toContain('Chọn ngày hợp lệ');
  expect(screen.queryByText('125.000 ₫')).toBeNull();
  expect(screen.queryByText('999')).toBeNull();
});

it('shows an invalid Catalog result as an error without losing financial or appointment data', async () => {
  const data = sources();
  data.catalog.services.mockResolvedValue([
    { id: 'service', name: 'Bad price', code: 'S1', price: { amountVnd: -1 } },
  ]);
  overview(data);
  await screen.findByText('125.000 ₫');
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Danh mục dịch vụ',
  );
  expect(
    screen.getByText('Lịch được đặt').parentElement?.textContent,
  ).toContain('7');
  expect(screen.queryByText('Bad price')).toBeNull();
});

it('handles missing Appointment support explicitly and keeps successful financial data', async () => {
  const data = sources();
  delete (data.api as Partial<typeof data.api>).getAdminSummary;
  overview(data);
  await screen.findByText('125.000 ₫');
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Chưa có nguồn tổng hợp',
  );
  expect(
    screen.getByRole('button', { name: 'Tải lại tổng quan' }),
  ).toHaveProperty('disabled', false);
});

it('rejects invalid report dates before requesting either source', () => {
  const billing = { getReportSummary: vi.fn() };
  const appointments = { getAdminSummary: vi.fn() };
  render(
    <MemoryRouter initialEntries={['/staff/reports?date=2026-02-30']}>
      <BillingReportPage
        api={billing as unknown as BillingApi}
        appointmentApi={appointments as unknown as AppointmentApi}
      />
    </MemoryRouter>,
  );
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(billing.getReportSummary).not.toHaveBeenCalled();
  expect(appointments.getAdminSummary).not.toHaveBeenCalled();
});

it.each(['audit', 'staff'])(
  'returns a shrinking %s result set to an existing page',
  async (kind) => {
    const request = vi
      .fn()
      .mockResolvedValueOnce({ items: [], total: 21 })
      .mockResolvedValueOnce({ items: [], total: 1 })
      .mockResolvedValueOnce({ items: [], total: 1 });
    const api = {
      listAudit: request,
      listStaff: request,
    } as unknown as IdentityAdminApi;
    render(
      <MemoryRouter>
        {kind === 'audit' ? (
          <AuditPage api={api} />
        ) : (
          <StaffPermissionsPage api={api} userId="admin" />
        )}
      </MemoryRouter>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Trang sau' }));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
    expect(request.mock.calls[1][0]).toMatchObject({ page: 2 });
    expect(request.mock.calls[2][0]).toMatchObject({ page: 1 });
    expect(screen.getByText('1 bản ghi · Trang 1')).toBeTruthy();
  },
);
