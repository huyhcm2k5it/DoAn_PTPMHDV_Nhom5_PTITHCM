import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter, Routes, Route, Link } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AppointmentDetail } from '../src/features/appointment/pages/AppointmentDetail';
import { ReceptionQueue } from '../src/features/appointment/pages/ReceptionQueue';
import { ProfileForm } from '../src/features/patient/pages/ProfileForm';
import { ProfileList } from '../src/features/patient/pages/ProfileList';
import {
  appointmentLabels,
  chargeLabels,
  chargeSyncLabels,
} from '../src/features/appointment/display';
import type {
  AppointmentApi,
  AppointmentSummary,
} from '../src/features/appointment/types';
import type { PatientApi, PatientProfile } from '../src/features/patient/types';
const now = Date.parse('2026-12-03T06:00:00Z');
const person: PatientProfile = {
  id: 'person-a',
  fullName: 'Người A',
  birthDate: '2000-01-01',
  relation: 'SELF',
  sex: 'MALE',
  version: 2,
};
const appointment = (
  id: string,
  hours = 4,
  version = 3,
): AppointmentSummary => ({
  appointmentId: id,
  state: 'CONFIRMED',
  chargeStatus: 'PAID',
  appointment: {
    id,
    patientId: person.id,
    state: 'CONFIRMED',
    version,
    startAt: new Date(now + hours * 3600000).toISOString(),
    doctorId: 'doctor-a',
    serviceId: 'service-a',
  },
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
function detail(api: AppointmentApi, initial = '/patient/appointments/a') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Link to="/patient/appointments/a">Open A</Link>
      <Link to="/patient/appointments/b">Open B</Link>
      <Routes>
        <Route
          path="/patient/appointments/:appointmentId"
          element={<AppointmentDetail api={api} />}
        />
        <Route
          path="/patient/appointments/:appointmentId/cancel"
          element={<AppointmentDetail api={api} mode="cancel" />}
        />
        <Route
          path="/patient/appointments/:appointmentId/reschedule"
          element={<AppointmentDetail api={api} mode="reschedule" />}
        />
      </Routes>
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it('switching A to delayed B hides A and never submits its version for B', async () => {
  const b = deferred<AppointmentSummary>();
  const cancel = vi.fn().mockResolvedValue(appointment('b', 4, 9));
  const api = {
    getAppointment: vi.fn((id) =>
      id === 'a' ? Promise.resolve(appointment('a')) : b.promise,
    ),
    cancel,
    reschedule: vi.fn(),
  } as unknown as AppointmentApi;
  detail(api);
  await screen.findByRole('link', { name: 'Hủy lịch' });
  fireEvent.click(screen.getByText('Open B'));
  expect(screen.queryByRole('link', { name: 'Hủy lịch' })).toBeNull();
  expect(screen.queryByText('Mã lịch #A')).toBeNull();
  expect(cancel).not.toHaveBeenCalled();
  await act(async () => b.resolve(appointment('b', 4, 9)));
  fireEvent.click(await screen.findByRole('link', { name: 'Hủy lịch' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xác nhận hủy lịch' }),
  );
  await waitFor(() =>
    expect(cancel).toHaveBeenCalledWith(
      'b',
      { reasonCode: 'PATIENT_REQUEST', expectedVersion: 9 },
      expect.any(String),
    ),
  );
});
it('a late A response cannot replace B after navigation', async () => {
  const a = deferred<AppointmentSummary>();
  const api = {
    getAppointment: vi.fn((id) =>
      id === 'a' ? a.promise : Promise.resolve(appointment('b')),
    ),
  } as unknown as AppointmentApi;
  detail(api);
  fireEvent.click(screen.getByText('Open B'));
  await screen.findByText('Mã lịch #B');
  await act(async () => a.resolve(appointment('a')));
  expect(screen.queryByText('Mã lịch #A')).toBeNull();
  expect(screen.getByText('Mã lịch #B')).toBeTruthy();
});
it('an in-flight A cancellation cannot navigate away from B on completion', async () => {
  const mutation = deferred<AppointmentSummary>();
  const api = {
    getAppointment: vi.fn((id) => Promise.resolve(appointment(id))),
    cancel: vi.fn(() => mutation.promise),
  } as unknown as AppointmentApi;
  detail(api, '/patient/appointments/a/cancel');
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xác nhận hủy lịch' }),
  );
  fireEvent.click(screen.getByText('Open B'));
  await screen.findByText('Mã lịch #B');
  await act(async () => mutation.resolve(appointment('a')));
  expect(screen.getByText('Mã lịch #B')).toBeTruthy();
});
it.each([1.999, 2, 2.001])(
  'change window matches BE at %s hours',
  async (hours) => {
    detail({
      getAppointment: async () => appointment('a', hours),
      cancel: vi.fn(),
      reschedule: vi.fn(),
    } as unknown as AppointmentApi);
    await screen.findByText('Mã lịch #A');
    expect(!!screen.queryByRole('link', { name: 'Đổi lịch' })).toBe(hours >= 2);
    expect(!!screen.queryByRole('link', { name: 'Hủy lịch' })).toBe(hours >= 2);
  },
);
it('rechecks the clock at confirmation even before the timer renders', async () => {
  const cancel = vi.fn();
  detail(
    {
      getAppointment: async () => appointment('a', 2),
      cancel,
    } as unknown as AppointmentApi,
    '/patient/appointments/a/cancel',
  );
  const button = await screen.findByRole('button', {
    name: 'Xác nhận hủy lịch',
  });
  vi.setSystemTime(now + 1000);
  fireEvent.click(button);
  expect(cancel).not.toHaveBeenCalled();
  await screen.findAllByText(
    /Chỉ được đổi hoặc hủy lịch trước giờ khám ít nhất 2 giờ/,
  );
});
it('refreshes a conflicted check-in, requires a second click and uses a fresh version/key', async () => {
  const getAppointment = vi
    .fn()
    .mockResolvedValueOnce(appointment('11111111-1111-4111-8111-111111111111'))
    .mockResolvedValueOnce(
      appointment('11111111-1111-4111-8111-111111111111', 4, 4),
    );
  const checkIn = vi
    .fn()
    .mockRejectedValueOnce(
      Object.assign(new Error('Conflict'), {
        status: 409,
        code: 'VERSION_CONFLICT',
      }),
    )
    .mockResolvedValue({
      ticketId: 't',
      state: 'WAITING',
      version: 1,
      ticketType: 'FIRST',
      appointmentId: 'a',
    });
  render(
    <MemoryRouter>
      <ReceptionQueue
        api={{ getAppointment, checkIn } as unknown as AppointmentApi}
      />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '11111111-1111-4111-8111-111111111111' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xác nhận check-in' }),
  );
  await waitFor(() => expect(getAppointment).toHaveBeenCalledTimes(2));
  await waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: 'Xác nhận check-in',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  expect(checkIn).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận check-in' }));
  await waitFor(() => expect(checkIn).toHaveBeenCalledTimes(2));
  expect(checkIn.mock.calls.map((x) => x[1])).toEqual([3, 4]);
  expect(checkIn.mock.calls[0][2]).not.toEqual(checkIn.mock.calls[1][2]);
});
it('failed conflict refresh blocks another check-in until reload succeeds', async () => {
  const getAppointment = vi
    .fn()
    .mockResolvedValueOnce(appointment('11111111-1111-4111-8111-111111111111'))
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValue(
      appointment('11111111-1111-4111-8111-111111111111', 4, 5),
    );
  const checkIn = vi.fn().mockRejectedValue(
    Object.assign(new Error('Conflict'), {
      status: 409,
      code: 'VERSION_CONFLICT',
    }),
  );
  render(
    <MemoryRouter>
      <ReceptionQueue
        api={{ getAppointment, checkIn } as unknown as AppointmentApi}
      />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: '11111111-1111-4111-8111-111111111111' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xác nhận check-in' }),
  );
  await screen.findByRole('button', { name: 'Tải lại lịch' });
  expect(
    (
      screen.getByRole('button', {
        name: 'Xác nhận check-in',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Tải lại lịch' }));
  await waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: 'Xác nhận check-in',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
  expect(checkIn).toHaveBeenCalledTimes(1);
});
it('separate profile form sends explicit null when clearing sex', async () => {
  const update = vi.fn().mockResolvedValue({ ...person, sex: undefined });
  const view = render(
    <MemoryRouter>
      <ProfileForm api={{ update } as unknown as PatientApi} initial={person} />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText('Giới tính'), {
    target: { value: '' },
  });
  fireEvent.submit(view.container.querySelector('form')!);
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(
      person.id,
      expect.objectContaining({ sex: null, expectedVersion: 2 }),
    ),
  );
});
it('profile panel sends explicit null when clearing sex', async () => {
  const update = vi
    .fn()
    .mockResolvedValue(
      JSON.parse(JSON.stringify({ ...person, sex: undefined })),
    );
  render(
    <MemoryRouter>
      <ProfileList
        api={
          {
            list: async () => ({ items: [person], total: 1 }),
            getById: async () => person,
            update,
          } as unknown as PatientApi
        }
      />
    </MemoryRouter>,
  );
  await screen.findAllByText(person.fullName);
  fireEvent.click(screen.getByRole('button', { name: 'Sửa hồ sơ' }));
  fireEvent.change(screen.getByLabelText('Giới tính'), {
    target: { value: '' },
  });
  fireEvent.click(screen.getByRole('button', { name: /Lưu/ }));
  await waitFor(() =>
    expect(update).toHaveBeenCalledWith(
      person.id,
      expect.objectContaining({ sex: null, expectedVersion: 2 }),
    ),
  );
  await waitFor(() => expect(screen.queryByText('Nam')).toBeNull());
});
it('maps all newly covered backend states to user-facing labels', () => {
  expect(appointmentLabels.SETTLEMENT_LOCKED).toBe('Đang xác nhận thanh toán');
  expect(chargeLabels.OPEN).toBe('Chưa thanh toán');
  expect(chargeLabels.VOID).toBe('Khoản thu đã vô hiệu');
  expect(chargeLabels.REJECTED).toBe('Khoản thu bị từ chối');
  expect(chargeSyncLabels.REJECTED).toBe('Không tạo được khoản thu');
});
