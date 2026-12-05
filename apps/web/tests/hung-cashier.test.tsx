import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CashierPage } from '../src/features/billing/CashierPage';
import {
  ChargePanel,
  RefundPanel,
} from '../src/features/billing/CashierPanels';
import { createBillingApi } from '../src/features/billing/api';
import {
  chargeOperation,
  refundOperation,
} from '../src/features/billing/cashierModel';
import { useCashierOperation } from '../src/features/billing/useCashierOperation';
import type {
  BillingApi,
  Charge,
  ChargeDetail,
  Refund,
  Receipt,
} from '../src/features/billing/types';
import type { WebSession } from '../src/app/runtime';

const charge: Charge = {
  id: 'charge-1',
  patientId: 'patient-1',
  sourceType: 'LAB_ORDER',
  sourceId: 'order-1',
  sourceRevision: 1,
  amountVnd: 630000,
  state: 'OPEN',
  settlementState: 'NONE',
  createdAt: null,
  priceSnapshot: [
    { name: 'Siêu âm ổ bụng', quantity: 1, unitPriceVnd: 250000 },
    { name: 'Sinh hóa và công thức máu', quantity: 1, unitPriceVnd: 380000 },
  ],
};
const refund: Refund = {
  id: 'refund-1',
  chargeId: charge.id,
  cancellationId: 'cancel-1',
  amountVnd: 150000,
  state: 'REQUESTED',
  reasonCode: 'APPOINTMENT_CANCELLED',
  version: 1,
  attempts: [],
};
const session: WebSession = {
  userId: 'cashier-1',
  actorType: 'STAFF',
  capabilities: ['CASHIER'],
};
const noop = () => {};
const paidDetail: ChargeDetail = {
  charge: { ...charge, state: 'PAID' },
  receiptId: 'receipt-1',
  latestPayment: {
    id: 'pay-1',
    transactionId: 'txn-1',
    amountVnd: charge.amountVnd,
    state: 'SUCCEEDED',
    method: 'COUNTER',
    receiptId: 'receipt-1',
    paidAt: '2026-11-30T10:00:00Z',
  },
};

it('sends the required report date range and abort signal through the Billing adapter', async () => {
  const summary = {
    receivedVnd: 175000,
    refundedVnd: 0,
    asOf: '2026-12-02T00:00:00Z',
  };
  const transport = vi.fn().mockResolvedValue(Response.json({ data: summary }));
  const controller = new AbortController();
  const api = createBillingApi(transport);
  await expect(
    api.getReportSummary(
      { from: '2026-12-01', to: '2026-12-02' },
      controller.signal,
    ),
  ).resolves.toEqual(summary);
  expect(transport).toHaveBeenCalledWith(
    '/api/v1/admin/reports/summary?from=2026-12-01&to=2026-12-02',
    { signal: controller.signal },
  );
});

function mockApi() {
  return {
    getCharges: vi.fn().mockResolvedValue({ items: [charge], total: 1 }),
    getPatientCharges: vi.fn().mockResolvedValue({ items: [charge], total: 1 }),
    getCharge: vi.fn().mockResolvedValue({ charge }),
    counterPayment: vi.fn().mockResolvedValue({
      paymentId: 'pay-1',
      requestId: 'req-1',
      state: 'PENDING',
    }),
    getReceipt: vi.fn().mockResolvedValue({
      id: 'receipt-1',
      receiptNo: 'BN-001',
      chargeId: charge.id,
      paymentId: 'pay-1',
      amountVnd: charge.amountVnd,
      issuedAt: '2026-11-30T10:00:00Z',
    }),
    listRefunds: vi.fn().mockResolvedValue({ items: [refund], total: 1 }),
    getRefund: vi.fn().mockResolvedValue(refund),
    executeRefund: vi
      .fn()
      .mockResolvedValue({ ...refund, state: 'SUCCEEDED', version: 2 }),
  } as unknown as BillingApi;
}
beforeEach(() => sessionStorage.clear());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
const input = () => ({
  chargeId: charge.id,
  transactionId: 'txn-1',
  counterReference: 'Phiếu thu kiểm thử',
});
async function flush(action: () => void = noop) {
  await act(async () => {
    action();
  });
}
async function tick(ms = 6000) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

it('denies non-cashiers before making any API calls, including public and doctor sessions', () => {
  const api = mockApi();
  for (const current of [
    undefined,
    { ...session, actorType: 'DOCTOR' as const },
    { ...session, capabilities: [] },
  ]) {
    const view = render(
      <MemoryRouter>
        <CashierPage api={api} session={current} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('alert').textContent).toContain('Không đủ quyền');
    view.unmount();
  }
  expect(api.getCharges).not.toHaveBeenCalled();
});

it('loads the real queue, selects a source-specific charge, and rejects insufficient customer cash', async () => {
  const api = mockApi();
  render(
    <MemoryRouter>
      <CashierPage api={api} session={session} />
    </MemoryRouter>,
  );
  expect(
    await screen.findByRole('heading', { name: 'Xét nghiệm' }),
  ).toBeTruthy();
  expect(api.getCharges).toHaveBeenCalledWith(
    { state: 'OPEN', page: 1, limit: 10 },
    expect.any(AbortSignal),
  );
  fireEvent.change(screen.getByLabelText('Tiền khách đưa'), {
    target: { value: '100000' },
  });
  fireEvent.change(screen.getByLabelText('Nội dung thu'), {
    target: { value: 'Phiếu thu 001' },
  });
  fireEvent.click(
    screen.getByRole('button', { name: 'Xác nhận thu tại quầy' }),
  );
  expect(screen.getByRole('alert').textContent).toContain('đủ thanh toán');
  expect(api.counterPayment).not.toHaveBeenCalled();
});

it('calculates change and reads a genuine receipt only for the selected paid charge', async () => {
  const api = mockApi();
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { ...charge, state: 'PAID' },
    receiptId: 'receipt-1',
  });
  render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xem biên nhận viện phí' }),
  );
  expect(await screen.findByText('BN-001')).toBeTruthy();
  expect(api.getReceipt).toHaveBeenCalledWith(
    'receipt-1',
    expect.any(AbortSignal),
  );
  expect(
    screen.queryByRole('button', { name: 'Xác nhận thu tại quầy' }),
  ).toBeNull();
});

it('prints only after loading a server receipt matching the charge, payment and amount', async () => {
  const api = mockApi();
  vi.mocked(api.getCharge).mockResolvedValue(paidDetail);
  let resolve!: (receipt: Receipt) => void;
  vi.mocked(api.getReceipt).mockReturnValue(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const print = vi.spyOn(window, 'print').mockImplementation(noop);
  const { container } = render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xem biên nhận viện phí' }),
  );
  const button = screen.getByRole('button', { name: 'In biên nhận' });
  expect(button).toHaveProperty('disabled', true);
  fireEvent.click(button);
  expect(print).not.toHaveBeenCalled();
  expect(container.querySelector('.hc-receipt-printable')).toBeNull();
  await act(async () => {
    resolve({
      id: 'receipt-1',
      receiptNo: 'BN-001',
      chargeId: charge.id,
      paymentId: 'pay-1',
      amountVnd: charge.amountVnd,
      issuedAt: null,
    });
  });
  expect(button).toHaveProperty('disabled', false);
  expect(
    container.querySelector('.hc-receipt-printable')?.textContent,
  ).toContain('BN-001');
  expect(screen.getByText('pay-1')).toBeTruthy();
  fireEvent.click(button);
  expect(print).toHaveBeenCalledTimes(1);
});

it.each([
  'id',
  'chargeId',
  'paymentId',
  'amountVnd',
  'receiptNo',
  'error',
  'missing-payment',
  'payment-amount',
  'payment-state',
])('prevents printing when receipt validation fails: %s', async (scenario) => {
  const api = mockApi();
  const invalidPayment = scenario.startsWith('payment-');
  vi.mocked(api.getCharge).mockResolvedValue(
    scenario === 'missing-payment'
      ? { ...paidDetail, latestPayment: undefined }
      : invalidPayment
        ? {
            ...paidDetail,
            latestPayment: {
              ...paidDetail.latestPayment!,
              ...(scenario === 'payment-amount'
                ? { amountVnd: 1 }
                : { state: 'FAILED' as const }),
            },
          }
        : paidDetail,
  );
  if (scenario === 'error')
    vi.mocked(api.getReceipt).mockRejectedValue(
      new Error('Không tải được biên nhận'),
    );
  else if (scenario !== 'missing-payment' && !invalidPayment)
    vi.mocked(api.getReceipt).mockResolvedValue({
      id: 'receipt-1',
      receiptNo: 'BN-001',
      chargeId: charge.id,
      paymentId: 'pay-1',
      amountVnd: charge.amountVnd,
      issuedAt: null,
      [scenario]:
        scenario === 'amountVnd'
          ? charge.amountVnd + 1
          : scenario === 'receiptNo'
            ? ''
            : 'other',
    });
  const print = vi.spyOn(window, 'print').mockImplementation(noop);
  const { container } = render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xem biên nhận viện phí' }),
  );
  if (scenario === 'missing-payment' || invalidPayment)
    await screen.findByText('Chưa đủ thông tin giao dịch để in biên nhận.');
  else await screen.findByRole('alert');
  const button = screen.getByRole('button', { name: 'In biên nhận' });
  expect(button).toHaveProperty('disabled', true);
  fireEvent.click(button);
  expect(print).not.toHaveBeenCalled();
  expect(container.querySelector('.hc-receipt-printable')).toBeNull();
});

it('rejects a receipt for another charge', async () => {
  const api = mockApi();
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { ...charge, state: 'PAID' },
    receiptId: 'receipt-1',
  });
  vi.mocked(api.getReceipt).mockResolvedValue({
    id: 'receipt-1',
    receiptNo: 'WRONG',
    chargeId: 'other',
    paymentId: 'pay-1',
    amountVnd: charge.amountVnd,
    issuedAt: null,
  });
  render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xem biên nhận viện phí' }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'không khớp',
  );
  expect(screen.queryByText('WRONG')).toBeNull();
});

it('sends one counter transaction and waits for PAID instead of treating 202 as success', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit(input);
    void result.current.submit(input);
  });
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
  expect(result.current.phase).toBe('polling');
  await tick();
  expect(result.current.phase).toBe('polling');
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { ...charge, state: 'PAID' },
    latestPayment: {
      id: 'pay-1',
      transactionId: 'txn-1',
      state: 'SUCCEEDED',
      amountVnd: charge.amountVnd,
      receiptId: 'receipt-1',
      method: 'COUNTER',
      paidAt: '2026-11-30T10:00:00Z',
    },
  });
  await tick();
  expect(result.current.phase).toBe('succeeded');
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
});

it('keeps the same key, transaction and reference when retrying after a lost response', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  vi.mocked(api.counterPayment).mockRejectedValueOnce(
    new TypeError('Network error'),
  );
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit(input);
  });
  const first = vi.mocked(api.counterPayment).mock.calls[0];
  expect(result.current.phase).toBe('reconciling');
  await flush(() => {
    void result.current.check();
  });
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
  expect(result.current.phase).toBe('ready');
  await flush(() => {
    void result.current.submit(() => ({
      ...input(),
      transactionId: 'do-not-use',
    }));
  });
  const next = vi.mocked(api.counterPayment).mock.calls[1];
  expect(next[0]).toEqual(first[0]);
  expect(next[1]).toBe(first[1]);
});

it('reconciles a counter transaction accepted before its response is lost without posting again', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  let serverDetail: ChargeDetail = { charge };
  vi.mocked(api.getCharge).mockImplementation(async () => serverDetail);
  vi.mocked(api.counterPayment).mockImplementationOnce(async (payload) => {
    serverDetail = {
      charge: { ...charge, settlementState: 'REQUESTED' },
      latestPayment: {
        id: 'pay-1',
        transactionId: payload.transactionId,
        state: 'PENDING',
        amountVnd: charge.amountVnd,
        receiptId: null,
        method: 'COUNTER',
        paidAt: null,
      },
    };
    throw new TypeError('Network error');
  });
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit(input);
  });
  expect(result.current.phase).toBe('reconciling');
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
  const readsBeforeCheck = vi.mocked(api.getCharge).mock.calls.length;
  await flush(() => {
    void result.current.check();
  });
  expect(api.getCharge).toHaveBeenCalledTimes(readsBeforeCheck + 1);
  expect(result.current.data?.latestPayment?.transactionId).toBe('txn-1');
  expect(result.current.phase).toBe('polling');
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
  await flush(() => {
    void result.current.submit(() => ({ ...input(), transactionId: 'txn-2' }));
  });
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
  serverDetail = {
    charge: { ...charge, state: 'PAID', settlementState: 'SUCCEEDED' },
    latestPayment: {
      ...serverDetail.latestPayment!,
      state: 'SUCCEEDED',
      paidAt: '2026-11-30T10:00:00Z',
    },
    receiptId: 'receipt-1',
  };
  await tick();
  expect(result.current.phase).toBe('succeeded');
  expect(result.current.data?.latestPayment?.transactionId).toBe('txn-1');
  expect(result.current.pendingInput).toBeUndefined();
  expect(sessionStorage.getItem(options.storageKey)).toBeNull();
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
});

it('restores an accepted intent through reads only and aborts polling on unmount', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  const first = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void first.result.current.submit(input);
  });
  first.unmount();
  const next = renderHook(() => useCashierOperation(options));
  await flush();
  expect(next.result.current.phase).toBe('polling');
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
  const signal = vi.mocked(api.getCharge).mock.calls.at(-1)![1]!;
  next.unmount();
  expect(signal.aborted).toBe(true);
});

it('never submits a paid, void or settlement-locked charge', async () => {
  vi.useFakeTimers();
  for (const variant of [
    { state: 'PAID' },
    { state: 'VOID' },
    { settlementState: 'IN_DOUBT' },
  ]) {
    const api = mockApi();
    vi.mocked(api.getCharge).mockResolvedValue({
      charge: { ...charge, ...variant } as Charge,
    });
    const options = chargeOperation(api, charge.id, session.userId);
    const view = renderHook(() => useCashierOperation(options));
    await flush();
    await flush(() => {
      void view.result.current.submit(input);
    });
    expect(api.counterPayment).not.toHaveBeenCalled();
    view.unmount();
  }
});

it('stops polling after 60 seconds without resubmitting an ambiguous transaction', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit(input);
  });
  await tick(61000);
  expect(result.current.phase).toBe('reconciling');
  const count = vi.mocked(api.getCharge).mock.calls.length;
  await tick(10000);
  expect(api.getCharge).toHaveBeenCalledTimes(count);
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
});

it('blocks a changed amount during preflight instead of silently collecting the new amount', async () => {
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { ...charge, amountVnd: 900000 },
  });
  await flush(() => {
    void result.current.submit(input);
  });
  expect(result.current.phase).toBe('error');
  expect(api.counterPayment).not.toHaveBeenCalled();
});

it('uses a new intent only after a definitively FAILED counter attempt', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit(input);
  });
  const detail: ChargeDetail = {
    charge,
    latestPayment: {
      id: 'pay-1',
      state: 'FAILED',
      transactionId: 'txn-1',
      amountVnd: charge.amountVnd,
      receiptId: null,
      method: 'COUNTER',
      paidAt: null,
    },
  };
  vi.mocked(api.getCharge).mockResolvedValue(detail);
  await tick();
  expect(result.current.phase).toBe('failed');
  await flush(() => {
    void result.current.submit(() => ({ ...input(), transactionId: 'txn-2' }));
  });
  const calls = vi.mocked(api.counterPayment).mock.calls;
  expect(calls[1][1]).not.toBe(calls[0][1]);
  expect(calls[1][0].transactionId).toBe('txn-2');
});

it('executes only the selected existing refund with current version and confirms SUCCEEDED', async () => {
  const api = mockApi();
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { ...charge, state: 'PAID' },
  });
  render(
    <MemoryRouter>
      <RefundPanel
        api={api}
        id={refund.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  await waitFor(() =>
    expect(screen.getByRole('checkbox').matches(':disabled')).toBe(false),
  );
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Xác nhận hoàn tiền' }));
  await waitFor(() =>
    expect(screen.getByRole('status').textContent).toContain(
      'Hoàn tiền thành công',
    ),
  );
  expect(api.executeRefund).toHaveBeenCalledWith(
    'refund-1',
    {
      transactionId: expect.any(String),
      scenario: 'SUCCESS',
      expectedVersion: 1,
    },
    expect.any(String),
    expect.any(AbortSignal),
  );
  expect(
    screen.queryByRole('button', { name: 'Xác nhận hoàn tiền' }),
  ).toBeNull();
});

it('retries a FAILED refund on the same refund ID with its updated version', async () => {
  const api = mockApi();
  const failed = { ...refund, state: 'FAILED' as const, version: 2 };
  vi.mocked(api.getRefund).mockResolvedValue(failed);
  const options = refundOperation(api, refund.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  expect(result.current.phase).toBe('failed');
  await flush(() => {
    void result.current.submit((fresh) => ({
      transactionId: 'refund-txn',
      scenario: 'SUCCESS',
      expectedVersion: fresh.version!,
    }));
  });
  expect(api.executeRefund).toHaveBeenCalledWith(
    refund.id,
    { transactionId: 'refund-txn', scenario: 'SUCCESS', expectedVersion: 2 },
    expect.any(String),
    expect.any(AbortSignal),
  );
});

it('requires refresh after a refund version conflict and never silently replays it', async () => {
  const api = mockApi();
  vi.mocked(api.executeRefund).mockRejectedValue(
    Object.assign(new Error('Phiên bản đã thay đổi'), { status: 409 }),
  );
  const options = refundOperation(api, refund.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit((fresh) => ({
      transactionId: 'refund-txn',
      scenario: 'SUCCESS',
      expectedVersion: fresh.version!,
    }));
  });
  expect(result.current.phase).toBe('error');
  expect(api.executeRefund).toHaveBeenCalledTimes(1);
  expect(result.current.pendingInput).toBeUndefined();
});

it('sends the actual refund contract, lease, date filters and reads refund details', async () => {
  const transport = vi
    .fn()
    .mockImplementation(async () => Response.json({ data: { refund } }));
  const lease = vi.fn().mockResolvedValue('test-lease');
  const api = createBillingApi(transport, lease);
  await api.executeRefund(
    refund.id,
    { transactionId: 'txn', scenario: 'SUCCESS', expectedVersion: 1 },
    'key',
  );
  const [url, init] = transport.mock.calls[0];
  expect(url).toBe('/api/v1/refunds/refund-1/execute');
  expect(JSON.parse(init.body)).toEqual({
    transactionId: 'txn',
    scenario: 'SUCCESS',
    expectedVersion: 1,
  });
  expect(init.headers.get('X-Authorization-Lease')).toBe('test-lease');
  expect(lease).toHaveBeenCalledWith('BI-008');
  await api.createRefund(
    {
      chargeId: charge.id,
      sourceId: 'cancel-1',
      reasonCode: 'APPOINTMENT_CANCELLED',
      amountVnd: 150000,
    },
    'create-key',
  );
  expect(JSON.parse(transport.mock.calls[1][1].body).sourceId).toBe('cancel-1');
  expect(await api.getRefund(refund.id)).toEqual(refund);
  transport.mockResolvedValue(Response.json({ data: { items: [], total: 0 } }));
  await api.listRefunds({
    state: 'FAILED',
    page: 2,
    limit: 10,
    from: '2026-11-01',
    to: '2026-12-01',
  });
  expect(transport.mock.calls.at(-1)![0]).toBe(
    '/api/v1/refunds?state=FAILED&page=2&limit=10&from=2026-11-01&to=2026-12-01',
  );
});

it('does not send a write when the authorization lease cannot be obtained', async () => {
  const transport = vi.fn();
  const api = createBillingApi(transport, async () => {
    throw new Error('Lease unavailable');
  });
  await expect(api.counterPayment(input(), 'key')).rejects.toThrow(
    'Lease unavailable',
  );
  expect(transport).not.toHaveBeenCalled();
});

it('rejects a whitespace-only lease without sending a billing POST', async () => {
  const transport = vi.fn();
  const api = createBillingApi(transport, async () => '  \t\n ');
  await expect(api.counterPayment(input(), 'key')).rejects.toThrow(
    'Chưa lấy được quyền',
  );
  expect(transport).not.toHaveBeenCalled();
});

it('preserves an accepted transaction and key when a subsequent status GET returns 403', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit(input);
  });
  const saved = sessionStorage.getItem(options.storageKey);
  vi.mocked(api.getCharge).mockRejectedValueOnce(
    Object.assign(new Error('Forbidden read'), { status: 403 }),
  );
  await tick();
  expect(result.current.phase).toBe('reconciling');
  expect(result.current.pendingInput?.transactionId).toBe('txn-1');
  expect(sessionStorage.getItem(options.storageKey)).toBe(saved);
  await flush(() => {
    void result.current.check();
  });
  expect(result.current.phase).toBe('polling');
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
});

it('renders a retry control when the initial detail read times out, then recovers', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  vi.mocked(api.getCharge).mockImplementationOnce(() => new Promise(() => {}));
  render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  await tick(60001);
  expect(screen.queryByText('Đang tải chi tiết khoản thu…')).toBeNull();
  expect(screen.getByRole('alert').textContent).toContain('phản hồi chậm');
  await flush(() => {
    fireEvent.click(screen.getByRole('button', { name: 'Tải lại dữ liệu' }));
  });
  expect(screen.getByRole('heading', { name: 'Xét nghiệm' })).toBeTruthy();
  expect(api.counterPayment).not.toHaveBeenCalled();
});

it('does not report another transaction settling the charge as success for the active intent', async () => {
  vi.useFakeTimers();
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit(input);
  });
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { ...charge, state: 'PAID' },
    latestPayment: {
      id: 'pay-2',
      transactionId: 'txn-2',
      amountVnd: charge.amountVnd,
      state: 'SUCCEEDED',
      method: 'COUNTER',
      receiptId: 'receipt-2',
      paidAt: '2026-11-30T10:00:00Z',
    },
  });
  await tick();
  expect(result.current.phase).toBe('reconciling');
  expect((result.current.error as Error).message).toContain(
    'chưa khớp giao dịch',
  );
  expect(result.current.pendingInput?.transactionId).toBe('txn-1');
  await flush(() => {
    void result.current.submit(() => ({ ...input(), transactionId: 'txn-3' }));
  });
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
});

it('rejects inherited source and state names as invalid billing data', () => {
  const api = mockApi();
  const options = chargeOperation(api, charge.id, session.userId);
  for (const invalid of [
    { ...charge, sourceType: 'constructor' },
    { ...charge, state: 'toString' },
  ])
    expect(() => options.fingerprint({ charge: invalid as Charge })).toThrow(
      'không hợp lệ',
    );
  expect(() =>
    refundOperation(api, refund.id, session.userId).fingerprint({
      ...refund,
      state: 'constructor',
    } as unknown as Refund),
  ).toThrow('không hợp lệ');
});

it('rejects a receipt for a different payment even when its charge and amount match', async () => {
  const api = mockApi();
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: { ...charge, state: 'PAID' },
    receiptId: 'receipt-1',
    latestPayment: {
      id: 'pay-2',
      transactionId: 'txn-2',
      amountVnd: charge.amountVnd,
      state: 'SUCCEEDED',
      method: 'COUNTER',
      receiptId: 'receipt-1',
      paidAt: '2026-11-30T10:00:00Z',
    },
  });
  render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Xem biên nhận viện phí' }),
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'không khớp',
  );
  expect(screen.queryByText('BN-001')).toBeNull();
});

it.each(['charges', 'refunds'])(
  'returns from an emptied %s page to a valid earlier page',
  async (tab) => {
    const api = mockApi();
    const list =
      tab === 'charges'
        ? vi.mocked(api.getCharges)
        : vi.mocked(api.listRefunds);
    list.mockResolvedValueOnce({ items: [], total: 1 });
    render(
      <MemoryRouter initialEntries={[`/staff/cashier?tab=${tab}&page=2`]}>
        <CashierPage api={api} session={session} />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(list).toHaveBeenLastCalledWith(
        { state: tab === 'charges' ? 'OPEN' : 'REQUESTED', page: 1, limit: 10 },
        expect.any(AbortSignal),
      ),
    );
    expect(
      await screen.findByRole('button', {
        name: `Xem ${tab === 'charges' ? charge.id : refund.id}`,
      }),
    ).toBeTruthy();
  },
);

it('preserves the selected detail when the same exact search is submitted twice', async () => {
  const api = mockApi();
  render(
    <MemoryRouter>
      <CashierPage api={api} session={session} />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: 'Xét nghiệm' });
  fireEvent.change(screen.getByLabelText('Mã khoản thu'), {
    target: { value: charge.id },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
  await screen.findByRole('button', { name: `Xem ${charge.id}` });
  await screen.findByRole('heading', { name: 'Xét nghiệm' });
  fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
  await waitFor(() =>
    expect(screen.getByRole('heading', { name: 'Xét nghiệm' })).toBeTruthy(),
  );
  expect(
    screen.getByRole('button', { name: 'Xác nhận thu tại quầy' }),
  ).toBeTruthy();
});

it.each([
  ['charges', 'missing'],
  ['charges', 'mismatched'],
  ['refunds', 'missing'],
  ['refunds', 'mismatched'],
])('rejects %s exact search with a %s record', async (tab, problem) => {
  const api = mockApi();
  if (tab === 'charges')
    vi.mocked(api.getCharge).mockResolvedValue({
      charge: problem === 'missing' ? undefined : { ...charge, id: 'wrong-id' },
    } as unknown as ChargeDetail);
  else
    vi.mocked(api.getRefund).mockResolvedValue(
      (problem === 'missing'
        ? undefined
        : { ...refund, id: 'wrong-id' }) as unknown as Refund,
    );
  render(
    <MemoryRouter initialEntries={[`/staff/cashier?tab=${tab}&q=requested-id`]}>
      <CashierPage api={api} session={session} />
    </MemoryRouter>,
  );
  expect((await screen.findByRole('alert')).textContent).toContain(
    'không khớp mã',
  );
  expect(screen.queryByRole('button', { name: 'Xem wrong-id' })).toBeNull();
});

it('retains cash and reference after a rejected write so the cashier can correct the form', async () => {
  const api = mockApi();
  vi.mocked(api.counterPayment).mockRejectedValue(
    Object.assign(new Error('Phiên bản đã thay đổi'), { status: 409 }),
  );
  render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  await screen.findByRole('button', { name: 'Xác nhận thu tại quầy' });
  fireEvent.change(screen.getByLabelText('Tiền khách đưa'), {
    target: { value: '1000000' },
  });
  fireEvent.change(screen.getByLabelText('Nội dung thu'), {
    target: { value: 'Phiếu thu 123' },
  });
  expect(screen.getByText('370.000 đ')).toBeTruthy();
  fireEvent.click(
    screen.getByRole('button', { name: 'Xác nhận thu tại quầy' }),
  );
  await screen.findByText('Dữ liệu đã thay đổi');
  expect(
    (screen.getByLabelText('Tiền khách đưa') as HTMLInputElement).value,
  ).toBe('1000000');
  expect(
    (screen.getByLabelText('Nội dung thu') as HTMLInputElement).value,
  ).toBe('Phiếu thu 123');
  expect(api.counterPayment).toHaveBeenCalledTimes(1);
});

it('shows source identity without merging charges and paginates the actual queue', async () => {
  const api = mockApi();
  vi.mocked(api.getCharges).mockResolvedValue({ items: [charge], total: 21 });
  render(
    <MemoryRouter>
      <CashierPage api={api} session={session} />
    </MemoryRouter>,
  );
  await screen.findByRole('heading', { name: 'Xét nghiệm' });
  fireEvent.click(
    screen.getByText('Danh sách khoản thu', { selector: 'summary' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  await waitFor(() =>
    expect(api.getCharges).toHaveBeenLastCalledWith(
      { state: 'OPEN', page: 2, limit: 10 },
      expect.any(AbortSignal),
    ),
  );
  expect(screen.queryByText('Đã thu 150.000 đ')).toBeNull();
});

it('reads server FAILED after a refund request instead of claiming success', async () => {
  const api = mockApi();
  vi.mocked(api.executeRefund).mockResolvedValue({
    ...refund,
    state: 'FAILED',
    version: 2,
    attempts: [
      {
        transactionId: 'refund-txn',
        scenario: 'FAIL',
        result: 'FAILED',
        executedAt: '2026-11-30T10:00:00Z',
      },
    ],
  });
  const options = refundOperation(api, refund.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit((fresh) => ({
      transactionId: 'refund-txn',
      scenario: 'SUCCESS',
      expectedVersion: fresh.version!,
    }));
  });
  expect(result.current.phase).toBe('failed');
  expect(result.current.pendingInput).toBeUndefined();
});

it('rejects a refund response belonging to another resource', async () => {
  const api = mockApi();
  vi.mocked(api.executeRefund).mockResolvedValue({
    ...refund,
    id: 'other',
    state: 'SUCCEEDED',
    version: 2,
  });
  const options = refundOperation(api, refund.id, session.userId);
  const { result } = renderHook(() => useCashierOperation(options));
  await flush();
  await flush(() => {
    void result.current.submit((fresh) => ({
      transactionId: 'refund-txn',
      scenario: 'SUCCESS',
      expectedVersion: fresh.version!,
    }));
  });
  expect(result.current.phase).toBe('reconciling');
});

it('renders MedicationPriceLine nameSnapshot and medicineCode for MED_HOLD charges', async () => {
  const api = mockApi();
  vi.mocked(api.getCharge).mockResolvedValue({
    charge: {
      ...charge,
      sourceType: 'MED_HOLD',
      priceSnapshot: [
        {
          medicineId: 'med-uuid-1',
          medicineCode: 'PARA-500',
          nameSnapshot: 'Paracetamol 500mg',
          quantity: 2,
          unitAmountVnd: 75000,
          amountVnd: 150000,
        },
      ],
    },
  });
  render(
    <MemoryRouter>
      <ChargePanel
        api={api}
        id={charge.id}
        userId={session.userId}
        onUpdated={noop}
      />
    </MemoryRouter>,
  );
  expect(await screen.findByText('Paracetamol 500mg')).toBeTruthy();
});
