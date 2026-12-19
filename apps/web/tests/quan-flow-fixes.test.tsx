import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ReceptionQueue } from '../src/features/appointment/pages/ReceptionQueue';
import { MyAppointments } from '../src/features/appointment/pages/MyAppointments';
import { BookingPaymentPage } from '../src/features/billing/BookingPaymentPage';
import { useBookingPayment } from '../src/features/billing/useBookingPayment';
import type { AppointmentApi } from '../src/features/appointment/types';
import type { PatientApi, PatientProfile } from '../src/features/patient/types';
import type { BillingApi } from '../src/features/billing/types';

const alice = {
  id: 'patient-a',
  fullName: 'Người khám A',
  relation: 'SELF',
  birthDate: '2000-01-01',
  sex: 'FEMALE',
} as PatientProfile;
const bob = {
  ...alice,
  id: 'patient-b',
  fullName: 'Người khám B',
  relation: 'OTHER',
} as PatientProfile;
const pending = {
  appointmentId: 'apt-a',
  state: 'PENDING_PAYMENT',
  appointment: {
    patientId: alice.id,
    state: 'PENDING_PAYMENT',
    expiresAt: '2099-01-01T00:00:00Z',
  },
};
const appointment = (id: string, patientId = alice.id) => ({
  appointmentId: id,
  state: 'IN_SERVICE',
  chargeStatus: 'PAID',
  appointment: {
    patientId,
    state: 'IN_SERVICE',
    startAt: '2026-12-04T02:00:00Z',
    version: 1,
  },
});

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-03T17:05:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function reception(listAppointments: AppointmentApi['listAppointments']) {
  const api = {
    listAppointments,
    getAppointment: vi.fn(),
  } as unknown as AppointmentApi;
  const patientApi = {
    search: vi.fn().mockResolvedValue({ items: [alice, bob], total: 2 }),
    getById: vi.fn().mockResolvedValue(alice),
  } as unknown as PatientApi;
  render(
    <MemoryRouter initialEntries={['/staff/reception?tab=r01']}>
      <ReceptionQueue api={api} patientApi={patientApi} />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Người khám' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));
  return { api, patientApi };
}

async function selectProfile(index = 0) {
  const buttons = await screen.findAllByRole('button', {
    name: 'Xem lịch hẹn',
  });
  fireEvent.click(buttons[index]);
}

it('defaults to the Vietnamese business day, paginates all histories and preserves the page when opening a row', async () => {
  const list = vi.fn().mockImplementation((_id, _signal, query) =>
    Promise.resolve(
      query.from
        ? { items: [appointment('apt-today')], total: 1 }
        : query.page === '1'
          ? {
              items: Array.from({ length: 20 }, (_, i) =>
                appointment('apt-' + (i + 1)),
              ),
              total: 21,
            }
          : { items: [appointment('apt-21')], total: 21 },
    ),
  );
  reception(list);
  await selectProfile();
  await screen.findByText('apt-today');
  expect(list).toHaveBeenLastCalledWith(alice.id, expect.any(AbortSignal), {
    page: '1',
    limit: '20',
    from: '2026-12-04',
    to: '2026-12-05',
  });
  fireEvent.change(screen.getByLabelText(/Phạm vi lịch/), {
    target: { value: 'all' },
  });
  await screen.findByText('21 lịch hẹn');
  expect(list).toHaveBeenLastCalledWith(alice.id, expect.any(AbortSignal), {
    page: '1',
    limit: '20',
  });
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  await screen.findByText('apt-21');
  expect(screen.getByText('Trang 2 / 2')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Tiếp nhận →' }));
  await screen.findByText('Chỉ tiếp nhận lịch đã xác nhận và chưa check-in.');
  expect(screen.getByText('Trang 2 / 2')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Trang sau' })).toHaveProperty(
    'disabled',
    true,
  );
});

it('aborts the old patient lookup and ignores a late response after another patient is selected', async () => {
  let resolveAlice!: (value: unknown) => void;
  let aliceSignal!: AbortSignal;
  const list = vi.fn().mockImplementation((id, signal) => {
    if (id === alice.id) {
      aliceSignal = signal;
      return new Promise((resolve) => {
        resolveAlice = resolve;
      });
    }
    return Promise.resolve({
      items: [appointment('bob-only', bob.id)],
      total: 1,
    });
  });
  reception(list);
  await selectProfile();
  await waitFor(() => expect(list).toHaveBeenCalledTimes(1));
  await selectProfile(1);
  await screen.findByText('bob-only');
  expect(aliceSignal.aborted).toBe(true);
  await act(async () =>
    resolveAlice({ items: [appointment('stale-alice')], total: 1 }),
  );
  expect(screen.queryByText('stale-alice')).toBeNull();
  expect(screen.getByText('bob-only')).toBeTruthy();
});

it('keeps an empty today view switchable to all histories and retries failed loads', async () => {
  const list = vi
    .fn()
    .mockResolvedValueOnce({ items: [], total: 0 })
    .mockRejectedValueOnce(new Error('Không tải được lịch'))
    .mockResolvedValue({ items: [appointment('recovered')], total: 1 });
  reception(list);
  await selectProfile();
  await screen.findByText('Hôm nay chưa có lịch hẹn.');
  fireEvent.change(screen.getByLabelText(/Phạm vi lịch/), {
    target: { value: 'all' },
  });
  await screen.findByText('Không tải được lịch');
  expect(screen.queryByText('Hồ sơ chưa có lịch hẹn.')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Thử tải lại/ }));
  await screen.findByText('recovered');
  expect(list).toHaveBeenLastCalledWith(alice.id, expect.any(AbortSignal), {
    page: '1',
    limit: '20',
  });
});

it('clamps the page when the last history page disappears', async () => {
  const list = vi
    .fn()
    .mockImplementation((_id, _signal, query) =>
      Promise.resolve(
        query.page === '1'
          ? { items: [appointment('page-one')], total: 21 }
          : { items: [], total: 1 },
      ),
    );
  reception(list);
  await selectProfile();
  await screen.findByText('page-one');
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  await waitFor(() => expect(list).toHaveBeenCalledTimes(3));
  await screen.findByText('page-one');
  expect(screen.getByText('Trang 1 / 2')).toBeTruthy();
});

it('separates historical summaries from tickets and copies the complete selected id', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', { clipboard: { writeText } });
  const items = [
    'CANCELLED',
    'COMPLETED',
    'NO_SHOW',
    'EXPIRED',
    'PENDING_PAYMENT',
    'CONFIRMED',
  ].map((state, i) => ({ ...appointment(i === 5 ? id : 'old-' + i), state }));
  const api = {
    listAppointments: vi.fn().mockResolvedValue({ items, total: items.length }),
  } as unknown as AppointmentApi;
  const patientApi = {
    list: vi.fn().mockResolvedValue({ items: [alice], total: 1 }),
  } as unknown as PatientApi;
  render(
    <MemoryRouter>
      <MyAppointments api={api} patientApi={patientApi} />
    </MemoryRouter>,
  );
  const button = await screen.findByRole('button', { name: 'Xem vé khám' });
  expect(screen.getAllByRole('button', { name: 'Xem tóm tắt' })).toHaveLength(
    5,
  );
  expect(screen.queryByText('Vé khám điện tử')).toBeNull();
  fireEvent.click(button);
  expect(button.getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('Vé khám điện tử')).toBeTruthy();
  expect(screen.getByText('Mã lịch: #11111111')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Sao chép mã lịch' }));
  await screen.findByText('Đã sao chép');
  expect(writeText).toHaveBeenCalledWith(id);
  fireEvent.click(screen.getAllByRole('button', { name: 'Xem tóm tắt' })[1]);
  expect(screen.queryByText('Vé khám điện tử')).toBeNull();
  expect(screen.queryByText('Đã sao chép')).toBeNull();
});
it('renders and filters the actual IN_SERVICE state', async () => {
  const listAppointments = vi
    .fn()
    .mockResolvedValue({ items: [appointment('in-service')], total: 1 });
  const patientApi = {
    list: vi.fn().mockResolvedValue({ items: [alice], total: 1 }),
  } as unknown as PatientApi;
  render(
    <MemoryRouter
      initialEntries={['/patient/appointments?patientId=' + alice.id]}
    >
      <MyAppointments
        api={{ listAppointments } as unknown as AppointmentApi}
        patientApi={patientApi}
      />
    </MemoryRouter>,
  );
  await screen.findByText('Mã lịch: in-service');
  const card = screen.getByText('Mã lịch: in-service').closest('article')!;
  expect(within(card).getByText('Đang khám')).toBeTruthy();
  fireEvent.change(screen.getByLabelText(/Trạng thái/), {
    target: { value: 'IN_SERVICE' },
  });
  await waitFor(() =>
    expect(listAppointments).toHaveBeenLastCalledWith(
      alice.id,
      expect.any(AbortSignal),
      { page: '1', state: 'IN_SERVICE' },
    ),
  );
  await screen.findByText('Mã lịch: in-service');
  expect(screen.queryByText('IN_SERVICE')).toBeNull();
});

function assistedSetup() {
  const api = {
    createAppointment: vi.fn().mockResolvedValue(pending),
    getAppointment: vi.fn().mockResolvedValue(pending),
  } as unknown as AppointmentApi;
  const billing = {
    getPatientCharges: vi.fn(),
    getCharge: vi.fn(),
    createStripeCheckoutSession: vi.fn(),
    counterPayment: vi.fn(),
    confirmStripePayment: vi.fn(),
  };
  return {
    api,
    billingApi: billing as unknown as BillingApi,
    billing,
    patientId: alice.id,
    holdId: 'hold-a',
    mode: 'assisted' as const,
  };
}
const expectNoBilling = (
  billing: ReturnType<typeof assistedSetup>['billing'],
) =>
  Object.values(billing).forEach((method) =>
    expect(method).not.toHaveBeenCalled(),
  );

it('creates one assisted appointment, hands off without Billing and refreshes confirmation only from Appointment', async () => {
  const props = assistedSetup();
  const { result } = renderHook(() => useBookingPayment(props));
  expect(result.current.method).toBe('counter');
  await act(async () => {
    await Promise.all([result.current.pay(), result.current.pay()]);
  });
  expect(props.api.createAppointment).toHaveBeenCalledTimes(1);
  expect(result.current.phase).toBe('waiting_counter');
  expect(result.current.deadline).toBe('2099-01-01T00:00:00Z');
  vi.mocked(props.api.getAppointment).mockResolvedValue({
    ...pending,
    appointment: { ...pending.appointment, state: 'CONFIRMED' },
  });
  await act(async () => {
    await result.current.check();
  });
  expect(result.current.phase).toBe('confirmed');
  expectNoBilling(props.billing);
});

it('retries an ambiguous assisted creation with the same key and recovers by reading the saved appointment', async () => {
  const props = assistedSetup();
  vi.mocked(props.api.createAppointment).mockRejectedValueOnce(
    new Error('Network timeout'),
  );
  const first = renderHook(() => useBookingPayment(props));
  await act(async () => {
    await first.result.current.pay();
  });
  expect(first.result.current.creationPending).toBe(true);
  await act(async () => {
    await first.result.current.pay();
  });
  const calls = vi.mocked(props.api.createAppointment).mock.calls;
  expect(calls[0][1]).toBe(calls[1][1]);
  first.unmount();
  const recovered = renderHook(() => useBookingPayment(props));
  await waitFor(() =>
    expect(recovered.result.current.phase).toBe('waiting_counter'),
  );
  expect(props.api.createAppointment).toHaveBeenCalledTimes(2);
  expectNoBilling(props.billing);
});

it.each([
  ['EXPIRED', 'expired'],
  ['CANCELLED', 'cancelled'],
  ['SETTLEMENT_LOCKED', 'reconciling'],
])(
  'shows assisted owner state %s without claiming confirmation',
  async (state, phase) => {
    const props = assistedSetup();
    vi.mocked(props.api.getAppointment).mockResolvedValue({
      ...pending,
      appointment: { ...pending.appointment, state },
    });
    const { result } = renderHook(() => useBookingPayment(props));
    await act(async () => {
      await result.current.pay();
    });
    expect(result.current.phase).toBe(phase);
    expectNoBilling(props.billing);
  },
);

it('rejects a mismatched assisted patient and never accesses Billing', async () => {
  const props = assistedSetup();
  vi.mocked(props.api.getAppointment).mockResolvedValue({
    ...pending,
    appointment: { ...pending.appointment, patientId: bob.id },
  });
  const { result } = renderHook(() => useBookingPayment(props));
  await act(async () => {
    await result.current.pay();
  });
  expect(result.current.phase).toBe('error');
  expect((result.current.error as Error).message).toContain('không khớp');
  expectNoBilling(props.billing);
});

function paymentScreen(mode: 'patient' | 'assisted') {
  const props = assistedSetup();
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/patient/appointments/review',
          search: '?patientId=' + alice.id + '&holdId=hold-a',
          state: {
            patientId: alice.id,
            holdId: 'hold-a',
            expiresAt: '2099-01-01T00:00:00Z',
            amountVnd: 175000,
            patientName: alice.fullName,
            returnTo: '/staff/reception?tab=r02',
          },
        },
      ]}
    >
      <BookingPaymentPage {...props} mode={mode} />
    </MemoryRouter>,
  );
  return props;
}
it('shows a receptionist handoff with no payment choice or patient consent checkbox', async () => {
  const props = paymentScreen('assisted');
  expect(screen.queryByRole('radio')).toBeNull();
  expect(screen.queryByRole('checkbox')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Tạo lịch chờ thu' }));
  await screen.findByRole('button', { name: 'Sao chép mã lịch' });
  expect(screen.getByLabelText('Mã lịch chờ thu').textContent).toBe('apt-a');
  expect(
    screen.getByRole('link', { name: 'Về bàn tiếp nhận' }).getAttribute('href'),
  ).toBe('/staff/reception?tab=r02');
  expectNoBilling(props.billing);
});
it('does not infer assisted privileges or hide Stripe from a patient returnTo parameter', () => {
  paymentScreen('patient');
  expect(screen.getByRole('radio', { name: /Stripe/ })).toBeTruthy();
  expect(screen.getByRole('checkbox')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Tạo lịch chờ thu' })).toBeNull();
});
