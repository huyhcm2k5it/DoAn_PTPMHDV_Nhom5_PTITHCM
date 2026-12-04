import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { AppointmentRecords } from '../src/features/appointment/pages/AppointmentRecords';
import { AppointmentDetail } from '../src/features/appointment/pages/AppointmentDetail';
import { ReceptionQueue } from '../src/features/appointment/pages/ReceptionQueue';
import { ReceptionWaitingQueue } from '../src/features/appointment/pages/ReceptionWaitingQueue';
import { PatientMedicationStatus } from '../src/features/pharmacy/pages/PatientMedicationStatus';
import { createAppointmentApi } from '../src/features/appointment/api';
import { safePatientReturnTo } from '../src/shared/patientNavigation';
import type {
  AppointmentApi,
  QueueTicket,
} from '../src/features/appointment/types';
import type { PatientApi } from '../src/features/patient/types';
import type { CatalogApi } from '../src/features/catalog/types';
import type { ClinicalApi } from '../src/features/clinical/types';
import type { DiagnosticApi } from '../src/features/diagnostic/types';
import type { PharmacyApi } from '../src/features/pharmacy/types';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const patient = {
  id: 'other',
  fullName: 'Người thân demo',
  relation: 'OTHER' as const,
  sex: 'FEMALE',
  birthDate: '2000-01-02',
};
const self = {
  ...patient,
  id: 'self',
  fullName: 'Bản thân demo',
  relation: 'SELF' as const,
};
function patients() {
  return {
    list: vi.fn().mockResolvedValue({ items: [self, patient], total: 2 }),
    getById: vi
      .fn()
      .mockImplementation((id: string) =>
        Promise.resolve(id === 'self' ? self : patient),
      ),
  } as unknown as PatientApi;
}
function catalog() {
  return {
    doctors: vi.fn().mockResolvedValue({
      items: [
        {
          id: 'doctor-a',
          displayName: 'BS. A',
          departmentId: 'dept',
          status: 'ACTIVE',
        },
        {
          id: 'doctor-b',
          displayName: 'BS. B',
          departmentId: 'dept',
          status: 'ACTIVE',
        },
      ],
      total: 2,
    }),
    departments: vi
      .fn()
      .mockResolvedValue([{ id: 'dept', name: 'Chuyên khoa mắt' }]),
    services: vi
      .fn()
      .mockResolvedValue([
        { id: 'service', name: 'Khám mắt', departmentId: 'dept' },
      ]),
  } as unknown as CatalogApi;
}
const rx = {
  id: 'rx',
  patientId: 'other',
  state: 'FINAL',
  revision: 2,
  lines: [
    {
      medicineCode: 'MED1',
      nameSnapshot: 'Thuốc demo',
      quantity: 1,
      doseText: '1 viên',
    },
  ],
};
const record = {
  visit: { id: 'visit', appointmentId: 'apt', state: 'SIGNED' },
  prescriptions: [rx],
  publishedLabResults: [],
};
const clinical = () =>
  ({
    medicalRecords: vi.fn().mockImplementation((id: string) =>
      Promise.resolve({
        items: id === 'other' ? [record] : [],
        total: id === 'other' ? 1 : 0,
      }),
    ),
  }) as unknown as ClinicalApi;
const pharmacy = () =>
  ({
    detail: vi.fn().mockResolvedValue({
      prescriptionId: 'rx',
      revision: 2,
      latestHoldState: 'DISPENSED',
      dispensedAt: null,
      view: 'PATIENT_STATUS',
    }),
  }) as unknown as PharmacyApi;
const origin =
  '/patient/appointments/apt?tab=prescription&returnTo=' +
  encodeURIComponent(
    '/patient/appointments?patientId=other&state=COMPLETED&page=2',
  );
function Location() {
  const l = useLocation();
  return <output data-testid="location">{l.pathname + l.search}</output>;
}

it.each([
  'https://external.test/x',
  '//external.test/x',
  '/patient/../staff/admin/staff',
  '/patient/appointments\\external',
  '/patient/appointments-extra',
  'javascript:alert(1)',
])('rejects unsafe or unrelated return link %s', (value) => {
  expect(safePatientReturnTo(value)).toBeUndefined();
});
it('keeps the family profile and original appointment/filter across prescription → dispensing → prescription', async () => {
  const clinicalApi = clinical();
  render(
    <MemoryRouter initialEntries={[origin]}>
      <Routes>
        <Route
          path="/patient/appointments/:appointmentId"
          element={
            <AppointmentRecords
              appointmentId="apt"
              patientId="other"
              view="prescription"
              returnTo={
                '/patient/appointments/apt?returnTo=' +
                encodeURIComponent(
                  '/patient/appointments?patientId=other&state=COMPLETED&page=2',
                )
              }
              clinical={clinicalApi}
              diagnostic={{} as DiagnosticApi}
            />
          }
        />
        <Route
          path="/patient/medications"
          element={
            <PatientMedicationStatus
              api={pharmacy()}
              patientApi={patients()}
              clinicalApi={clinicalApi}
            />
          }
        />
      </Routes>
      <Location />
    </MemoryRouter>,
  );
  const link = await screen.findByRole('link', {
    name: 'Xem trạng thái cấp thuốc',
  });
  const query = new URL(link.getAttribute('href')!, 'https://local')
    .searchParams;
  expect(query.get('patientId')).toBe('other');
  fireEvent.click(link);
  await screen.findByText('Đã cấp phát');
  await screen.findByText('Thuốc demo');
  expect(
    (screen.getByLabelText('Chọn hồ sơ để xem đơn thuốc') as HTMLSelectElement)
      .value,
  ).toBe('other');
  fireEvent.click(screen.getByRole('link', { name: 'Xem toa đã ký' }));
  await screen.findByRole('link', {
    name: 'Xem trạng thái cấp thuốc',
  });
  expect(screen.getByTestId('location').textContent).toContain(
    '/patient/appointments/apt?tab=prescription',
  );
  expect(
    decodeURIComponent(screen.getByTestId('location').textContent!),
  ).toContain('patientId=other&state=COMPLETED&page=2');
});
it('drops the old origin and prescription when the user deliberately switches profile', async () => {
  render(
    <MemoryRouter
      initialEntries={[
        '/patient/medications?' +
          new URLSearchParams({
            patientId: 'other',
            prescriptionId: 'rx',
            returnTo: origin,
          }),
      ]}
    >
      <PatientMedicationStatus
        api={pharmacy()}
        patientApi={patients()}
        clinicalApi={clinical()}
      />
      <Location />
    </MemoryRouter>,
  );
  await screen.findByText('Thuốc demo');
  fireEvent.change(screen.getByLabelText('Chọn hồ sơ để xem đơn thuốc'), {
    target: { value: 'self' },
  });
  expect(screen.getByTestId('location').textContent).toBe(
    '/patient/medications?patientId=self',
  );
  expect(screen.queryByText('Thuốc demo')).toBeNull();
  expect(
    screen.getByRole('link', { name: 'Xem toa đã ký' }).getAttribute('href'),
  ).toBe('/patient/medical-records?patientId=self');
});
const ticket = (
  n = 1,
  state = 'WAITING',
  doctorId = 'doctor-a',
): QueueTicket => ({
  ticketId: `ticket-${n}`,
  appointmentId: `apt-${n}`,
  doctorId,
  ticketType: 'FIRST',
  state,
  version: 5,
});
function queueApi(overrides: Partial<AppointmentApi> = {}) {
  return {
    listQueue: vi
      .fn()
      .mockImplementation((input: { page?: number; doctorId?: string }) => {
        const page = input.page ?? 1;
        return Promise.resolve({
          items: Array.from({ length: page === 3 ? 1 : 20 }, (_, i) =>
            ticket((page - 1) * 20 + i + 1, 'WAITING', input.doctorId),
          ),
          total: 41,
        });
      }),
    getAppointment: vi.fn().mockResolvedValue({
      appointmentId: 'apt-1',
      state: 'CONFIRMED',
      appointment: {
        patientId: 'other',
        doctorId: 'doctor-a',
        serviceId: 'service',
        room: 'P-01',
      },
    }),
    callNext: vi.fn(),
    noShow: vi.fn(),
    ...overrides,
  } as unknown as AppointmentApi;
}
function queue(
  api: AppointmentApi,
  route = '/staff/reception?tab=r04',
  dispatch = false,
) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <ReceptionWaitingQueue
        api={api}
        catalog={catalog()}
        patientApi={patients()}
        dispatch={dispatch}
      />
      <Location />
    </MemoryRouter>,
  );
}
it('paginates the full server total, including the 41st reception ticket', async () => {
  const api = queueApi();
  queue(api);
  await screen.findByText('1–20 / 41');
  const nav = screen.getByRole('navigation', {
    name: 'Phân trang hàng chờ tiếp nhận',
  });
  fireEvent.click(within(nav).getByRole('button', { name: 'Sau' }));
  await screen.findByText('21–40 / 41');
  fireEvent.click(within(nav).getByRole('button', { name: 'Sau' }));
  await screen.findByText('41–41 / 41');
  expect(api.listQueue).toHaveBeenLastCalledWith(
    { doctorId: undefined, ticketType: 'FIRST', page: 3, limit: 20 },
    expect.any(AbortSignal),
  );
  expect(
    within(nav).getByRole('button', { name: 'Sau' }).hasAttribute('disabled'),
  ).toBe(true);
});
it('resets page on doctor/type filter changes and ignores a delayed result from the previous filter', async () => {
  let resolveOld!: (value: unknown) => void;
  const api = queueApi({
    listQueue: vi.fn().mockImplementation((input: { doctorId?: string }) =>
      input.doctorId === 'doctor-a'
        ? new Promise((resolve) => {
            resolveOld = resolve;
          })
        : Promise.resolve({
            items: [ticket(99, 'WAITING', 'doctor-b')],
            total: 1,
          }),
    ),
  });
  queue(api, '/staff/reception?tab=r04&doctorId=doctor-a&queuePage=2');
  await screen.findByRole('option', { name: /BS\. B/ });
  const oldSignal = vi.mocked(api.listQueue!).mock.calls[0][1]!;
  fireEvent.change(screen.getByLabelText('Bác sĩ phụ trách'), {
    target: { value: 'doctor-b' },
  });
  await screen.findByText('1–1 / 1');
  expect(oldSignal.aborted).toBe(true);
  await act(async () => resolveOld({ items: [ticket(1)], total: 41 }));
  expect(screen.queryByText('Phiếu #TICKET-1')).toBeNull();
  expect(api.listQueue).toHaveBeenLastCalledWith(
    { doctorId: 'doctor-b', ticketType: 'FIRST', page: 1, limit: 20 },
    expect.any(AbortSignal),
  );
  fireEvent.change(screen.getByLabelText('Loại lượt khám'), {
    target: { value: 'RETURN' },
  });
  await waitFor(() =>
    expect(api.listQueue).toHaveBeenLastCalledWith(
      { doctorId: 'doctor-b', ticketType: 'RETURN', page: 1, limit: 20 },
      expect.any(AbortSignal),
    ),
  );
});
it('requires a selected doctor before dispatch and preserves one call key across an ambiguous retry', async () => {
  const api = queueApi({
    callNext: vi.fn().mockRejectedValue(new Error('Network timeout')),
  });
  queue(api, '/staff/reception?tab=r05', true);
  await screen.findByText('1–20 / 41');
  expect(
    screen
      .getByRole('button', { name: 'Gọi số tiếp' })
      .hasAttribute('disabled'),
  ).toBe(true);
  await screen.findByRole('option', { name: /BS\. A/ });
  fireEvent.change(screen.getByLabelText('Bác sĩ phụ trách'), {
    target: { value: 'doctor-a' },
  });
  await waitFor(() =>
    expect(
      screen
        .getByRole('button', { name: 'Gọi số tiếp' })
        .hasAttribute('disabled'),
    ).toBe(false),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Gọi số tiếp' }));
  await screen.findByText('Network timeout');
  fireEvent.click(screen.getByRole('button', { name: 'Gọi số tiếp' }));
  await waitFor(() => expect(api.callNext).toHaveBeenCalledTimes(2));
  const calls = vi.mocked(api.callNext!).mock.calls;
  expect(calls[0][0]).toEqual({ doctorId: 'doctor-a', ticketType: 'FIRST' });
  expect(calls[0][1]).toBe(calls[1][1]);
});
it('requires explicit confirmation and the current ticket version before marking an already-called patient absent', async () => {
  const called = ticket(1, 'CALLED');
  const api = queueApi({
    listQueue: vi.fn().mockResolvedValue({ items: [called], total: 1 }),
    noShow: vi.fn().mockResolvedValue(called),
  });
  queue(api, '/staff/reception?tab=r05&doctorId=doctor-a', true);
  fireEvent.click(
    await screen.findByRole('button', { name: /Phiếu #TICKET-1/ }),
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Đánh dấu vắng' }));
  expect(api.noShow).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận vắng mặt' }));
  await waitFor(() =>
    expect(api.noShow).toHaveBeenCalledWith(
      'ticket-1',
      { reasonCode: 'PATIENT_ABSENT', expectedVersion: 5 },
      expect.any(String),
    ),
  );
});
it('automatically refreshes a visible reception queue and stops on unmount', async () => {
  vi.useFakeTimers();
  const api = queueApi();
  let mounted!: ReturnType<typeof render>;
  await act(async () => {
    mounted = queue(api);
  });
  expect(api.listQueue).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(15000);
  });
  expect(api.listQueue).toHaveBeenCalledTimes(2);
  mounted.unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(api.listQueue).toHaveBeenCalledTimes(2);
});
it('passes reception page/limit/doctor/type through the Gateway adapter', async () => {
  const transport = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ data: { items: [], total: 0 } })),
    );
  await createAppointmentApi(transport).listQueue!({
    page: 3,
    limit: 20,
    doctorId: 'doctor-a',
    ticketType: 'RETURN',
  });
  expect(
    Object.fromEntries(
      new URL(transport.mock.calls[0][0], 'https://local').searchParams,
    ),
  ).toEqual({
    page: '3',
    limit: '20',
    doctorId: 'doctor-a',
    ticketType: 'RETURN',
  });
});
it('shows patient, doctor, service, room and human payment labels on appointment detail', async () => {
  const api = {
    getAppointment: vi.fn().mockResolvedValue({
      appointmentId: 'apt',
      state: 'COMPLETED',
      appointment: {
        patientId: 'other',
        doctorId: 'doctor-a',
        serviceId: 'service',
        room: 'P-01',
        state: 'COMPLETED',
        startAt: '2026-12-01T06:00:00Z',
      },
      chargeSync: { state: 'CREATED' },
      chargeStatus: 'PAID',
    }),
  } as unknown as AppointmentApi;
  render(
    <MemoryRouter initialEntries={['/patient/appointments/apt']}>
      <Routes>
        <Route
          path="/patient/appointments/:appointmentId"
          element={
            <AppointmentDetail
              api={api}
              patientApi={patients()}
              catalog={catalog()}
            />
          }
        />
      </Routes>
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole('heading', { name: patient.fullName }),
  ).toBeTruthy();
  expect(await screen.findByText('BS. A')).toBeTruthy();
  expect(screen.getByText('Khám mắt')).toBeTruthy();
  expect(screen.getByText('P-01')).toBeTruthy();
  expect(screen.getByText('Đã tạo khoản thu')).toBeTruthy();
  expect(screen.getByText('Đã thanh toán')).toBeTruthy();
  expect(screen.queryByText('CREATED')).toBeNull();
  expect(screen.queryByText('PAID')).toBeNull();
});
it.each([
  { offset: 0, paid: 'PAID', state: 'CONFIRMED', enabled: true },
  { offset: 86400000, paid: 'PAID', state: 'CONFIRMED', enabled: false },
  { offset: 0, paid: 'PENDING', state: 'CONFIRMED', enabled: false },
  { offset: 0, paid: 'PAID', state: 'COMPLETED', enabled: false },
])(
  'only enables check-in for paid, confirmed appointments on the actual visit day: %o',
  async ({ offset, paid, state, enabled }) => {
    const id = '11111111-1111-4111-8111-111111111111';
    const api = queueApi({
      getAppointment: vi.fn().mockResolvedValue({
        appointmentId: id,
        state,
        chargeStatus: paid,
        appointment: {
          version: 4,
          patientId: 'other',
          startAt: new Date(Date.now() + offset).toISOString(),
        },
      }),
      checkIn: vi.fn().mockResolvedValue(ticket()),
    });
    render(
      <MemoryRouter>
        <ReceptionQueue api={api} patientApi={patients()} />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByRole('textbox'), { target: { value: id } });
    fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));
    const button = await screen.findByRole('button', {
      name: 'Xác nhận check-in',
    });
    expect(button.hasAttribute('disabled')).toBe(!enabled);
    fireEvent.click(button);
    if (enabled)
      await waitFor(() =>
        expect(api.checkIn).toHaveBeenCalledWith(
          id,
          4,
          expect.any(String),
          expect.any(AbortSignal),
        ),
      );
    else expect(api.checkIn).not.toHaveBeenCalled();
  },
);
