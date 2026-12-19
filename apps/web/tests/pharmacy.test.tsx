import {
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { createPharmacyApi } from '../src/features/pharmacy/api';
import { StockPage } from '../src/features/pharmacy/pages/StockPage';
import { PrescriptionDetail } from '../src/features/pharmacy/pages/PrescriptionDetail';
import type {
  PharmacyApi,
  PrescriptionDetail as Detail,
} from '../src/features/pharmacy/types';
afterEach(cleanup);
const held: Detail = {
  prescriptionId: 'rx',
  revision: 1,
  latestHoldState: 'HELD',
  dispensedAt: null,
  view: 'PHARMACY',
  prescription: {
    id: 'rx',
    revision: 1,
    patientId: 'patient',
    itemsSnapshot: [{ medicineCode: 'MED-1', quantity: 1 }],
  },
  stock: [],
  holds: [
    {
      id: 'hold',
      prescriptionId: 'rx',
      revision: 1,
      attemptNo: 1,
      status: 'HELD',
      version: 2,
      amountVnd: 1000,
      chargeSync: 'PENDING',
      settlementState: 'NONE',
      expiresAt: '2099-01-01T00:00:00Z',
    },
  ],
};
function api(overrides: Partial<PharmacyApi> = {}): PharmacyApi {
  return {
    stock: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    receiveStock: vi.fn(),
    queue: vi.fn().mockResolvedValue({ items: [], total: 0 }),
    detail: vi.fn().mockResolvedValue(held),
    hold: vi.fn(),
    release: vi.fn(),
    reconcile: vi.fn(),
    dispense: vi.fn(),
    ...overrides,
  };
}
describe('pharmacy UI and transport', () => {
  it('preserves caller key and body for async mutation and reports 409 with correlation', async () => {
    const transport = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            requestId: 'r',
            holdId: 'h',
            state: 'HELD',
            statusUrl: '/api/v1/pharmacy/prescriptions/rx',
          },
        }),
        { status: 202 },
      ),
    );
    const lease = vi.fn().mockResolvedValue('signed-lease');
    const client = createPharmacyApi(transport, { authorizationLease: lease });
    await client.hold('rx', 2, 'stable-key');
    expect(transport.mock.calls[0][1].headers['idempotency-key']).toBe(
      'stable-key',
    );
    expect(transport.mock.calls[0][1].headers['x-authorization-lease']).toBe(
      'signed-lease',
    );
    expect(lease).toHaveBeenCalledWith('PH-005');
    expect(JSON.parse(transport.mock.calls[0][1].body)).toEqual({
      prescriptionRevision: 2,
    });
    transport.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'STATE_CONFLICT', message: 'Changed' },
          meta: { correlationId: 'trace' },
        }),
        { status: 409 },
      ),
    );
    await expect(client.hold('rx', 2, 'stable-key')).rejects.toMatchObject({
      status: 409,
      correlationId: 'trace',
    });
  });
  it('retains the same receipt key when an ambiguous request is retried', async () => {
    const client = api({
      receiveStock: vi.fn().mockRejectedValue(new Error('Network timeout')),
    });
    render(
      <MemoryRouter>
        <StockPage
          api={client}
          adjust
          catalog={{
            medicines: vi.fn().mockResolvedValue([
              {
                id: 'medicine',
                code: 'MED-1',
                name: 'Thuốc demo',
                status: 'ACTIVE',
                unit: 'viên',
                price: null,
              },
            ]),
          }}
        />
      </MemoryRouter>,
    );
    await screen.findByRole('option', { name: 'Thuốc demo · MED-1' });
    fireEvent.change(screen.getByLabelText('Thuốc trong kết quả tìm kiếm'), {
      target: { value: 'medicine' },
    });
    fireEvent.change(screen.getByLabelText('Số lượng nhập'), {
      target: { value: '2' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Nhập tồn' }));
    await waitFor(() => expect(client.receiveStock).toHaveBeenCalledTimes(1));
    await screen.findByText('Network timeout');
    fireEvent.click(screen.getByRole('button', { name: 'Nhập tồn' }));
    await waitFor(() => expect(client.receiveStock).toHaveBeenCalledTimes(2));
    expect(vi.mocked(client.receiveStock).mock.calls[0][1]).toBe(
      vi.mocked(client.receiveStock).mock.calls[1][1],
    );
  });
  it('never offers dispense before server COMMITTED evidence', async () => {
    render(
      <MemoryRouter>
        <PrescriptionDetail api={api()} prescriptionId="rx" />
      </MemoryRouter>,
    );
    await screen.findByText('Đang giữ thuốc');
    expect(
      screen.queryByRole('button', { name: 'Xác nhận cấp phát' }),
    ).toBeNull();
    expect(screen.getByText(/chờ xác nhận thanh toán/i)).toBeTruthy();
  });
  const detail = {
    ...held,
    latestHoldState: 'COMMITTED',
    holds: [{ ...held.holds![0], status: 'COMMITTED' as const, version: 7 }],
  };
  const patient = {
    id: 'patient',
    fullName: 'Lê Minh',
    birthDate: '1990-08-07',
    relation: 'SELF' as const,
  };
  const checkLabel = 'Kiểm tra trước khi cấp phát';
  it.each([403, 503, 'wrong id', 'missing name', 'missing birth date'])(
    'blocks dispense if patient verification fails (%s) and allows a verified retry',
    async (failure) => {
      const client = api({ detail: vi.fn().mockResolvedValue(detail) });
      const getById = vi.fn().mockResolvedValue(patient);
      if (typeof failure === 'number')
        getById.mockRejectedValueOnce({ status: failure });
      else
        getById.mockResolvedValueOnce({
          ...patient,
          ...(failure === 'wrong id'
            ? { id: 'other' }
            : failure === 'missing name'
              ? { fullName: ' ' }
              : { birthDate: '' }),
        });
      render(
        <MemoryRouter>
          <PrescriptionDetail
            api={client}
            prescriptionId="rx"
            patientApi={{ getById }}
          />
        </MemoryRouter>,
      );
      const check = await screen.findByRole('button', { name: checkLabel });
      expect(check.hasAttribute('disabled')).toBe(true);
      fireEvent.click(check);
      expect(client.dispense).not.toHaveBeenCalled();
      expect((await screen.findByRole('alert')).textContent).toContain('hồ sơ');
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại hồ sơ' }));
      await screen.findByText(patient.fullName);
      expect(check.hasAttribute('disabled')).toBe(false);
      expect(client.dispense).not.toHaveBeenCalled();
    },
  );
  it('ignores late profile responses and resets confirmation on prescription changes', async () => {
    const client = api({
      detail: vi.fn().mockImplementation(async (id) => ({
        ...detail,
        prescriptionId: id,
        prescription: { ...held.prescription, id, patientId: id },
        holds: [{ ...detail.holds[0], prescriptionId: id }],
      })),
    });
    let finish!: (value: typeof patient) => void;
    const patientApi = {
      getById: vi
        .fn()
        .mockImplementationOnce(
          () =>
            new Promise((resolve) => {
              finish = resolve;
            }),
        )
        .mockImplementation(async (id: string) => ({
          ...patient,
          id,
          fullName: 'Tên ' + id,
        })),
    };
    const view = (id: string) => (
      <MemoryRouter>
        <PrescriptionDetail
          api={client}
          prescriptionId={id}
          patientApi={patientApi}
        />
      </MemoryRouter>
    );
    const { rerender } = render(view('a'));
    await waitFor(() => expect(patientApi.getById).toHaveBeenCalledTimes(1));
    expect(
      screen.getByRole('button', { name: checkLabel }).hasAttribute('disabled'),
    ).toBe(true);
    rerender(view('b'));
    await screen.findByText('Tên b');
    finish({ ...patient, id: 'a' });
    fireEvent.click(screen.getByRole('button', { name: checkLabel }));
    await screen.findByText('Xác nhận đã bàn giao thuốc');
    expect(screen.queryByText(patient.fullName)).toBeNull();
    rerender(view('c'));
    await screen.findByText('Tên c');
    expect(screen.queryByText('Xác nhận đã bàn giao thuốc')).toBeNull();
    expect(client.dispense).not.toHaveBeenCalled();
  });
  it('dispense submits the version actually returned by server', async () => {
    const client = api({
      detail: vi.fn().mockResolvedValue(detail),
      dispense: vi.fn().mockResolvedValue({
        dispenseId: 'd',
        holdId: 'hold',
        state: 'DISPENSED',
      }),
    });
    render(
      <MemoryRouter>
        <PrescriptionDetail
          api={client}
          prescriptionId="rx"
          patientApi={{ getById: vi.fn().mockResolvedValue(patient) }}
        />
      </MemoryRouter>,
    );
    await screen.findByText(patient.fullName);
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Kiểm tra trước khi cấp phát',
      }),
    );
    expect(client.dispense).not.toHaveBeenCalled();
    const confirm = screen.getByRole('button', {
      name: 'Xác nhận đã bàn giao thuốc',
    });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(client.dispense).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(client.dispense).toHaveBeenCalledWith(
        'hold',
        7,
        expect.any(String),
      ),
    );
  });
  it('aborts polling on unmount', async () => {
    let signal: AbortSignal | undefined;
    const client = api({
      detail: vi.fn((_id, _revision, incoming) => {
        signal = incoming;
        return new Promise<Detail>(() => {});
      }),
    });
    const view = render(
      <MemoryRouter>
        <PrescriptionDetail api={client} prescriptionId="rx" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(client.detail).toHaveBeenCalled());
    view.unmount();
    expect(signal?.aborted).toBe(true);
  });
});

it('blocks releasing a hold while settlement evidence is UNKNOWN', async () => {
  const client = api({
    detail: vi.fn().mockResolvedValue({
      ...held,
      holds: held.holds!.map((x) => ({ ...x, settlementState: 'UNKNOWN' })),
    }),
  });
  render(
    <MemoryRouter>
      <PrescriptionDetail api={client} prescriptionId="rx" />
    </MemoryRouter>,
  );
  expect(await screen.findByText(/Thanh toán đang đối soát/)).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: 'Nhả thuốc đang giữ' }),
  ).toBeNull();
});
it('keeps a dispensed prescription read-only even if an old hold DTO still says COMMITTED', async () => {
  const client = api({
    detail: vi.fn().mockResolvedValue({
      ...held,
      latestHoldState: 'DISPENSED',
      dispensedAt: '2026-11-27T06:00:00Z',
      holds: held.holds!.map((x) => ({ ...x, status: 'COMMITTED' })),
    }),
  });
  render(
    <MemoryRouter>
      <PrescriptionDetail api={client} prescriptionId="rx" />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole('heading', { name: 'Toa đã cấp phát · Chỉ đọc' }),
  ).toBeTruthy();
  expect(
    screen.queryByRole('button', { name: /Xác nhận cấp|Cấp phát/ }),
  ).toBeNull();
});
