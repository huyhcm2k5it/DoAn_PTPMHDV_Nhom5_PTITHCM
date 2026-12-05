// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PatientBillingPage } from '../src/features/billing/PatientBillingPage';
import type {
  BillingApi,
  Charge,
  ChargeDetail,
  Receipt,
  Refund,
} from '../src/features/billing/types';
import type { PatientApi, PatientProfile } from '../src/features/patient/types';
import type { WebSession } from '../src/app/runtime';

const patientSession: WebSession = {
  userId: 'user-patient-1',
  actorType: 'PATIENT',
  capabilities: [],
};

const profiles: PatientProfile[] = [
  {
    id: 'pat-self',
    fullName: 'Nguyễn Văn A',
    birthDate: '1990-01-01',
    relation: 'SELF',
  },
  {
    id: 'pat-other',
    fullName: 'Trần Thị B',
    birthDate: '1995-05-05',
    relation: 'OTHER',
  },
];

const labCharge: Charge = {
  id: 'chg-lab-1',
  patientId: 'pat-self',
  sourceType: 'LAB_ORDER',
  sourceId: 'lab-1',
  sourceRevision: 1,
  amountVnd: 250000,
  state: 'PAID',
  settlementState: 'SETTLED',
  createdAt: '2026-12-01T08:00:00Z',
  priceSnapshot: [
    {
      name: 'Công thức máu',
      quantity: 1,
      unitAmountVnd: 250000,
      amountVnd: 250000,
    },
  ],
};

const medCharge: Charge = {
  id: 'chg-med-1',
  patientId: 'pat-self',
  sourceType: 'MED_HOLD',
  sourceId: 'med-1',
  sourceRevision: 1,
  amountVnd: 120000,
  state: 'OPEN',
  settlementState: 'UNSETTLED',
  createdAt: '2026-12-01T09:00:00Z',
  priceSnapshot: [
    {
      nameSnapshot: 'Paracetamol 500mg',
      medicineCode: 'PARA500',
      quantity: 2,
      unitAmountVnd: 60000,
      amountVnd: 120000,
    },
  ],
};

const receipt: Receipt = {
  id: 'rcpt-1',
  receiptNo: 'BN-2026-001',
  paymentId: 'pay-1',
  chargeId: 'chg-lab-1',
  amountVnd: 250000,
  issuedAt: '2026-12-01T08:05:00Z',
};

const refund: Refund = {
  id: 'ref-1',
  chargeId: 'chg-lab-1',
  reasonCode: 'CANCELLED',
  amountVnd: 250000,
  state: 'SUCCEEDED',
};

function mockPatientApi(items = profiles): PatientApi {
  return {
    list: vi.fn().mockResolvedValue({ items, total: items.length }),
    getById: vi.fn().mockResolvedValue(items[0]),
  };
}

function mockBillingApi(): BillingApi {
  const detail: ChargeDetail = {
    charge: labCharge,
    receiptId: receipt.id,
    refundState: 'SUCCEEDED',
    latestPayment: {
      id: 'pay-1',
      receiptId: receipt.id,
      transactionId: 'tx-1',
      amountVnd: 250000,
      state: 'SUCCEEDED',
      method: 'STRIPE',
      paidAt: '2026-12-01T08:05:00Z',
    },
  };
  return {
    getPatientCharges: vi
      .fn()
      .mockResolvedValue({ items: [labCharge, medCharge], total: 2 }),
    getCharges: vi.fn(),
    getCharge: vi.fn().mockResolvedValue(detail),
    simulatePayment: vi.fn(),
    createStripeCheckoutSession: vi.fn(),
    confirmStripePayment: vi.fn(),
    counterPayment: vi.fn(),
    getReceipt: vi.fn().mockResolvedValue(receipt),
    createRefund: vi.fn(),
    executeRefund: vi.fn(),
    listRefunds: vi.fn(),
    getRefund: vi.fn().mockResolvedValue(refund),
    getReportSummary: vi.fn(),
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('PatientBillingPage', () => {
  it('loads charges via BI-003 for selected profile including LAB_ORDER and MED_HOLD and verifies receipt BI-006', async () => {
    const billingApi = mockBillingApi();
    const patientApi = mockPatientApi();
    render(
      <MemoryRouter initialEntries={['/patient/billing']}>
        <PatientBillingPage
          billingApi={billingApi}
          patientApi={patientApi}
          session={patientSession}
        />
      </MemoryRouter>,
    );

    const labBtn = await screen.findByRole('button', { name: /chg-lab-1/i });
    expect(labBtn).toBeTruthy();
    expect(screen.getByRole('button', { name: /chg-med-1/i })).toBeTruthy();
    expect(billingApi.getPatientCharges).toHaveBeenCalledWith(
      'pat-self',
      { page: 1, limit: 20 },
      expect.any(AbortSignal),
    );
    expect(billingApi.getCharges).not.toHaveBeenCalled();

    fireEvent.click(labBtn);
    await screen.findByText('Công thức máu');
    fireEvent.click(
      await screen.findByRole('button', { name: /Xem biên nhận/i }),
    );
    expect(await screen.findByText('BN-2026-001')).toBeTruthy();
    expect(billingApi.getReceipt).toHaveBeenCalledWith(
      'rcpt-1',
      expect.any(AbortSignal),
    );
  });

  it('aborts stale profile charge requests when switching patient profile', async () => {
    const billingApi = mockBillingApi();
    const signals: AbortSignal[] = [];
    vi.mocked(billingApi.getPatientCharges).mockImplementation(
      async (patientId, _q, signal) => {
        if (signal) signals.push(signal);
        if (patientId === 'pat-self') {
          return new Promise(() => {});
        }
        return {
          items: [{ ...medCharge, id: 'chg-other', patientId: 'pat-other' }],
          total: 1,
        };
      },
    );
    const patientApi = mockPatientApi();

    render(
      <MemoryRouter initialEntries={['/patient/billing']}>
        <PatientBillingPage
          billingApi={billingApi}
          patientApi={patientApi}
          session={patientSession}
        />
      </MemoryRouter>,
    );

    const select = await screen.findByLabelText(/Hồ sơ người khám/i);
    fireEvent.change(select, { target: { value: 'pat-other' } });

    await waitFor(() => expect(signals[0]?.aborted).toBe(true));
    expect(await screen.findByText(/chg-other/i)).toBeTruthy();
  });

  it('shows empty state and retryable error state', async () => {
    const billingApi = mockBillingApi();
    vi.mocked(billingApi.getPatientCharges)
      .mockRejectedValueOnce(new Error('Lỗi kết nối'))
      .mockResolvedValueOnce({ items: [], total: 0 });
    const patientApi = mockPatientApi();

    render(
      <MemoryRouter initialEntries={['/patient/billing']}>
        <PatientBillingPage
          billingApi={billingApi}
          patientApi={patientApi}
          session={patientSession}
        />
      </MemoryRouter>,
    );

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Lỗi kết nối',
    );
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/i }));
    expect(await screen.findByText(/Chưa có khoản viện phí nào/i)).toBeTruthy();
  });
});
