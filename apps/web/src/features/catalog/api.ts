import type {
  CatalogApi,
  Department,
  Doctor,
  MedicalService,
  Medicine,
  LabTest,
  PriceResult,
} from './types';
// Inject Hưng's shared transport here. The feature never stores tokens or grants permissions.
export type Transport = (url: string, init?: RequestInit) => Promise<Response>;
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public correlationId?: string,
  ) {
    super(message);
  }
}
export function createCatalogApi(
  transport: Transport,
  options: {
    authorizationLease?: (action: string) => Promise<string>;
  } = {},
): CatalogApi {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const res = await transport(`/api/v1/${path}`, init);
    const body = await res.json().catch(() => null);
    if (!res.ok)
      throw new ApiError(
        res.status,
        body?.error?.code ??
          (res.status === 401
            ? 'UNAUTHENTICATED'
            : res.status === 403
              ? 'FORBIDDEN'
              : res.status >= 500
                ? 'SERVICE_UNAVAILABLE'
                : 'INVALID_RESPONSE'),
        body?.error?.message ?? 'Không đọc được phản hồi máy chủ',
        body?.meta?.correlationId ??
          body?.correlationId ??
          res.headers?.get('X-Correlation-ID') ??
          undefined,
      );
    if (!body || !Object.hasOwn(body, 'data'))
      throw new ApiError(
        502,
        'INVALID_RESPONSE',
        'Máy chủ trả dữ liệu không đúng hợp đồng',
      );
    return body.data as T;
  }
  return {
    priceHistory: (query, signal) =>
      request(
        `prices?${new URLSearchParams({
          ...(query.itemType && { itemType: query.itemType }),
          ...(query.itemId && { itemId: query.itemId }),
          page: String(query.page),
          limit: String(query.limit),
        })}`,
        { signal, cache: 'no-store' },
      ),
    departments: async (signal) =>
      (await request<{ items: Department[] }>('departments', { signal })).items,
    doctors: (departmentId, page, signal) =>
      request<{ items: Doctor[]; total: number }>(
        `doctors?${new URLSearchParams({ ...(departmentId && { departmentId }), page: String(page), limit: '20' })}`,
        { signal },
      ),
    services: async (departmentId, signal) =>
      (
        await request<{ items: MedicalService[] }>(
          `medical-services${departmentId ? `?${new URLSearchParams({ departmentId })}` : ''}`,
          { signal },
        )
      ).items,
    medicines: (q, signal) =>
      request<Medicine[]>(
        `catalog/medicines?${new URLSearchParams({ q, status: 'ACTIVE' })}`,
        { signal },
      ),
    labTests: (q, signal) =>
      request<LabTest[]>(
        `catalog/lab-tests?${new URLSearchParams({ q, status: 'ACTIVE' })}`,
        { signal },
      ),
    createPrice: async (input, key) => {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      };
      if (options.authorizationLease)
        headers['X-Authorization-Lease'] =
          await options.authorizationLease('CA-004');
      return request<PriceResult>('prices', {
        method: 'POST',
        headers,
        body: JSON.stringify(input),
      });
    },
  };
}
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const friendly: Record<string, string> = {
      UNAUTHENTICATED: 'Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.',
      FORBIDDEN: 'Tài khoản hoặc quyền hiện tại không cho phép thao tác này.',
      OVERLAPPING_PRICE_PERIOD:
        'Khoảng thời gian này trùng một phiên bản giá. Hãy kiểm tra lại khoảng hiệu lực.',
      PRICE_VERSION_CONFLICT:
        'Phiên bản giá đã thay đổi hoặc không còn bao phủ ngày đã chọn. Hãy tải lại lịch sử và chọn lại phiên bản.',
      IDEMPOTENCY_CONFLICT:
        'Mã yêu cầu đã gắn với một nội dung khác. Hãy kiểm tra lại thao tác.',
      SERVICE_UNAVAILABLE: 'Dịch vụ tạm thời chưa sẵn sàng. Hãy thử lại.',
    };
    return `${friendly[error.code] ?? error.message}${error.correlationId ? ` (Mã tra cứu: ${error.correlationId})` : ''}`;
  }
  return 'Không kết nối được máy chủ. Hãy kiểm tra mạng và thử lại.';
}
