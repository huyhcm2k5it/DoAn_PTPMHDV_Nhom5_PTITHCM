import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import { createAppointmentApi } from '../src/features/appointment/api';
import { ReceptionQueue } from '../src/features/appointment/pages/ReceptionQueue';
import type { CatalogApi } from '../src/features/catalog/types';

afterEach(cleanup);
const waiting = {
  ticketId: 'ticket-1',
  appointmentId: 'appointment-1',
  ticketType: 'FIRST',
  state: 'WAITING',
  version: 1,
};
const emptyQueue = () =>
  Response.json(
    {
      error: {
        code: 'QUEUE_EMPTY',
        message: 'No waiting ticket matches the requested queue.',
      },
    },
    { status: 409 },
  );
function mount(transport: Parameters<typeof createAppointmentApi>[0]) {
  render(
    <MemoryRouter
      initialEntries={['/staff/reception?tab=r05&doctorId=doctor-1']}
    >
      <ReceptionQueue
        api={createAppointmentApi(transport)}
        catalog={
          {
            departments: async () => [],
            services: async () => [],
            doctors: async () => ({
              items: [
                {
                  id: 'doctor-1',
                  displayName: 'Bác sĩ kiểm thử',
                  departmentId: 'department-1',
                  status: 'ACTIVE',
                },
              ],
              total: 1,
            }),
          } as unknown as CatalogApi
        }
      />
    </MemoryRouter>,
  );
}

it.each([{ items: [] }, { items: [waiting] }])(
  'handles an empty call as a normal state and refreshes stale rows (%j)',
  async ({ items }) => {
    let reads = 0;
    let reloaded = false;
    const keys: Array<string | null> = [];
    const transport = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        keys.push(new Headers(init.headers).get('Idempotency-Key'));
        return emptyQueue();
      }
      const rows = reads++ === 0 || reloaded ? items : [];
      return Response.json({ data: { items: rows, total: rows.length } });
    });
    mount(transport);
    const call = screen.getByRole('button', { name: 'Gọi số tiếp' });
    if (!items.length) {
      await waitFor(() => expect(reads).toBe(1));
      expect(call).toHaveProperty('disabled', true);
      fireEvent.click(call);
      expect(keys).toHaveLength(0);
      expect(screen.queryByRole('alert')).toBeNull();
      return;
    }
    await waitFor(() => expect(call).toHaveProperty('disabled', false));
    fireEvent.click(call);
    expect(
      await screen.findByText(/Chưa có lượt đang chờ để gọi/),
    ).toHaveProperty('role', 'status');
    await waitFor(() => expect(call).toHaveProperty('disabled', true));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(waiting.appointmentId)).toBeNull();
    expect(reads).toBe(2);
    reloaded = true;
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới hàng chờ' }));
    await waitFor(() => expect(call).toHaveProperty('disabled', false));
    fireEvent.click(call);
    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
    await waitFor(() =>
      expect(screen.getByLabelText('Loại lượt khám')).toHaveProperty(
        'disabled',
        false,
      ),
    );
    fireEvent.change(screen.getByLabelText('Loại lượt khám'), {
      target: { value: 'RETURN' },
    });
    expect(screen.queryByText(/Chưa có lượt đang chờ để gọi/)).toBeNull();
  },
);

it('keeps the same call key after a lost response and shows the recovered ticket', async () => {
  const keys: Array<string | null> = [];
  const transport = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === 'POST') {
      keys.push(new Headers(init.headers).get('Idempotency-Key'));
      if (keys.length === 1) throw new TypeError('Lost response');
      return Response.json({
        data: { ticket: { ...waiting, state: 'CALLED', version: 2 } },
      });
    }
    if (_url.includes('/appointments/'))
      return Response.json({
        data: {
          appointmentId: 'appointment-1',
          state: 'CONFIRMED',
          appointment: { patientId: 'patient-1', doctorId: 'doctor-1' },
        },
      });
    return Response.json({ data: { items: [waiting], total: 1 } });
  });
  mount(transport);
  const call = screen.getByRole('button', { name: 'Gọi số tiếp' });
  await waitFor(() => expect(call).toHaveProperty('disabled', false));
  fireEvent.click(call);
  await screen.findByRole('alert');
  expect(screen.queryByText('Hàng chờ đang trống.')).toBeNull();
  fireEvent.click(call);
  expect(await screen.findByText('Đã gọi phiếu #TICKET-1')).toHaveProperty(
    'role',
    'status',
  );
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('does not treat another conflict as an empty queue', async () => {
  mount(async (_url, init) =>
    init?.method === 'POST'
      ? Response.json(
          { error: { code: 'VERSION_CONFLICT', message: 'Queue changed.' } },
          { status: 409 },
        )
      : Response.json({ data: { items: [waiting], total: 1 } }),
  );
  const call = screen.getByRole('button', { name: 'Gọi số tiếp' });
  await waitFor(() => expect(call).toHaveProperty('disabled', false));
  fireEvent.click(call);
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Queue changed.',
  );
  expect(screen.queryByText(/Chưa có lượt đang chờ để gọi/)).toBeNull();
});
