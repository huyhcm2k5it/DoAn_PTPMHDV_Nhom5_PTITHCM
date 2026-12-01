import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { MyAppointments } from '../src/features/appointment/pages/MyAppointments';
import { ProfileDetail } from '../src/features/patient/pages/ProfileDetail';
import type { PatientApi } from '../src/features/patient/types';
import type { CatalogApi } from '../src/features/catalog/types';
import type { AppointmentApi } from '../src/features/appointment/types';

afterEach(cleanup);
const profile = {
  id: 'p1',
  fullName: 'Người khám',
  relation: 'SELF' as const,
  birthDate: '2000-01-02',
  sex: 'MALE',
};
const patientApi = {
  list: vi.fn().mockResolvedValue({ items: [profile], total: 1 }),
  getById: vi.fn().mockResolvedValue(profile),
} as PatientApi;

it('renders Vietnamese identity fields without changing the date-only value', async () => {
  render(
    <MemoryRouter>
      <ProfileDetail api={patientApi} patientId="p1" />
    </MemoryRouter>,
  );
  expect(await screen.findByText('02/01/2000')).toBeTruthy();
  expect(screen.getByText('Nam')).toBeTruthy();
  expect(screen.queryByText('MALE')).toBeNull();
});

it('resolves the correct doctor across catalog pages and renders appointment room and service', async () => {
  const doctors = vi.fn(async (_department: string, page: number) => ({
    total: 21,
    items:
      page === 1
        ? Array.from({ length: 20 }, (_, i) => ({
            id: `other-${i}`,
            displayName: `Khác ${i}`,
            departmentId: 'd1',
            status: 'ACTIVE',
          }))
        : [
            {
              id: 'doc21',
              displayName: 'BS. Đúng Người',
              departmentId: 'd1',
              status: 'ACTIVE',
            },
          ],
  }));
  const catalog = {
    doctors,
    departments: vi.fn().mockResolvedValue([{ id: 'd1', name: 'Mắt' }]),
    services: vi
      .fn()
      .mockResolvedValue([{ id: 's1', name: 'Khám mắt', departmentId: 'd1' }]),
  } as unknown as CatalogApi;
  const api = {
    listAppointments: vi.fn().mockResolvedValue({
      total: 1,
      items: [
        {
          appointmentId: 'a1',
          state: 'CONFIRMED',
          appointment: {
            patientId: 'p1',
            doctorId: 'doc21',
            serviceId: 's1',
            room: 'P204',
            startAt: '2026-12-02T06:00:00Z',
          },
        },
      ],
    }),
  } as unknown as AppointmentApi;
  render(
    <MemoryRouter initialEntries={['/patient/appointments?patientId=p1']}>
      <MyAppointments api={api} patientApi={patientApi} catalog={catalog} />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole('heading', { name: 'BS. Đúng Người' }),
  ).toBeTruthy();
  expect(screen.getAllByText('Phòng khám: P204').length).toBe(2);
  expect(screen.getByText('Mắt · Khám mắt')).toBeTruthy();
  await waitFor(() => expect(doctors).toHaveBeenCalledTimes(2));
});
