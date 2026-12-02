import type { GatewayTransport } from '../../app/runtime';
import type {
  AdminReportSummary,
  BillingApi,
  Charge,
  ChargeDetail,
  PaymentResult,
  Receipt,
  Refund,
  StripeCheckoutSession,
  StripeConfirmResult,
} from './types';

export function createBillingApi(
  transport: GatewayTransport,
  lease?: (action: string) => Promise<string>,
): BillingApi {
  async function request<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await transport(url, init);
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(
        body?.error?.message ?? 'Không thực hiện được thao tác viện phí.',
      ) as Error & { status: number; code?: string; correlationId?: string };
      error.status = response.status;
      error.code = body?.error?.code;
      error.correlationId = body?.correlationId ?? body?.meta?.correlationId;
      throw error;
    }
    if (!body || !Object.hasOwn(body, 'data')) {
      const error = new Error(
        'Máy chủ trả dữ liệu không đúng hợp đồng.',
      ) as Error & {
        status: number;
        code: string;
      };
      error.status = 502;
      error.code = 'INVALID_RESPONSE';
      throw error;
    }
    return body.data as T;
  }

  async function mutationHeaders(action: string, key?: string) {
    const headers = new Headers({
      'Content-Type': 'application/json',
    });
    if (key) headers.set('Idempotency-Key', key);
    let token: string;
    try {
      if (!lease)
        throw new Error(
          'Chưa có phiên cấp quyền cho thao tác viện phí. Vui lòng đăng nhập lại.',
        );
      token = await lease(action);
      if (!token?.trim())
        throw new Error('Chưa lấy được quyền thực hiện thao tác viện phí.');
    } catch (error) {
      throw Object.assign(
        new Error(
          error instanceof Error
            ? error.message
            : 'Chưa lấy được quyền thực hiện thao tác viện phí.',
        ),
        {
          status: (error as { status?: number })?.status,
          requestNotSent: true,
        },
      );
    }
    headers.set('X-Authorization-Lease', token);
    return headers;
  }

  return {
    async getPatientCharges(patientId, query, signal) {
      const params = new URLSearchParams();
      if (query?.state) params.set('state', query.state);
      if (query?.page) params.set('page', String(query.page));
      if (query?.limit) params.set('limit', String(query.limit));
      const qs = params.toString();
      const url = `/api/v1/patients/${encodeURIComponent(patientId)}/charges${qs ? `?${qs}` : ''}`;
      return request<{ items: Charge[]; total: number }>(url, { signal });
    },

    async getCharges(query, signal) {
      const params = new URLSearchParams();
      if (query?.state) params.set('state', query.state);
      if (query?.page) params.set('page', String(query.page));
      if (query?.limit) params.set('limit', String(query.limit));
      if (query?.from) params.set('from', query.from);
      if (query?.to) params.set('to', query.to);
      const qs = params.toString();
      const url = `/api/v1/charges${qs ? `?${qs}` : ''}`;
      return request<{ items: Charge[]; total: number }>(url, { signal });
    },

    async getCharge(chargeId, signal) {
      return request<ChargeDetail>(
        `/api/v1/charges/${encodeURIComponent(chargeId)}`,
        { signal },
      );
    },

    async simulatePayment(input, idempotencyKey, signal) {
      return request<PaymentResult>('/api/v1/payments/simulate', {
        method: 'POST',
        signal,
        headers: await mutationHeaders('BI-004', idempotencyKey),
        body: JSON.stringify(input),
      });
    },

    async createStripeCheckoutSession(input, idempotencyKey, signal) {
      return request<StripeCheckoutSession>(
        '/api/v1/payments/stripe/checkout-session',
        {
          method: 'POST',
          signal,
          headers: await mutationHeaders('BI-004', idempotencyKey),
          body: JSON.stringify(input),
        },
      );
    },

    async confirmStripePayment(input, signal) {
      return request<StripeConfirmResult>('/api/v1/payments/stripe/confirm', {
        method: 'POST',
        signal,
        headers: await mutationHeaders('BI-004'),
        body: JSON.stringify(input),
      });
    },

    async counterPayment(input, idempotencyKey, signal) {
      return request<PaymentResult>('/api/v1/payments/counter', {
        method: 'POST',
        signal,
        headers: await mutationHeaders('BI-005', idempotencyKey),
        body: JSON.stringify(input),
      });
    },

    async getReceipt(receiptId, signal) {
      const result = await request<{ receipt: Receipt }>(
        `/api/v1/receipts/${encodeURIComponent(receiptId)}`,
        { signal },
      );
      return result.receipt;
    },

    async createRefund(input, idempotencyKey, signal) {
      const result = await request<{ refund: Refund }>('/api/v1/refunds', {
        method: 'POST',
        signal,
        headers: await mutationHeaders('BI-007', idempotencyKey),
        body: JSON.stringify(input),
      });
      return result.refund;
    },

    async executeRefund(refundId, input, idempotencyKey, signal) {
      const result = await request<{ refund: Refund }>(
        `/api/v1/refunds/${encodeURIComponent(refundId)}/execute`,
        {
          method: 'POST',
          signal,
          headers: await mutationHeaders('BI-008', idempotencyKey),
          body: JSON.stringify(input),
        },
      );
      return result.refund;
    },

    async listRefunds(query, signal) {
      const params = new URLSearchParams();
      if (query?.state) params.set('state', query.state);
      if (query?.page) params.set('page', String(query.page));
      if (query?.limit) params.set('limit', String(query.limit));
      if (query?.from) params.set('from', query.from);
      if (query?.to) params.set('to', query.to);
      const qs = params.toString();
      const url = `/api/v1/refunds${qs ? `?${qs}` : ''}`;
      return request<{ items: Refund[]; total: number }>(url, { signal });
    },

    async getRefund(refundId, signal) {
      const result = await request<{ refund: Refund }>(
        `/api/v1/refunds/${encodeURIComponent(refundId)}`,
        { signal },
      );
      return result.refund;
    },

    async getReportSummary(query, signal) {
      const data = await request<AdminReportSummary>(
        '/api/v1/admin/reports/summary?' + new URLSearchParams(query),
        { signal },
      );
      if (
        !data ||
        ![data.receivedVnd, data.refundedVnd].every(
          (n) => Number.isSafeInteger(n) && n >= 0,
        ) ||
        typeof data.asOf !== 'string' ||
        !Number.isFinite(Date.parse(data.asOf))
      ) {
        throw Object.assign(
          new Error('Số liệu viện phí không đúng định dạng.'),
          { status: 502, code: 'INVALID_RESPONSE' },
        );
      }
      return data;
    },
  };
}
