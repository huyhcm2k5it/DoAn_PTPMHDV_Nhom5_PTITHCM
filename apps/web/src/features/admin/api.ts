import type { GatewayTransport, WebSession } from '../../app/runtime';
export type Capability = {
  capability: string;
  scopeKey: string;
  enabled: boolean;
};
export type Staff = {
  id: string;
  phone: string;
  actorType: string;
  status: string;
  version: number;
  capabilities: Capability[];
};
export type Audit = {
  id: string;
  actorUserId: string | null;
  action: string;
  targetId: string | null;
  detail: unknown;
  correlationId: string;
  at: string;
};
export type Revenue = {
  receivedVnd: number;
  refundedVnd: number;
  asOf: string;
};
export type Page<T> = { items: T[]; total: number };
export const roleNames: Record<string, string> = {
  ADMIN: 'Quản trị',
  RECEPTION: 'Lễ tân',
  CASHIER: 'Thu ngân',
  PHARMACY: 'Dược sĩ',
  LAB_TECH: 'Kỹ thuật viên LAB',
  LAB_REVIEW: 'Duyệt kết quả LAB',
};
export const todayVN = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(),
  );
export const nextDay = (day: string) =>
  new Date(Date.parse(day + 'T00:00:00Z') + 86400000)
    .toISOString()
    .slice(0, 10);
export const money = (n: number) => n.toLocaleString('vi-VN') + ' ₫';
export function createAdminApi(
  transport: GatewayTransport,
  lease?: WebSession['lease'],
) {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    const response = await transport('/api/v1/admin/' + path, init);
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw Object.assign(
        new Error(body?.error?.message ?? 'Không tải được dữ liệu quản trị.'),
        {
          status: response.status,
          code: body?.error?.code,
          correlationId: body?.meta?.correlationId,
        },
      );
    if (!body || !Object.hasOwn(body, 'data'))
      throw new Error('Phản hồi quản trị không đúng định dạng.');
    return body.data;
  }
  return {
    staff: (page: number, departmentId: string, signal?: AbortSignal) =>
      request<Page<Staff>>(
        'staff?' +
          new URLSearchParams({
            page: String(page),
            limit: '20',
            ...(departmentId ? { departmentId } : {}),
          }),
        { signal },
      ),
    audit: (
      page: number,
      filter: { from: string; to: string; action: string; actorUserId: string },
      signal?: AbortSignal,
    ) =>
      request<Page<Audit>>(
        'audit?' +
          new URLSearchParams({
            page: String(page),
            limit: '20',
            from: filter.from,
            to: nextDay(filter.to),
            ...(filter.action ? { action: filter.action } : {}),
            ...(filter.actorUserId ? { actorUserId: filter.actorUserId } : {}),
          }),
        { signal },
      ),
    revenue: (from: string, to: string, signal?: AbortSignal) =>
      request<Revenue>(
        'reports/summary?' + new URLSearchParams({ from, to: nextDay(to) }),
        { signal },
      ),
    roles: async (staff: Staff, capabilities: Capability[], key: string) => {
      if (!lease)
        throw new Error(
          'Phiên chưa cung cấp quyền thay đổi phân quyền. Hãy đăng nhập lại.',
        );
      return request<{
        staffId: string;
        version: number;
        capabilities: Capability[];
      }>('staff/' + encodeURIComponent(staff.id) + '/roles', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
          'X-Authorization-Lease': await lease('IA-012'),
        },
        body: JSON.stringify({ expectedVersion: staff.version, capabilities }),
      });
    },
  };
}
export type AdminApi = ReturnType<typeof createAdminApi>;
