import { useEffect, useState } from 'react';
import {
  AdminPage,
  AdminPagination,
  adminDate,
} from '../../shared/ui/AdminPage';
import { ErrorPanel } from '../../shared/ui/ErrorPanel';
import { Loading } from '../../shared/ui/Loading';
import { isUuid } from './adminApi';
import type {
  AuditEvent,
  AuditQuery,
  IdentityAdminApi,
  Page,
} from './adminApi';

const detailLabels: Record<string, string> = {
  actorType: 'Loại tài khoản',
  purpose: 'Mục đích',
  via: 'Phương thức xác thực',
  failedAttempts: 'Số lần đăng nhập sai',
  locked: 'Khóa tài khoản',
  version: 'Phiên bản',
  capabilities: 'Quyền được ghi nhận',
  capability: 'Quyền',
  scopeKey: 'Phạm vi',
  enabled: 'Được cấp',
  before: 'Trước thay đổi',
  after: 'Sau thay đổi',
};
const detailValues: Record<string, Record<string, string>> = {
  actorType: { STAFF: 'Nhân viên', DOCTOR: 'Bác sĩ', PATIENT: 'Người bệnh' },
  purpose: { REGISTER: 'Đăng ký tài khoản', RESET: 'Khôi phục mật khẩu' },
  via: { OTP: 'Mã OTP', current_password: 'Mật khẩu hiện tại' },
  capability: {
    ADMIN: 'Quản trị hệ thống',
    RECEPTION: 'Tiếp nhận',
    CASHIER: 'Thu ngân',
    LAB_TECH: 'Kỹ thuật viên xét nghiệm',
    LAB_REVIEW: 'Duyệt kết quả xét nghiệm',
    PHARMACY: 'Quầy dược',
  },
  scopeKey: { GLOBAL: 'Toàn hệ thống' },
};
function detailLabel(key: string) {
  return Object.hasOwn(detailLabels, key)
    ? detailLabels[key]
    : key
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .replace(/[_-]+/g, ' ')
        .replace(/^./, (c) => c.toUpperCase());
}
function AuditDetail({
  value,
  field = '',
}: {
  value: unknown;
  field?: string;
}) {
  if (value == null || value === '')
    return <span className="ha-muted">Chưa cung cấp</span>;
  if (Array.isArray(value))
    return value.length ? (
      <ul className="ha-audit-items">
        {value.map((item, index) => (
          <li key={index}>
            <AuditDetail value={item} field={field} />
          </li>
        ))}
      </ul>
    ) : (
      <span className="ha-muted">Không có mục nào</span>
    );
  if (typeof value === 'object') {
    const entries = Object.entries(value);
    return entries.length ? (
      <dl className="ha-audit-fields">
        {entries.map(([key, item]) => (
          <div
            key={key}
            className={
              item && typeof item === 'object' ? 'ha-audit-group' : undefined
            }
          >
            <dt>{detailLabel(key)}</dt>
            <dd>
              <AuditDetail value={item} field={key} />
            </dd>
          </div>
        ))}
      </dl>
    ) : (
      <p className="ha-muted">Không có thông tin bổ sung.</p>
    );
  }
  if (typeof value === 'boolean') return <span>{value ? 'Có' : 'Không'}</span>;
  const labels = Object.hasOwn(detailValues, field)
    ? detailValues[field]
    : undefined;
  return (
    <span>
      {typeof value === 'string' && labels && Object.hasOwn(labels, value)
        ? labels[value]
        : String(value)}
    </span>
  );
}

export function AuditPage({ api }: { api: IdentityAdminApi }) {
  const [form, setForm] = useState({
    from: '',
    to: '',
    actorUserId: '',
    action: '',
  });
  const [query, setQuery] = useState<AuditQuery>({ page: 1, limit: 20 });
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Page<AuditEvent>>();
  const [error, setError] = useState<unknown>();
  const valid =
    (!form.from || !form.to || form.from < form.to) &&
    (!form.actorUserId.trim() || isUuid(form.actorUserId.trim()));
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setError(undefined);
    api.listAudit(query, controller.signal).then(
      (value) => {
        if (controller.signal.aborted) return;
        const lastPage = Math.max(1, Math.ceil(value.total / query.limit));
        if (query.page > lastPage) {
          setQuery((previous) => ({ ...previous, page: lastPage }));
          return;
        }
        setData(value);
      },
      (failure) => {
        if (!controller.signal.aborted) setError(failure);
      },
    );
    return () => controller.abort();
  }, [api, query, revision]);
  return (
    <AdminPage
      title="Nhật ký kiểm toán"
      description="Theo dõi các thao tác xác thực và phân quyền từ Identity."
    >
      <section className="ha-card">
        <h2>Nhật ký kiểm toán · Identity</h2>
        <p className="ha-notice">
          Nhật ký xác thực và phân quyền từ Identity. Chưa bao gồm thay đổi giá
          hoặc kết quả xét nghiệm từ các dịch vụ khác.
        </p>
        <form
          className="ha-toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            if (!valid) return;
            setQuery({
              ...form,
              actorUserId: form.actorUserId.trim(),
              action: form.action.trim(),
              page: 1,
              limit: 20,
            });
          }}
        >
          <label>
            Từ ngày
            <input
              type="date"
              value={form.from}
              onChange={(e) => setForm({ ...form, from: e.target.value })}
            />
          </label>
          <label>
            Đến trước ngày
            <input
              type="date"
              value={form.to}
              onChange={(e) => setForm({ ...form, to: e.target.value })}
            />
          </label>
          <label>
            Mã người thực hiện
            <input
              value={form.actorUserId}
              onChange={(e) =>
                setForm({ ...form, actorUserId: e.target.value })
              }
            />
          </label>
          <label>
            Hành động
            <input
              maxLength={100}
              value={form.action}
              onChange={(e) => setForm({ ...form, action: e.target.value })}
            />
          </label>
          <button type="submit" disabled={!valid}>
            Tra cứu nhật ký
          </button>
          <button type="button" onClick={() => setRevision((n) => n + 1)}>
            Tải lại
          </button>
        </form>
        <p className="ha-muted">
          Thời gian theo giờ Việt Nam. Ngày kết thúc không thuộc khoảng tra cứu.
        </p>
        {!valid && (
          <p role="alert">
            Ngày kết thúc phải sau ngày bắt đầu; mã người thực hiện phải là UUID
            hợp lệ.
          </p>
        )}
        {error ? (
          <ErrorPanel error={error} onRetry={() => setRevision((n) => n + 1)} />
        ) : !data ? (
          <Loading label="Đang tải nhật ký" />
        ) : (
          <>
            {!data.items.length ? (
              <p>Không có nhật ký phù hợp.</p>
            ) : (
              <div className="ha-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Thời điểm</th>
                      <th scope="col">Người thực hiện</th>
                      <th scope="col">Hành động</th>
                      <th scope="col">Đối tượng</th>
                      <th scope="col">Chi tiết</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => (
                      <tr key={item.id}>
                        <td>{adminDate(item.at)}</td>
                        <td className="ha-id">
                          {item.actorUserId ?? 'Không có mã người thực hiện'}
                        </td>
                        <td>{item.action}</td>
                        <td className="ha-id">{item.targetId ?? '—'}</td>
                        <td>
                          <details className="ha-audit-detail">
                            <summary>Xem chi tiết</summary>
                            <div className="ha-audit-body">
                              <AuditDetail value={item.detail} />
                              <p className="ha-id">
                                Mã tra cứu: {item.correlationId}
                              </p>
                            </div>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <AdminPagination
              page={query.page}
              total={data.total}
              busy={false}
              onChange={(page) => setQuery({ ...query, page })}
            />
          </>
        )}
      </section>
    </AdminPage>
  );
}
