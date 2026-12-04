import { AvailableSlots } from '../src/features/appointment/pages/AvailableSlots';
import type { CatalogApi } from '../src/features/catalog/types';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ProfileForm } from '../src/features/patient/pages/ProfileForm';
import { ReceptionQueue } from '../src/features/appointment/pages/ReceptionQueue';
import type { PatientApi, PatientProfile } from '../src/features/patient/types';
import type { AppointmentApi } from '../src/features/appointment/types';
const person = {
  id: 'patient-a',
  fullName: 'Người khám',
  birthDate: '2000-01-01',
  relation: 'SELF',
  version: 2,
} as PatientProfile;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-03T17:05:00Z'));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it('the separate edit route sends mutable fields only and limits birth date to Vietnam today', async () => {
  const update = vi.fn().mockResolvedValue(person);
  const view = render(
    <MemoryRouter>
      <ProfileForm api={{ update } as unknown as PatientApi} initial={person} />
    </MemoryRouter>,
  );
  expect(screen.getByLabelText(/Ngày sinh/).getAttribute('max')).toBe(
    '2026-12-04',
  );
  fireEvent.change(screen.getByLabelText(/Họ và tên/), {
    target: { value: 'Tên mới' },
  });
  fireEvent.submit(view.container.querySelector('form')!);
  await waitFor(() => expect(update).toHaveBeenCalled());
  expect(update.mock.calls[0][1]).toMatchObject({
    fullName: 'Tên mới',
    expectedVersion: 2,
  });
  expect(update.mock.calls[0][1]).not.toHaveProperty('relation');
});
it('a forced future birth date never sends a create request', async () => {
  const create = vi.fn();
  const view = render(
    <MemoryRouter>
      <ProfileForm api={{ create } as unknown as PatientApi} />
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText(/Họ và tên/), {
    target: { value: 'Tên mới' },
  });
  fireEvent.change(screen.getByLabelText(/Ngày sinh/), {
    target: { value: '2099-01-01' },
  });
  fireEvent.submit(view.container.querySelector('form')!);
  await screen.findByText('Ngày sinh phải hợp lệ và không sau ngày hiện tại.');
  expect(create).not.toHaveBeenCalled();
});
it('search reaches profile 21, preserves its page after selection and aborts a stale query', async () => {
  let resolveOld!: (r: unknown) => void;
  let oldSignal!: AbortSignal;
  const search = vi.fn().mockImplementation((q, signal, options) => {
    if (q === 'cũ') {
      oldSignal = signal;
      return new Promise((r) => {
        resolveOld = r;
      });
    }
    return Promise.resolve({
      items:
        options?.page === 2
          ? [{ ...person, id: 'patient-21', fullName: 'Người thứ 21' }]
          : Array.from({ length: 20 }, (_, i) => ({
              ...person,
              id: 'p' + i,
              fullName: 'Người ' + i,
            })),
      total: 21,
    });
  });
  const listAppointments = vi.fn().mockResolvedValue({ items: [], total: 0 });
  render(
    <MemoryRouter initialEntries={['/staff/reception?tab=r01']}>
      <ReceptionQueue
        api={{ listAppointments } as unknown as AppointmentApi}
        patientApi={{ search } as unknown as PatientApi}
      />
    </MemoryRouter>,
  );
  const submit = (q: string) => {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: q } });
    fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));
  };
  submit('mới');
  await screen.findByText('Người 0');
  fireEvent.click(screen.getByRole('button', { name: 'Hồ sơ tiếp' }));
  await screen.findByText('Người thứ 21');
  expect(search).toHaveBeenLastCalledWith('mới', expect.any(AbortSignal), {
    page: 2,
    limit: 20,
  });
  fireEvent.click(screen.getByRole('button', { name: 'Xem lịch hẹn' }));
  await screen.findByText('Hôm nay chưa có lịch hẹn.');
  expect(screen.getByText('21 hồ sơ · Trang 2 / 2')).toBeTruthy();
  submit('cũ');
  await waitFor(() => expect(oldSignal).toBeTruthy());
  submit('mới');
  await screen.findByText('Người 0');
  expect(oldSignal.aborted).toBe(true);
  await act(async () =>
    resolveOld({ items: [{ ...person, fullName: 'Dữ liệu cũ' }], total: 1 }),
  );
  expect(screen.queryByText('Dữ liệu cũ')).toBeNull();
});

it('a slot selected earlier cannot be held once its start time arrives', async () => {
  const createHold = vi.fn();
  const api = {
    createHold,
    listAvailable: vi.fn().mockResolvedValue([
      {
        slotId: 'slot',
        startAt: '2026-12-03T17:06:00Z',
        endAt: '2026-12-03T17:16:00Z',
        remainingCapacity: 1,
      },
    ]),
  } as unknown as AppointmentApi;
  const catalog = {
    departments: vi
      .fn()
      .mockResolvedValue([{ id: 'dep', name: 'Nội', status: 'ACTIVE' }]),
    services: vi
      .fn()
      .mockResolvedValue([
        { id: 'svc', name: 'Khám', departmentId: 'dep', status: 'ACTIVE' },
      ]),
    doctors: vi.fn().mockResolvedValue({
      items: [{ id: 'doc', displayName: 'Bác sĩ', status: 'ACTIVE' }],
      total: 1,
    }),
  } as unknown as CatalogApi;
  render(
    <MemoryRouter
      initialEntries={[
        '/patient/appointments/new?step=3&serviceId=svc&doctorId=doc&date=2026-12-04&slotId=slot',
      ]}
    >
      <AvailableSlots api={api} catalog={catalog} assistedPatient={person} />
    </MemoryRouter>,
  );
  const button = await screen.findByRole('button', {
    name: 'Giữ chỗ và tiếp tục →',
  });
  await waitFor(() => expect(button).toHaveProperty('disabled', false));
  vi.setSystemTime(new Date('2026-12-03T17:06:00Z'));
  fireEvent.click(button);
  await screen.findByText('Khung giờ đã bắt đầu. Vui lòng chọn giờ khác.');
  expect(createHold).not.toHaveBeenCalled();
});
