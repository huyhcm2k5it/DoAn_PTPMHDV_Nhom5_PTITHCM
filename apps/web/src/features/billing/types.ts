export type ChargeSourceType = 'APPOINTMENT' | 'LAB_ORDER' | 'MED_HOLD';

export type ChargeState = 'OPEN' | 'PAID' | 'VOID';

export type PriceSnapshotItem = {
  itemId?: string;
  name?: string;
  itemName?: string;
  nameSnapshot?: string;
  code?: string;
  medicineCode?: string;
  medicineId?: string;
  quantity?: number;
  unitAmountVnd?: number;
  unitPriceVnd?: number;
  amountVnd?: number;
  currency?: string;
  priceVersionId?: string;
};

export type Charge = {
  id: string;
  patientId: string;
  sourceType: ChargeSourceType;
  sourceId: string;
  sourceRevision: number;
  amountVnd: number;
  state: ChargeState;
  settlementState: string;
  createdAt: string | null;
  updatedAt?: string | null;
  priceSnapshot?: PriceSnapshotItem[];
};

export type PaymentState = 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'IN_DOUBT';

export type Payment = {
  id: string;
  receiptId: string | null;
  transactionId: string;
  amountVnd: number;
  state: PaymentState;
  method: string;
  paidAt: string | null;
};

export type Receipt = {
  id: string;
  receiptNo: string;
  paymentId: string;
  chargeId: string;
  amountVnd: number;
  issuedAt: string | null;
};

export type RefundState = 'REQUESTED' | 'SUCCEEDED' | 'FAILED';

export type Refund = {
  id: string;
  chargeId: string;
  cancellationId?: string;
  reasonCode: string;
  amountVnd: number;
  state: RefundState;
  attempts?: Array<{
    transactionId: string;
    scenario: string;
    result: string;
    executedAt: string;
  }>;
  version?: number;
  updatedAt?: string;
};

export type ChargeDetail = {
  charge: Charge;
  latestPayment?: Payment;
  saga?: {
    id: string;
    state: string;
    fence?: number;
  };
  refundState?: string;
  receiptId?: string;
};

export type PaymentResult = {
  requestId: string;
  paymentId: string;
  state: PaymentState;
  statusUrl?: string;
};

export type StripeCheckoutSession = {
  sessionId: string;
  checkoutUrl: string;
  chargeId: string;
  amountVnd: number;
  currency: string;
};

export type StripeConfirmResult = PaymentResult & {
  chargeId?: string;
  sourceType?: ChargeSourceType;
  sourceId?: string;
};

export type AdminReportSummary = {
  receivedVnd: number;
  refundedVnd: number;
  asOf: string;
};

export type BillingListQuery = {
  state?: string;
  page?: number;
  limit?: number;
  from?: string;
  to?: string;
};
export type CreateRefundInput = {
  chargeId: string;
  sourceId: string;
  reasonCode: string;
  amountVnd: number;
};
export type ExecuteRefundInput = {
  transactionId: string;
  scenario: 'SUCCESS' | 'FAIL';
  expectedVersion: number;
};

export type BillingApi = {
  getPatientCharges(
    patientId: string,
    query?: Omit<BillingListQuery, 'from' | 'to'>,
    signal?: AbortSignal,
  ): Promise<{ items: Charge[]; total: number }>;

  getCharges(
    query?: BillingListQuery,
    signal?: AbortSignal,
  ): Promise<{ items: Charge[]; total: number }>;

  getCharge(chargeId: string, signal?: AbortSignal): Promise<ChargeDetail>;

  simulatePayment(
    input: { chargeId: string; transactionId: string },
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<PaymentResult>;

  createStripeCheckoutSession(
    input: { chargeId: string },
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<StripeCheckoutSession>;

  confirmStripePayment(
    input: { sessionId: string },
    signal?: AbortSignal,
  ): Promise<StripeConfirmResult>;

  counterPayment(
    input: {
      chargeId: string;
      transactionId: string;
      counterReference: string;
    },
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<PaymentResult>;

  getReceipt(receiptId: string, signal?: AbortSignal): Promise<Receipt>;

  createRefund(
    input: CreateRefundInput,
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<Refund>;

  executeRefund(
    refundId: string,
    input: ExecuteRefundInput,
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<Refund>;

  listRefunds(
    query?: BillingListQuery,
    signal?: AbortSignal,
  ): Promise<{ items: Refund[]; total: number }>;

  getRefund(refundId: string, signal?: AbortSignal): Promise<Refund>;

  getReportSummary(
    query: { from: string; to: string },
    signal?: AbortSignal,
  ): Promise<AdminReportSummary>;
};
