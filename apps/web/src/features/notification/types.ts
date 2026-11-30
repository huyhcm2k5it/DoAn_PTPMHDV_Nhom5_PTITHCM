export type UserNotification = {
  id: string;
  kind: string;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
};
export type NotificationList = { items: UserNotification[]; total: number };
export type NotificationApi = {
  list(
    query?: { page?: number; limit?: number; unreadOnly?: boolean },
    signal?: AbortSignal,
  ): Promise<NotificationList>;
  markRead(
    id: string,
    idempotencyKey: string,
    signal?: AbortSignal,
  ): Promise<{ notificationId: string; readAt: string }>;
};

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
