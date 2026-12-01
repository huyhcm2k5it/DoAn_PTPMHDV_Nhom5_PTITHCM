import type {
  CashierIntent,
  CashierOperationOptions,
} from './useCashierOperation';
import type {
  BillingApi,
  Charge,
  ChargeDetail,
  ExecuteRefundInput,
  Refund,
} from './types';

export const moneyVnd = (n: number) => `${n.toLocaleString('vi-VN')} đ`;
export const validMoney = (n: unknown): n is number =>
  Number.isSafeInteger(n) && (n as number) >= 0;
export const sourceNames: Record<string, string> = {
  APPOINTMENT: 'Phí khám',
  LAB_ORDER: 'Xét nghiệm',
  MED_HOLD: 'Thuốc',
};
export const chargeNames: Record<string, string> = {
  OPEN: 'Chưa thanh toán',
  PAID: 'Đã thu',
  VOID: 'Đã hủy khoản thu',
};
export const refundNames: Record<string, string> = {
  REQUESTED: 'Đã yêu cầu',
  SUCCEEDED: 'Đã hoàn tiền',
  FAILED: 'Hoàn tiền thất bại',
};
export type CounterInput = Parameters<BillingApi['counterPayment']>[0];

function validateCharge(detail: ChargeDetail, id: string) {
  const c = detail?.charge;
  if (
    !c ||
    c.id !== id ||
    !validMoney(c.amountVnd) ||
    !c.patientId ||
    !c.sourceId ||
    !Object.hasOwn(sourceNames, c.sourceType) ||
    !Object.hasOwn(chargeNames, c.state)
  )
    throw new Error('Dữ liệu khoản thu không hợp lệ. Vui lòng tải lại.');
  return `${c.id}:${c.patientId}:${c.sourceType}:${c.sourceId}:${c.amountVnd}`;
}

export function inspectCharge(
  detail: ChargeDetail,
  intent?: CashierIntent<CounterInput>,
) {
  const { charge, latestPayment: payment } = detail;
  if (charge.state === 'PAID') {
    if (intent && payment?.transactionId !== intent.payload.transactionId)
      throw new Error(
        'Khoản thu đã thanh toán nhưng chưa khớp giao dịch đang đối soát. Vui lòng kiểm tra lại.',
      );
    return 'succeeded';
  }
  if (charge.state === 'VOID') return 'blocked';
  if (
    ['REQUESTED', 'RESERVED', 'IN_DOUBT', 'SUCCEEDED'].includes(
      charge.settlementState,
    ) ||
    (payment && ['PENDING', 'IN_DOUBT', 'SUCCEEDED'].includes(payment.state))
  )
    return 'pending';
  if (payment?.state === 'FAILED') {
    if (!intent || payment.transactionId === intent.payload.transactionId)
      return 'failed';
    if (intent.accepted) return 'pending';
  }
  return 'ready';
}

export function chargeOperation(
  api: BillingApi,
  id: string,
  userId: string,
): CashierOperationOptions<ChargeDetail, CounterInput> {
  return {
    storageKey: `hqh:cashier:charge:${userId}:${id}`,
    load: (signal) => api.getCharge(id, signal),
    fingerprint: (detail) => validateCharge(detail, id),
    inspect: inspectCharge,
    validPayload: (p): p is CounterInput =>
      !!p &&
      typeof p === 'object' &&
      (p as CounterInput).chargeId === id &&
      typeof (p as CounterInput).transactionId === 'string' &&
      typeof (p as CounterInput).counterReference === 'string',
    send: async (input, key, signal) => {
      const result = await api.counterPayment(input, key, signal);
      if (
        !['PENDING', 'IN_DOUBT', 'SUCCEEDED', 'FAILED'].includes(result.state)
      )
        throw new Error('Chưa nhận được trạng thái thu tiền hợp lệ.');
      return { accepted: true, failed: result.state === 'FAILED' };
    },
  };
}

export function refundOperation(
  api: BillingApi,
  id: string,
  userId: string,
): CashierOperationOptions<Refund, ExecuteRefundInput> {
  return {
    storageKey: `hqh:cashier:refund:${userId}:${id}`,
    load: (signal) => api.getRefund(id, signal),
    fingerprint: (r) => {
      if (
        !r ||
        r.id !== id ||
        !r.chargeId ||
        !validMoney(r.amountVnd) ||
        !Object.hasOwn(refundNames, r.state) ||
        !Number.isSafeInteger(r.version) ||
        r.version! < 1
      )
        throw new Error('Dữ liệu khoản hoàn không hợp lệ. Vui lòng tải lại.');
      return `${r.id}:${r.chargeId}:${r.amountVnd}`;
    },
    inspect: (r, intent) => {
      if (r.state === 'SUCCEEDED') return 'succeeded';
      if (
        r.state === 'FAILED' &&
        (!intent ||
          r.attempts?.some(
            (a) => a.transactionId === intent.payload.transactionId,
          ))
      )
        return 'failed';
      return 'ready';
    },
    validPayload: (p): p is ExecuteRefundInput =>
      !!p &&
      typeof p === 'object' &&
      typeof (p as ExecuteRefundInput).transactionId === 'string' &&
      (p as ExecuteRefundInput).scenario === 'SUCCESS' &&
      Number.isSafeInteger((p as ExecuteRefundInput).expectedVersion),
    send: async (input, key, signal) => ({
      data: await api.executeRefund(id, input, key, signal),
    }),
  };
}

export function sourceTitle(c: Charge) {
  return `${sourceNames[c.sourceType] || 'Khoản thu'} · ${c.sourceId}`;
}
export function formatBillingDate(value?: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return 'Chưa có thông tin';
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(value));
}
