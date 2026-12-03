import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BillingReturnPage } from '../src/features/billing/BillingReturnPage';
import { createBillingApi } from '../src/features/billing/api';
import type { AppointmentApi } from '../src/features/appointment/types';
import type { BillingApi, Charge } from '../src/features/billing/types';

const sampleCharge: Charge = {
  id: 'charge-1',
  patientId: 'patient-1',
  sourceType: 'APPOINTMENT',
  sourceId: 'apt-1',
  sourceRevision: 1,
  amountVnd: 175000,
  state: 'OPEN',
  settlementState: 'REQUESTED',
  createdAt: null,
};

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  cleanup();
});

it('sends BI-004 lease header on stripe checkout-session and confirm requests', async () => {
  const lease = vi.fn().mockResolvedValue('lease-bi004');
  const transport = vi.fn(async (_url: string, _init?: RequestInit) =>
    Response.json({
      data: {
        sessionId: 'cs_test_1',
        checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
        chargeId: 'charge-1',
        amountVnd: 175000,
        currency: 'vnd',
      },
    }),
  );
  const api = createBillingApi(transport, lease);

  await api.createStripeCheckoutSession({ chargeId: 'charge-1' }, 'idem-1');
  expect(lease).toHaveBeenCalledWith('BI-004');
  expect(transport).toHaveBeenCalledWith(
    '/api/v1/payments/stripe/checkout-session',
    expect.objectContaining({ method: 'POST' }),
  );
  const checkoutHeaders = new Headers(transport.mock.calls[0][1]?.headers);
  expect(checkoutHeaders.get('X-Authorization-Lease')).toBe('lease-bi004');
  expect(checkoutHeaders.get('Idempotency-Key')).toBe('idem-1');

  await api.confirmStripePayment({ sessionId: 'cs_test_1' });
  expect(transport).toHaveBeenCalledWith(
    '/api/v1/payments/stripe/confirm',
    expect.objectContaining({ method: 'POST' }),
  );
  const confirmHeaders = new Headers(transport.mock.calls[1][1]?.headers);
  expect(confirmHeaders.get('X-Authorization-Lease')).toBe('lease-bi004');
});

it('confirms Stripe checkout session on /billing/return and waits for Appointment confirmation', async () => {
  const appointmentApi = {
    getAppointment: vi.fn().mockResolvedValueOnce({
      appointmentId: 'apt-1',
      state: 'CONFIRMED',
      appointment: { patientId: 'patient-1', state: 'CONFIRMED' },
    }),
  } as unknown as AppointmentApi;

  const billingApi = {
    confirmStripePayment: vi.fn().mockResolvedValue({
      requestId: 'req-1',
      paymentId: 'pay-1',
      state: 'PENDING',
      chargeId: 'charge-1',
      sourceType: 'APPOINTMENT',
      sourceId: 'apt-1',
    }),
    getCharge: vi.fn().mockResolvedValue({
      charge: { ...sampleCharge, state: 'PAID', settlementState: 'SUCCEEDED' },
    }),
  } as unknown as BillingApi;

  render(
    <MemoryRouter
      initialEntries={[
        '/billing/return?status=success&chargeId=charge-1&session_id=cs_test_1',
      ]}
    >
      <BillingReturnPage api={appointmentApi} billingApi={billingApi} />
    </MemoryRouter>,
  );

  await waitFor(() => {
    expect(billingApi.confirmStripePayment).toHaveBeenCalledWith(
      { sessionId: 'cs_test_1' },
      expect.any(AbortSignal),
    );
  });

  expect(
    await screen.findByRole('heading', {
      name: 'Thanh toán Stripe thành công',
    }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Xem lịch khám của tôi →' })
      .getAttribute('href'),
  ).toBe('/patient/appointments/apt-1');
});

it('renders cancel state when user cancels on Stripe Checkout', () => {
  sessionStorage.setItem(
    'hqh:stripe-return:charge-1',
    JSON.stringify({ appointmentId: 'apt-1', chargeId: 'charge-1' }),
  );
  const appointmentApi = {} as AppointmentApi;
  const billingApi = {
    confirmStripePayment: vi.fn(),
  } as unknown as BillingApi;

  render(
    <MemoryRouter
      initialEntries={['/billing/return?status=cancel&chargeId=charge-1']}
    >
      <BillingReturnPage api={appointmentApi} billingApi={billingApi} />
    </MemoryRouter>,
  );

  expect(billingApi.confirmStripePayment).not.toHaveBeenCalled();
  expect(
    screen.getByRole('heading', { name: 'Đã hủy thanh toán Stripe' }),
  ).toBeTruthy();
  expect(
    screen
      .getByRole('link', { name: 'Mở chi tiết lịch khám →' })
      .getAttribute('href'),
  ).toBe('/patient/appointments/apt-1');
});
