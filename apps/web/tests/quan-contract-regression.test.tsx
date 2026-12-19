import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppointmentDetail } from '../src/features/appointment/pages/AppointmentDetail';
import { AdminSummary } from '../src/features/appointment/pages/AdminSummary';
import { BookingReview } from '../src/features/appointment/pages/BookingReview';
import { createAppointmentApi } from '../src/features/appointment/api';
import { createPatientApi } from '../src/features/patient/api';
import type { AppointmentApi } from '../src/features/appointment/types';
import type { CatalogApi } from '../src/features/catalog/types';
import type { BillingApi } from '../src/features/billing/types';

afterEach(cleanup);
const detail = {
  appointmentId: 'apt',
  state: 'COMPLETED',
  appointment: {
    id: 'apt',
    patientId: 'patient',
    state: 'COMPLETED',
    version: 4,
  },
  chargeSync: { state: 'CREATED', chargeId: 'charge' },
  chargeStatus: 'PAID',
};
it('renders the real AP-011 chargeSync object without crashing', async () => {
  const api = {
    getAppointment: vi.fn().mockResolvedValue(detail),
  } as unknown as AppointmentApi;
  render(
    <MemoryRouter initialEntries={['/patient/appointments/apt']}>
      <Routes>
        <Route
          path="/patient/appointments/:appointmentId"
          element={<AppointmentDetail api={api} />}
        />
      </Routes>
    </MemoryRouter>,
  );
  expect(await screen.findByText('Đã tạo khoản thu')).toBeTruthy();
  expect(
    screen.getByRole('heading', { name: 'Chi tiết lịch khám' }),
  ).toBeTruthy();
});
it.each([
  ['PENDING', 'Đang chờ đồng bộ'],
  ['DEGRADED', 'Đồng bộ cần kiểm tra'],
  ['UNKNOWN', 'Chưa xác nhận đồng bộ đầy đủ'],
])(
  'renders AP-019 sync status %s and sends an exclusive date range',
  async (syncStatus, label) => {
    const transport = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            booked: 7,
            cancelled: 1,
            checkedIn: 4,
            completed: 3,
            asOf: '2026-11-27T06:00:00Z',
            syncStatus,
          },
        }),
      ),
    );
    const api = createAppointmentApi(transport);
    await api.getAdminSummary!('2026-11-27');
    expect(transport.mock.calls[0][0]).not.toContain('date=');
    expect(transport.mock.calls[0][0]).toContain(
      'from=2026-11-27&to=2026-11-28',
    );
    const apiMock = {
      getAdminSummary: vi.fn().mockResolvedValue({
        booked: 7,
        cancelled: 1,
        checkedIn: 4,
        completed: 3,
        asOf: '2026-11-27T06:00:00Z',
        syncStatus,
      }),
    } as unknown as AppointmentApi;
    const billing = vi.fn().mockImplementation(() =>
      Promise.resolve(
        new Response(
          JSON.stringify({
            data: {
              receivedVnd: 125000,
              refundedVnd: 0,
              asOf: '2026-11-27T06:00:00Z',
            },
          }),
        ),
      ),
    );
    render(
      <MemoryRouter>
        <AdminSummary
          api={apiMock}
          catalog={
            { services: vi.fn().mockResolvedValue([]) } as unknown as CatalogApi
          }
          transport={billing}
        />
      </MemoryRouter>,
    );
    expect(await screen.findByText('7')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toContain(label);
    expect(screen.getByText('Lịch được đặt')).toBeTruthy();
    expect(screen.queryByText('Cannot read')).toBeNull();
  },
);
it('keeps patient mutation idempotency across network retry but changes it for a new intent', async () => {
  const transport = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('network lost'))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { patient: { id: 'patient' } } })),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ data: { patient: { id: 'patient' } } })),
    );
  const api = createPatientApi(transport);
  const input = {
    relation: 'OTHER' as const,
    fullName: 'Demo Patient',
    birthDate: '1990-01-01',
    sex: 'FEMALE',
  };
  await expect(api.create!(input)).rejects.toThrow('network lost');
  await api.create!(input);
  await api.create!({ ...input, fullName: 'Another Demo' });
  const key = (n: number) =>
    (transport.mock.calls[n][1].headers as Record<string, string>)[
      'Idempotency-Key'
    ];
  expect(key(0)).toBe(key(1));
  expect(key(2)).not.toBe(key(1));
  expect(JSON.parse(transport.mock.calls[1][1].body).sex).toBe('FEMALE');
});
it('pays only the exact appointment charge and waits for Appointment confirmation after 202', async () => {
  let finish!: (v: unknown) => void;
  const confirmed = new Promise((resolve) => {
    finish = resolve;
  });
  const api = {
    createAppointment: vi
      .fn()
      .mockResolvedValue({ appointmentId: 'apt', state: 'PENDING_PAYMENT' }),
    getAppointment: vi
      .fn()
      .mockResolvedValueOnce({
        appointmentId: 'apt',
        state: 'PENDING_PAYMENT',
        appointment: { patientId: 'patient', state: 'PENDING_PAYMENT' },
      })
      .mockReturnValue(confirmed),
  } as unknown as AppointmentApi;
  const billing = {
    getPatientCharges: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'wrong',
          patientId: 'patient',
          sourceType: 'LAB_ORDER',
          sourceId: 'other',
        },
        {
          id: 'right',
          patientId: 'patient',
          sourceType: 'APPOINTMENT',
          sourceId: 'apt',
        },
      ],
      total: 2,
    }),
    getCharge: vi.fn().mockResolvedValue({
      charge: {
        id: 'right',
        patientId: 'patient',
        sourceType: 'APPOINTMENT',
        sourceId: 'apt',
        sourceRevision: 1,
        amountVnd: 175000,
        state: 'OPEN',
        settlementState: 'NONE',
        createdAt: null,
      },
    }),
    createStripeCheckoutSession: vi.fn().mockResolvedValue({
      sessionId: 'cs_test_right',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_right',
      chargeId: 'right',
      amountVnd: 175000,
      currency: 'vnd',
    }),
  } as unknown as BillingApi;
  const onRedirect = vi.fn();
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/patient/appointments/review',
          search: '?patientId=patient&holdId=hold',
          state: {
            patientId: 'patient',
            holdId: 'hold',
            expiresAt: '2099-01-01T00:00:00Z',
            amountVnd: 175000,
          },
        },
      ]}
    >
      <BookingReview api={api} billingApi={billing} onRedirect={onRedirect} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(
    screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
  );
  await waitFor(() =>
    expect(billing.createStripeCheckoutSession).toHaveBeenCalledWith(
      { chargeId: 'right' },
      expect.any(String),
      expect.any(AbortSignal),
    ),
  );
  expect(onRedirect).toHaveBeenCalledWith(
    'https://checkout.stripe.com/c/pay/cs_test_right',
  );
  expect(
    screen.queryByRole('link', { name: 'Xem lịch khám của tôi →' }),
  ).toBeNull();
  await act(async () => finish({ appointmentId: 'apt', state: 'CONFIRMED' }));
});

it('reuses AP-019 within the selected week, fetches daily revenue, and refreshes explicitly', async () => {
  const getAdminSummary = vi.fn(async (day: string, _signal?: AbortSignal) => ({
    booked: Number(day.slice(8)),
    cancelled: 0,
    checkedIn: 1,
    completed: 1,
    asOf: '2026-12-03T00:00:00Z',
    syncStatus: 'UNKNOWN',
  }));
  const services = vi.fn().mockResolvedValue([]);
  const billing = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({
      data: { receivedVnd: 5000, refundedVnd: 0, asOf: '2026-12-03T00:00:00Z' },
    }),
  );
  render(
    <MemoryRouter initialEntries={['/staff/summary?date=2026-11-30']}>
      <AdminSummary
        api={{ getAdminSummary } as unknown as AppointmentApi}
        transport={billing}
        catalog={{ services } as unknown as CatalogApi}
      />
    </MemoryRouter>,
  );
  const select = (value: string) =>
    fireEvent.change(screen.getByLabelText('Ngày báo cáo'), {
      target: { value },
    });
  await screen.findByText('Lịch được đặt');
  expect(getAdminSummary).toHaveBeenCalledTimes(7);
  const firstSignal = getAdminSummary.mock.calls[0][1];
  select('2026-12-03');
  await waitFor(() =>
    expect(billing).toHaveBeenLastCalledWith(
      '/api/v1/admin/reports/summary?from=2026-12-03&to=2026-12-04',
      expect.anything(),
    ),
  );
  expect(getAdminSummary).toHaveBeenCalledTimes(7);
  expect(firstSignal?.aborted).toBe(false);
  expect(services).toHaveBeenCalledTimes(1);
  expect(
    screen.getByText('Lịch được đặt').parentElement?.textContent,
  ).toContain('3');
  select('2026-12-07');
  await waitFor(() => expect(getAdminSummary).toHaveBeenCalledTimes(14));
  expect(firstSignal?.aborted).toBe(true);
  fireEvent.click(
    await screen.findByRole('button', { name: 'Tải lại tổng quan' }),
  );
  await waitFor(() => expect(getAdminSummary).toHaveBeenCalledTimes(21));
});
