import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { BookingPaymentPage } from '../src/features/billing/BookingPaymentPage';
import { useBookingPayment } from '../src/features/billing/useBookingPayment';
import { createBillingApi } from '../src/features/billing/api';
import type { AppointmentApi } from '../src/features/appointment/types';
import type {
  BillingApi,
  Charge,
  ChargeDetail,
} from '../src/features/billing/types';

const charge: Charge = {
  id: 'charge-1',
  patientId: 'patient-1',
  sourceType: 'APPOINTMENT',
  sourceId: 'apt-1',
  sourceRevision: 1,
  amountVnd: 175000,
  state: 'OPEN',
  settlementState: 'NONE',
  createdAt: null,
};
const pending = {
  appointmentId: 'apt-1',
  state: 'PENDING_PAYMENT',
  appointment: {
    patientId: 'patient-1',
    state: 'PENDING_PAYMENT',
    expiresAt: '2099-01-01T00:00:00Z',
  },
};
const confirmed = {
  ...pending,
  state: 'CONFIRMED',
  appointment: { ...pending.appointment, state: 'CONFIRMED' },
};

function setup() {
  const api = {
    createAppointment: vi.fn().mockResolvedValue(pending),
    getAppointment: vi.fn().mockResolvedValue(pending),
  } as unknown as AppointmentApi;
  const billingApi = {
    getPatientCharges: vi.fn().mockResolvedValue({ items: [charge], total: 1 }),
    getCharge: vi.fn().mockResolvedValue({ charge }),
    createStripeCheckoutSession: vi.fn().mockResolvedValue({
      sessionId: 'cs_test_1',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
      chargeId: 'charge-1',
      amountVnd: 175000,
      currency: 'vnd',
    }),
  } as unknown as BillingApi;
  const onRedirect = vi.fn();
  return {
    api,
    billingApi,
    patientId: 'patient-1',
    holdId: 'hold-1',
    onRedirect,
  };
}
beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
async function flush(action: () => void) {
  await act(async () => {
    action();
  });
}
async function tick(ms = 6000) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it('redirects to Stripe checkout once and blocks duplicate clicks', async () => {
  const props = setup();
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
    void result.current.pay();
  });
  expect(props.api.createAppointment).toHaveBeenCalledTimes(1);
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
  expect(props.onRedirect).toHaveBeenCalledWith(
    'https://checkout.stripe.com/c/pay/cs_test_1',
  );
  expect(result.current.phase).toBe('processing');
});

it('searches all pages and never pays an unrelated charge', async () => {
  const props = setup();
  vi.mocked(props.billingApi.getPatientCharges)
    .mockResolvedValueOnce({
      items: [{ ...charge, id: 'other', sourceId: 'other-appointment' }],
      total: 101,
    })
    .mockResolvedValue({ items: [charge], total: 101 });
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  expect(props.billingApi.getPatientCharges).toHaveBeenCalledWith(
    'patient-1',
    { page: 2, limit: 100 },
    expect.any(AbortSignal),
  );
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledWith(
    { chargeId: 'charge-1' },
    expect.any(String),
    expect.any(AbortSignal),
  );
});

it('waits for charge synchronization and never synthesizes a charge ID', async () => {
  const props = setup();
  vi.mocked(props.billingApi.getPatientCharges).mockResolvedValue({
    items: [],
    total: 0,
  });
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  expect(result.current.phase).toBe('preparing');
  expect(props.billingApi.createStripeCheckoutSession).not.toHaveBeenCalled();
  await tick(61000);
  expect(result.current.phase).toBe('reconciling');
  expect(result.current.working).toBe(false);
});

it('keeps IN_DOUBT locked and stops automatic polling after sixty seconds', async () => {
  const props = setup();
  vi.mocked(props.billingApi.getCharge).mockResolvedValue({
    charge: { ...charge, settlementState: 'IN_DOUBT' },
  });
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  expect(result.current.phase).toBe('reconciling');
  await tick(61000);
  const calls = vi.mocked(props.api.getAppointment).mock.calls.length;
  await tick(10000);
  expect(props.api.getAppointment).toHaveBeenCalledTimes(calls);
  expect(props.billingApi.createStripeCheckoutSession).not.toHaveBeenCalled();
});

it('retains the same payment intent after a lost response and reuses it on explicit retry', async () => {
  const props = setup();
  vi.mocked(props.billingApi.createStripeCheckoutSession).mockRejectedValueOnce(
    new TypeError('Network error'),
  );
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  const first = vi.mocked(props.billingApi.createStripeCheckoutSession).mock
    .calls[0];
  expect(result.current.phase).toBe('reconciling');
  await flush(() => {
    void result.current.check();
  });
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
  expect(result.current.phase).toBe('ready');
  await flush(() => {
    void result.current.pay();
  });
  const second = vi.mocked(props.billingApi.createStripeCheckoutSession).mock
    .calls[1];
  expect(second[0]).toEqual(first[0]);
  expect(second[1]).toBe(first[1]);
  expect(props.api.createAppointment).toHaveBeenCalledTimes(1);
});

it('recovers after reload through GET requests without recreating the appointment or payment', async () => {
  const props = setup();
  const first = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void first.result.current.pay();
  });
  first.unmount();
  vi.mocked(props.api.getAppointment).mockResolvedValue(confirmed);
  const next = renderHook(() => useBookingPayment(props));
  await flush(() => {});
  expect(next.result.current.phase).toBe('confirmed');
  expect(props.api.createAppointment).toHaveBeenCalledTimes(1);
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
});

it('recognizes asynchronous FAILED and allows switching to counter on the same appointment', async () => {
  const props = setup();
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  const detail: ChargeDetail = {
    charge,
    latestPayment: {
      id: 'pay-1',
      receiptId: null,
      transactionId: 'stripe:pi_old',
      amountVnd: charge.amountVnd,
      state: 'FAILED',
      method: 'STRIPE',
      paidAt: null,
    },
  };
  vi.mocked(props.billingApi.getCharge).mockResolvedValue(detail);
  await flush(() => {
    void result.current.check();
  });
  expect(result.current.phase).toBe('failed');
  await flush(() => {
    void result.current.useCounter();
  });
  expect(result.current.phase).toBe('waiting_counter');
  expect(props.api.createAppointment).toHaveBeenCalledTimes(1);
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
});

it('does not submit payment for an expired appointment or mismatched patient', async () => {
  const props = setup();
  vi.mocked(props.api.getAppointment).mockResolvedValue({
    ...pending,
    state: 'EXPIRED',
    appointment: { ...pending.appointment, state: 'EXPIRED' },
  });
  const first = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void first.result.current.pay();
  });
  expect(first.result.current.phase).toBe('expired');
  expect(props.billingApi.createStripeCheckoutSession).not.toHaveBeenCalled();
  first.unmount();
  sessionStorage.clear();
  vi.mocked(props.api.getAppointment).mockResolvedValue({
    ...pending,
    appointment: { ...pending.appointment, patientId: 'someone-else' },
  });
  const next = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void next.result.current.pay();
  });
  expect(next.result.current.phase).toBe('error');
  expect(props.billingApi.createStripeCheckoutSession).not.toHaveBeenCalled();
});

it('never pays again when Billing is PAID but Appointment still awaits synchronization', async () => {
  const props = setup();
  vi.mocked(props.billingApi.getCharge).mockResolvedValue({
    charge: { ...charge, state: 'PAID' },
  });
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  expect(result.current.phase).toBe('processing');
  expect(props.billingApi.createStripeCheckoutSession).not.toHaveBeenCalled();
});

it('aborts polling when leaving the payment screen', async () => {
  const props = setup();
  vi.mocked(props.billingApi.getPatientCharges).mockResolvedValue({
    items: [],
    total: 0,
  });
  const { result, unmount } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  const signal = vi.mocked(props.api.getAppointment).mock.calls[0][1]!;
  unmount();
  expect(signal.aborted).toBe(true);
  const calls = vi.mocked(props.api.getAppointment).mock.calls.length;
  await tick(10000);
  expect(props.api.getAppointment).toHaveBeenCalledTimes(calls);
});

it('offers exactly the two designed methods and blocks an expired hold before creating an appointment', () => {
  const props = setup();
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/patient/appointments/review',
          search: '?patientId=patient-1&holdId=hold-1',
          state: {
            patientId: 'patient-1',
            holdId: 'hold-1',
            amountVnd: 175000,
            expiresAt: '2000-01-01T00:00:00Z',
          },
        },
      ]}
    >
      <BookingPaymentPage {...props} />
    </MemoryRouter>,
  );
  expect(screen.getAllByRole('radio')).toHaveLength(2);
  expect(screen.getByRole('link', { name: 'Chọn lại khung giờ' })).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Thanh toán qua Stripe' }),
  ).toBeNull();
  expect(props.api.createAppointment).not.toHaveBeenCalled();
});

it('uses the server charge amount and keeps native keyboard-accessible payment inputs', async () => {
  const props = setup();
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/patient/appointments/review',
          search: '?patientId=patient-1&holdId=hold-1',
          state: {
            patientId: 'patient-1',
            holdId: 'hold-1',
            amountVnd: 150000,
            expiresAt: '2099-01-01T00:00:00Z',
            patientName: 'Người khám kiểm thử',
          },
        },
      ]}
    >
      <BookingPaymentPage {...props} />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('checkbox'));
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
    );
  });
  expect(screen.getAllByText('175.000 đ')).toHaveLength(2);
  expect(props.billingApi.createStripeCheckoutSession).not.toHaveBeenCalled();
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(
    false,
  );
  expect(
    screen
      .getByRole('button', { name: 'Thanh toán qua Stripe' })
      .matches(':disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
    );
  });
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
  expect(props.onRedirect).toHaveBeenCalledWith(
    'https://checkout.stripe.com/c/pay/cs_test_1',
  );
  expect(
    screen
      .getByRole('radio', { name: /Thanh toán tại quầy/ })
      .matches(':disabled'),
  ).toBe(true);
  expect(screen.queryByText('Phí khám đã thanh toán')).toBeNull();
});

function showPayment(
  props: ReturnType<typeof setup>,
  expiresAt = '2099-01-01T00:00:00Z',
) {
  return render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/patient/appointments/review',
          search: '?patientId=patient-1&holdId=hold-1',
          state: {
            patientId: 'patient-1',
            holdId: 'hold-1',
            expiresAt,
            amountVnd: 175000,
          },
        },
      ]}
    >
      <BookingPaymentPage {...props} />
    </MemoryRouter>,
  );
}

it('does not present a hold quote as a paid amount when Appointment is already confirmed', async () => {
  const props = setup();
  vi.mocked(props.api.getAppointment).mockResolvedValue(confirmed);
  showPayment(props);
  fireEvent.click(screen.getByRole('checkbox'));
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
    );
  });
  expect(screen.getByText('Phí khám đã thanh toán')).toBeTruthy();
  expect(screen.queryByText('175.000 đ')).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Xem lịch khám của tôi →' }),
  ).toBeTruthy();
  expect(props.billingApi.createStripeCheckoutSession).not.toHaveBeenCalled();
});

it('shows a cancelled appointment instead of its frozen payment deadline', async () => {
  const props = setup();
  vi.mocked(props.api.getAppointment).mockResolvedValue({
    ...pending,
    appointment: { ...pending.appointment, state: 'CANCELLED' },
  });
  showPayment(props);
  fireEvent.click(screen.getByRole('checkbox'));
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
    );
  });
  expect(screen.getByText('Đã hủy')).toBeTruthy();
  expect(screen.queryByText('Thời hạn thanh toán')).toBeNull();
  expect(
    screen
      .getByRole('link', { name: 'Xem chi tiết lịch' })
      .getAttribute('href'),
  ).toContain('apt-1');
});

it('recovers an unresolved creation with the same key after its hold expires', async () => {
  const props = setup();
  vi.mocked(props.api.createAppointment).mockRejectedValueOnce(
    new TypeError('Response lost'),
  );
  showPayment(props, new Date(Date.now() + 1000).toISOString());
  fireEvent.click(screen.getByRole('checkbox'));
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
    );
  });
  const first = vi.mocked(props.api.createAppointment).mock.calls[0];
  expect(
    screen.queryByRole('button', { name: 'Chọn lại thông tin khám' }),
  ).toBeNull();
  await tick(2000);
  expect(screen.queryByRole('link', { name: 'Chọn lại khung giờ' })).toBeNull();
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
    );
  });
  const calls = vi.mocked(props.api.createAppointment).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[1][0]).toEqual(first[0]);
  expect(calls[1][1]).toBe(first[1]);
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
});

it('allows recovery after API replacement interrupts pending appointment creation', async () => {
  const props = setup();
  let finish!: (value: typeof pending) => void;
  vi.mocked(props.api.createAppointment).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = renderHook((current) => useBookingPayment(current), {
    initialProps: props,
  });
  await flush(() => {
    void view.result.current.pay();
  });
  expect(view.result.current.phase).toBe('creating');
  const key = vi.mocked(props.api.createAppointment).mock.calls[0][1];
  const replacement = { ...props, api: setup().api };
  view.rerender(replacement);
  expect(view.result.current.phase).toBe('error');
  expect(view.result.current.working).toBe(false);
  await flush(() => {
    void view.result.current.pay();
  });
  expect(replacement.api.createAppointment).toHaveBeenCalledWith(
    { patientId: 'patient-1', holdId: 'hold-1' },
    key,
    expect.any(AbortSignal),
  );
  await act(async () =>
    finish({ ...pending, appointmentId: 'late-appointment' }),
  );
  expect(view.result.current.appointmentId).toBe('apt-1');
});

it('lets an unmatched old failure reach same-intent retry without switching an unresolved stripe attempt to counter', async () => {
  const props = setup();
  vi.mocked(props.billingApi.createStripeCheckoutSession).mockRejectedValueOnce(
    new TypeError('Response lost'),
  );
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  const first = vi.mocked(props.billingApi.createStripeCheckoutSession).mock
    .calls[0];
  vi.mocked(props.billingApi.getCharge).mockResolvedValue({
    charge,
    latestPayment: {
      id: 'old-payment',
      receiptId: null,
      transactionId: 'old-transaction',
      amountVnd: charge.amountVnd,
      state: 'FAILED',
      method: 'STRIPE',
      paidAt: null,
    },
  });
  await flush(() => {
    void result.current.check();
  });
  expect(result.current.phase).toBe('ready');
  await flush(() => {
    void result.current.useCounter();
  });
  expect(result.current.phase).toBe('ready');
  expect(result.current.method).toBe('stripe');
  expect(result.current.hasUnresolvedIntent).toBe(true);
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
  await flush(() => {
    void result.current.pay();
  });
  const calls = vi.mocked(props.billingApi.createStripeCheckoutSession).mock
    .calls;
  expect(calls).toHaveLength(2);
  expect(calls[1][0]).toEqual(first[0]);
  expect(calls[1][1]).toBe(first[1]);
  expect(result.current.phase).toBe('processing');
});

it('keeps processing an in-flight checkout attempt while the read still contains an older FAILED payment', async () => {
  const props = setup();
  let resolveCheckout!: (value: {
    sessionId: string;
    checkoutUrl: string;
    chargeId: string;
    amountVnd: number;
    currency: string;
  }) => void;
  vi.mocked(
    props.billingApi.createStripeCheckoutSession,
  ).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resolveCheckout = resolve;
      }),
  );
  vi.mocked(props.billingApi.getCharge).mockResolvedValue({
    charge,
    latestPayment: {
      id: 'old-payment',
      receiptId: null,
      transactionId: 'old-transaction',
      amountVnd: charge.amountVnd,
      state: 'FAILED',
      method: 'STRIPE',
      paidAt: null,
    },
  });
  const { result } = renderHook(() => useBookingPayment(props));
  await flush(() => {
    void result.current.pay();
  });
  expect(result.current.phase).toBe('processing');
  expect(props.billingApi.createStripeCheckoutSession).toHaveBeenCalledTimes(1);
  expect(result.current.hasUnresolvedIntent).toBe(true);
  await act(async () =>
    resolveCheckout({
      sessionId: 'cs_test_1',
      checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
      chargeId: 'charge-1',
      amountVnd: 175000,
      currency: 'vnd',
    }),
  );
});

it('reacquires a transiently unavailable lease before sending the billing POST', async () => {
  const props = setup();
  const lease = vi
    .fn()
    .mockRejectedValueOnce(new Error('Lease unavailable'))
    .mockResolvedValue('new-lease');
  const posts = vi.fn();
  const transport = vi.fn(async (url: string, init?: RequestInit) => {
    if (url.startsWith('/api/v1/patients/'))
      return Response.json({ data: { items: [charge], total: 1 } });
    if (url.startsWith('/api/v1/charges/'))
      return Response.json({ data: { charge } });
    posts(url, init);
    return Response.json({
      data: {
        sessionId: 'cs_test_1',
        checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1',
        chargeId: 'charge-1',
        amountVnd: 175000,
        currency: 'vnd',
      },
    });
  });
  const billingApi = createBillingApi(transport, lease);
  const { result } = renderHook(() =>
    useBookingPayment({ ...props, billingApi }),
  );
  await flush(() => {
    void result.current.pay();
  });
  expect(posts).not.toHaveBeenCalled();
  expect(result.current.phase).toBe('error');
  const saved = JSON.parse(
    sessionStorage.getItem('hqh:booking-payment:patient-1:hold-1')!,
  ).intent;
  await flush(() => {
    void result.current.pay();
  });
  expect(lease).toHaveBeenCalledTimes(2);
  expect(lease).toHaveBeenLastCalledWith('BI-004');
  expect(posts).toHaveBeenCalledTimes(1);
  const [url, init] = posts.mock.calls[0];
  expect(url).toBe('/api/v1/payments/stripe/checkout-session');
  expect(new Headers(init.headers).get('X-Authorization-Lease')).toBe(
    'new-lease',
  );
  expect(new Headers(init.headers).get('Idempotency-Key')).toBe(saved.key);
  expect(JSON.parse(init.body).chargeId).toBe('charge-1');
});

it('retries releasing the same hold before returning to the assisted reception screen', async () => {
  const props = setup();
  props.api.releaseHold = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Release response lost'))
    .mockResolvedValue({ holdId: 'hold-1', state: 'RELEASED' });
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/patient/appointments/review',
          search: '?patientId=patient-1&holdId=hold-1',
          state: {
            patientId: 'patient-1',
            holdId: 'hold-1',
            amountVnd: 175000,
            expiresAt: '2099-01-01T00:00:00Z',
            returnTo: '/staff/reception?tab=r02',
          },
        },
      ]}
    >
      <Routes>
        <Route
          path="/patient/appointments/review"
          element={<BookingPaymentPage {...props} />}
        />
        <Route path="/staff/reception" element={<h1>Tiếp nhận đặt hộ</h1>} />
      </Routes>
    </MemoryRouter>,
  );
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Chọn lại thông tin khám' }),
    );
  });
  expect(screen.getByText('Release response lost')).toBeTruthy();
  expect(
    screen.queryByRole('heading', { name: 'Tiếp nhận đặt hộ' }),
  ).toBeNull();
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Chọn lại thông tin khám' }),
    );
  });
  expect(
    screen.getByRole('heading', { name: 'Tiếp nhận đặt hộ' }),
  ).toBeTruthy();
  const calls = vi.mocked(props.api.releaseHold).mock.calls;
  expect(calls).toHaveLength(2);
  expect(calls[0][0]).toBe('hold-1');
  expect(calls[1][1]).toBe(calls[0][1]);
  expect(props.api.createAppointment).not.toHaveBeenCalled();
});

it('blocks payment while releasing a hold and cancels that release on leaving the screen', async () => {
  const props = setup();
  let finish!: (value: { holdId: string; state: string }) => void;
  props.api.releaseHold = vi.fn().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = showPayment(props);
  fireEvent.click(screen.getByRole('checkbox'));
  await flush(() => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Chọn lại thông tin khám' }),
    );
  });
  expect(
    screen
      .getByRole('button', { name: 'Thanh toán qua Stripe' })
      .matches(':disabled'),
  ).toBe(true);
  fireEvent.click(
    screen.getByRole('button', { name: 'Thanh toán qua Stripe' }),
  );
  expect(props.api.createAppointment).not.toHaveBeenCalled();
  const signal = vi.mocked(props.api.releaseHold).mock.calls[0][2]!;
  view.unmount();
  expect(signal.aborted).toBe(true);
  await act(async () => finish({ holdId: 'hold-1', state: 'RELEASED' }));
});
