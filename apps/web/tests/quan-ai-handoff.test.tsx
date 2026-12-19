import {
  render,
  screen,
  cleanup,
  fireEvent,
  waitFor,
} from '@testing-library/react';
import { afterEach, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { AvailableSlots } from '../src/features/appointment/pages/AvailableSlots';
import type { AppointmentApi } from '../src/features/appointment/types';
import { bookingTarget } from '../src/app/bookingTarget';

afterEach(cleanup);
it.each([
  'ok',
  'changed',
  'full',
  'wrong',
  'expired',
  'wrongOwner',
  'wrongDoctor',
  'missingPrice',
])('rechecks AI selection on a later doctor page %s', async (mode) => {
  const card = {
    doctor_id: 'd',
    service_id: 's',
    department_id: 'dep',
    start_at: '2099-04-01T18:00:00Z',
    slot_id: 'slot',
    price: 200000,
  };
  const target = bookingTarget(card, 'patient')!;
  expect(target.url).toContain('date=2099-04-02');
  if (mode === 'wrongDoctor') target.state.ai.doctorId = 'different';
  const api = {
    createHold: vi.fn(),
    listAvailable: vi.fn(async () => [
      {
        slotId: 'slot',
        doctorId: mode === 'wrong' ? 'b' : 'd',
        serviceId: 's',
        startAt: card.start_at,
        remainingCapacity: mode === 'full' ? 0 : 1,
      },
    ]),
  } as unknown as AppointmentApi;
  const common = {
    status: 'ACTIVE' as const,
    name: 'Khám mắt',
    code: 'EYE',
    departmentId: 'dep',
  };
  const catalog = {
    departments: async () => [{ ...common, id: 'dep' }],
    services: async () => [
      {
        ...common,
        id: 's',
        price:
          mode === 'missingPrice'
            ? null
            : {
                itemType: 'EXAM' as const,
                itemId: 's',
                effectiveFrom: '2026-01-01',
                effectiveTo: mode === 'expired' ? '2026-01-02' : undefined,
                revision: 1,
                priceVersionId: 'v',
                amountVnd: mode === 'changed' ? 250000 : 200000,
              },
      },
    ],
    doctors: vi.fn(async (_dept?: string, page?: number) => ({
      total: 21,
      items: [
        {
          ...common,
          id: page === 2 ? 'd' : 'a',
          displayName: page === 2 ? 'Bác sĩ B' : 'Bác sĩ A',
        },
      ],
    })),
  };
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: '/patient/appointments/new',
          search: '?' + target.url.split('?')[1],
          state: target.state,
        },
      ]}
    >
      <AvailableSlots
        viewerId={mode === 'wrongOwner' ? 'other' : 'patient'}
        api={api}
        catalog={catalog}
      />
    </MemoryRouter>,
  );
  await screen.findByText('Bác sĩ B');
  const next = () =>
    screen.getByRole('button', {
      name: /Tiếp tục.*Thông tin người khám/,
    }) as HTMLButtonElement;
  await waitFor(() => expect(next().disabled).toBe(mode !== 'ok'));
  if (mode !== 'ok') await screen.findByRole('alert');
  if (mode === 'ok') {
    fireEvent.click(next());
    await screen.findByText(/Chọn hồ sơ sẽ sử dụng/);
  }
  expect(api.createHold).not.toHaveBeenCalled();
});
