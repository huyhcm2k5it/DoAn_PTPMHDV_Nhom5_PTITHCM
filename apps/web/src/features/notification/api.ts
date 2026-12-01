import type { GatewayTransport } from '../../app/runtime';
import {
  isUuid,
  type NotificationApi,
  type NotificationList,
  type UserNotification,
} from './types';

function timestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}
function validNotification(value: unknown): value is UserNotification {
  if (!value || typeof value !== 'object') return false;
  const item = value as UserNotification;
  return (
    isUuid(item.id) &&
    typeof item.kind === 'string' &&
    typeof item.title === 'string' &&
    typeof item.body === 'string' &&
    !!item.payload &&
    typeof item.payload === 'object' &&
    !Array.isArray(item.payload) &&
    timestamp(item.createdAt) &&
    (item.readAt === null || timestamp(item.readAt))
  );
}
function invalidResponse(): never {
  throw Object.assign(
    new Error('Dữ liệu thông báo chưa đúng định dạng. Vui lòng tải lại.'),
    { status: 502, code: 'INVALID_RESPONSE' },
  );
}

export function createNotificationApi(
  transport: GatewayTransport,
): NotificationApi {
  async function request(url: string, init: RequestInit) {
    const response = await transport(url, init);
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw Object.assign(
        new Error(
          body?.error?.message || 'Chưa thể thực hiện thao tác thông báo.',
        ),
        {
          status: response.status,
          code: body?.error?.code,
          correlationId: body?.meta?.correlationId ?? body?.correlationId,
        },
      );
    if (!body || !Object.hasOwn(body, 'data')) invalidResponse();
    return body.data;
  }
  return {
    async list(query = {}, signal) {
      const params = new URLSearchParams();
      if (query.page !== undefined) params.set('page', String(query.page));
      if (query.limit !== undefined) params.set('limit', String(query.limit));
      if (query.unreadOnly !== undefined)
        params.set('unreadOnly', String(query.unreadOnly));
      const data: NotificationList = await request(
        `/api/v1/notifications${params.size ? `?${params}` : ''}`,
        { signal },
      );
      if (
        !data ||
        !Array.isArray(data.items) ||
        !data.items.every(validNotification) ||
        !Number.isSafeInteger(data.total) ||
        data.total < data.items.length ||
        new Set(data.items.map((item) => item.id)).size !== data.items.length
      )
        invalidResponse();
      return data;
    },
    async markRead(id, idempotencyKey, signal) {
      const data = await request(
        `/api/v1/notifications/${encodeURIComponent(id)}/read`,
        {
          method: 'PATCH',
          signal,
          headers: { 'Idempotency-Key': idempotencyKey },
        },
      );
      if (data?.notificationId !== id || !timestamp(data.readAt))
        invalidResponse();
      return data;
    },
  };
}
