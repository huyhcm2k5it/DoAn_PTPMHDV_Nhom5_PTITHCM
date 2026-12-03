import type { GatewayTransport } from '../../app/runtime';

export const staffCapabilities = [
  'ADMIN',
  'RECEPTION',
  'CASHIER',
  'LAB_TECH',
  'LAB_REVIEW',
  'PHARMACY',
] as const;
export type CapabilityAssignment = {
  capability: string;
  scopeKey: string;
  enabled: boolean;
};
export type StaffAccount = {
  id: string;
  phone: string;
  actorType: 'STAFF';
  status: string;
  version: number;
  capabilities: CapabilityAssignment[];
};
export type RoleUpdate = {
  expectedVersion: number;
  capabilities: CapabilityAssignment[];
};
export type AuditEvent = {
  id: string;
  actorUserId: string | null;
  action: string;
  targetId: string | null;
  detail: Record<string, unknown>;
  correlationId: string;
  at: string;
};
export type Page<T> = { items: T[]; total: number };
export type AuditQuery = {
  page: number;
  limit: number;
  from?: string;
  to?: string;
  actorUserId?: string;
  action?: string;
};

const object = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === 'object' && !Array.isArray(x);
const assignments = (x: unknown): x is CapabilityAssignment[] =>
  Array.isArray(x) &&
  x.every(
    (c) =>
      object(c) &&
      typeof c.capability === 'string' &&
      typeof c.scopeKey === 'string' &&
      typeof c.enabled === 'boolean',
  );
const version = (x: unknown) => Number.isSafeInteger(x) && (x as number) >= 0;
const invalid = () =>
  Object.assign(
    new Error('Máy chủ trả dữ liệu quản trị không đúng định dạng.'),
    { status: 502, code: 'INVALID_RESPONSE' },
  );
export const isUuid = (s: string) =>
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export function createIdentityAdminApi(
  transport: GatewayTransport,
  lease?: (action: string) => Promise<string>,
) {
  async function request(url: string, init: RequestInit) {
    const response = await transport(url, init);
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw Object.assign(
        new Error(
          body?.error?.message ?? 'Không thực hiện được thao tác quản trị.',
        ),
        {
          status: response.status,
          code: body?.error?.code,
          correlationId: body?.meta?.correlationId ?? body?.correlationId,
        },
      );
    if (!object(body) || !object(body.data)) throw invalid();
    return body.data;
  }
  function page<T>(
    data: Record<string, unknown>,
    valid: (item: unknown) => boolean,
  ): Page<T> {
    if (
      !Array.isArray(data.items) ||
      !version(data.total) ||
      !data.items.every(valid)
    )
      throw invalid();
    return data as unknown as Page<T>;
  }
  return {
    async listStaff(
      query: { page: number; limit: number; departmentId?: string },
      signal?: AbortSignal,
    ) {
      const params = new URLSearchParams({
        page: String(query.page),
        limit: String(query.limit),
      });
      if (query.departmentId) params.set('departmentId', query.departmentId);
      return page<StaffAccount>(
        await request('/api/v1/admin/staff?' + params, { signal }),
        (x) =>
          object(x) &&
          typeof x.id === 'string' &&
          isUuid(x.id) &&
          typeof x.phone === 'string' &&
          x.actorType === 'STAFF' &&
          typeof x.status === 'string' &&
          version(x.version) &&
          assignments(x.capabilities),
      );
    },
    async updateRoles(
      staffId: string,
      input: RoleUpdate,
      key: string,
      signal?: AbortSignal,
    ) {
      let authorizationLease: string;
      try {
        authorizationLease = (await lease?.('IA-012'))?.trim() ?? '';
        if (!authorizationLease)
          throw new Error(
            'Không lấy được quyền cập nhật. Vui lòng thử lại hoặc đăng nhập lại.',
          );
      } catch (error) {
        throw Object.assign(
          error instanceof Error
            ? error
            : new Error('Không lấy được quyền cập nhật.'),
          { requestNotSent: true },
        );
      }
      const data = await request(
        `/api/v1/admin/staff/${encodeURIComponent(staffId)}/roles`,
        {
          method: 'PUT',
          signal,
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': key,
            'X-Authorization-Lease': authorizationLease,
          },
          body: JSON.stringify(input),
        },
      );
      if (
        data.staffId !== staffId ||
        !version(data.version) ||
        (data.version as number) <= input.expectedVersion ||
        !assignments(data.capabilities)
      )
        throw invalid();
      return data as {
        staffId: string;
        version: number;
        capabilities: CapabilityAssignment[];
      };
    },
    async listAudit(query: AuditQuery, signal?: AbortSignal) {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query))
        if (value != null && value !== '') params.set(key, String(value));
      return page<AuditEvent>(
        await request('/api/v1/admin/audit?' + params, { signal }),
        (x) =>
          object(x) &&
          typeof x.id === 'string' &&
          (x.actorUserId === null || typeof x.actorUserId === 'string') &&
          typeof x.action === 'string' &&
          (x.targetId === null || typeof x.targetId === 'string') &&
          object(x.detail) &&
          typeof x.correlationId === 'string' &&
          typeof x.at === 'string' &&
          Number.isFinite(Date.parse(x.at)),
      );
    },
  };
}
export type IdentityAdminApi = ReturnType<typeof createIdentityAdminApi>;
