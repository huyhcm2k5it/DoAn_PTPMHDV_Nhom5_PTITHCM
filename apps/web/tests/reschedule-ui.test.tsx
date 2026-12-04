import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { AppointmentDetail } from '../src/features/appointment/pages/AppointmentDetail';
import type { AppointmentApi } from '../src/features/appointment/types';

afterEach(cleanup);
const original = {
  appointmentId: 'apt',
  state: 'CONFIRMED',
  chargeStatus: 'PAID',
  appointment: {
    state: 'CONFIRMED',
    version: 7,
    patientId: 'patient',
    doctorId: 'doctor',
    serviceId: 'service',
    slotId: 'old',
    startAt: '2099-12-02T06:00:00Z',
  },
};
const slots = [
  { slotId: 'old', startAt: '2099-12-02T06:00:00Z', remainingCapacity: 3 },
  { slotId: 'full', startAt: '2099-12-02T06:15:00Z', remainingCapacity: 0 },
  { slotId: 'new', startAt: '2099-12-02T06:30:00Z', remainingCapacity: 2 },
];
const back = '/patient/appointments?patientId=patient&state=CONFIRMED&page=2';
function CurrentRoute() {
  const location = useLocation();
  return (
    <output data-testid="location">
      {location.pathname + location.search}
    </output>
  );
}
function setup(overrides: Partial<AppointmentApi> = {}) {
  const api = {
    getAppointment: vi.fn().mockResolvedValue(original),
    listAvailable: vi.fn().mockResolvedValue(slots),
    reschedule: vi.fn().mockResolvedValue(original),
    ...overrides,
  } as unknown as AppointmentApi;
  render(
    <MemoryRouter
      initialEntries={[
        '/patient/appointments/apt/reschedule?returnTo=' +
          encodeURIComponent(back),
      ]}
    >
      <Routes>
        <Route
          path="/patient/appointments/:appointmentId/reschedule"
          element={<AppointmentDetail api={api} mode="reschedule" />}
        />
        <Route
          path="/patient/appointments/:appointmentId"
          element={<p>Chi tiết sau đổi lịch</p>}
        />
      </Routes>
      <CurrentRoute />
    </MemoryRouter>,
  );
  return api;
}
it('uses the current day as the initial search and shows only alternative slots with available capacity', async () => {
  const api = setup();
  const date = await screen.findByLabelText('Ngày khám mới');
  await waitFor(() =>
    expect((date as HTMLInputElement).value).toBe('2099-12-02'),
  );
  expect(api.listAvailable).not.toHaveBeenCalled();
  expect(
    screen
      .getByRole('button', { name: /Xác nhận đổi lịch/ })
      .hasAttribute('disabled'),
  ).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Tìm khung giờ' }));
  const group = screen.getByRole('region', { name: 'Giờ khám còn trống' });
  fireEvent.click(await within(group).findByRole('button', { name: /13:30/ }));
  expect(
    within(group).queryByRole('button', { name: /13:00|13:15/ }),
  ).toBeNull();
  expect(api.listAvailable).toHaveBeenCalledWith(
    {
      doctorId: 'doctor',
      serviceId: 'service',
      date: '2099-12-02',
    },
    expect.any(AbortSignal),
  );
  expect(api.reschedule).not.toHaveBeenCalled();
  expect(
    screen
      .getByRole('button', { name: /Xác nhận đổi lịch/ })
      .hasAttribute('disabled'),
  ).toBe(false);
  fireEvent.change(date, { target: { value: '2099-12-03' } });
  expect(
    screen
      .getByRole('button', { name: /Xác nhận đổi lịch/ })
      .hasAttribute('disabled'),
  ).toBe(true);
  expect(within(group).queryByRole('button', { name: /13:30/ })).toBeNull();
});
it('submits the chosen slot only after confirmation with the expected version and restores original navigation context', async () => {
  const api = setup();
  const date = await screen.findByLabelText('Ngày khám mới');
  await waitFor(() =>
    expect((date as HTMLInputElement).value).toBe('2099-12-02'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Tìm khung giờ' }));
  fireEvent.click(await screen.findByRole('button', { name: /13:30/ }));
  expect(api.reschedule).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Xác nhận đổi lịch/ }));
  await screen.findByText('Chi tiết sau đổi lịch');
  expect(api.reschedule).toHaveBeenCalledWith(
    'apt',
    { newSlotId: 'new', expectedVersion: 7 },
    expect.any(String),
  );
  expect(
    new URL(
      'https://local' + screen.getByTestId('location').textContent,
    ).searchParams.get('returnTo'),
  ).toBe(back);
});
it('keeps the same mutation key when an ambiguous reschedule request is retried', async () => {
  const api = setup({
    reschedule: vi.fn().mockRejectedValue(new Error('Network timeout')),
  });
  const date = await screen.findByLabelText('Ngày khám mới');
  await waitFor(() =>
    expect((date as HTMLInputElement).value).toBe('2099-12-02'),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Tìm khung giờ' }));
  fireEvent.click(await screen.findByRole('button', { name: /13:30/ }));
  fireEvent.click(screen.getByRole('button', { name: /Xác nhận đổi lịch/ }));
  await screen.findByText('Network timeout');
  fireEvent.click(screen.getByRole('button', { name: /Xác nhận đổi lịch/ }));
  await waitFor(() => expect(api.reschedule).toHaveBeenCalledTimes(2));
  expect(vi.mocked(api.reschedule!).mock.calls[0][2]).toBe(
    vi.mocked(api.reschedule!).mock.calls[1][2],
  );
});
