import { useEffect, useRef, useState } from 'react';
import type { CatalogApi, Department } from '../catalog/types';
import type { AdminApi, Audit, Capability, Page, Revenue, Staff } from './api';
import { money, roleNames, todayVN } from './api';
import { ErrorPanel } from '../../shared/ui/ErrorPanel';
import { Loading } from '../../shared/ui/Loading';
import { EmptyState } from '../../shared/ui/EmptyState';

function Pagination({
  page,
  total,
  busy,
  onChange,
}: {
  page: number;
  total: number;
  busy: boolean;
  onChange: (n: number) => void;
}) {
  return (
    <nav className="admin-pagination" aria-label="Phân trang">
      <span>
        {total
          ? `${(page - 1) * 20 + 1}–${Math.min(page * 20, total)} / ${total}`
          : '0 bản ghi'}
      </span>
      <div>
        <button
          className="button button-secondary"
          disabled={busy || page <= 1}
          onClick={() => onChange(page - 1)}
        >
          Trước
        </button>
        <span>
          Trang {page}/{Math.max(1, Math.ceil(total / 20))}
        </span>
        <button
          className="button button-secondary"
          disabled={busy || page * 20 >= total}
          onClick={() => onChange(page + 1)}
        >
          Sau
        </button>
      </div>
    </nav>
  );
}
function RolesEditor({
  api,
  staff,
  departments,
  onClose,
  onSaved,
}: {
  api: AdminApi;
  staff: Staff;
  departments: Department[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Capability[]>(
    staff.capabilities.map((x) => ({ ...x })),
  );
  const [newRole, setNewRole] = useState('RECEPTION');
  const [newScope, setNewScope] = useState('GLOBAL');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const lock = useRef(false);
  const intent = useRef<{ signature: string; key: string } | undefined>(
    undefined,
  );
  const changes = draft.filter(
    (row) =>
      staff.capabilities.find(
        (x) => x.capability === row.capability && x.scopeKey === row.scopeKey,
      )?.enabled !== row.enabled,
  );
  const scopeLabel = (key: string) =>
    key === 'GLOBAL'
      ? 'Toàn cơ sở'
      : (departments.find((x) => x.id === key)?.name ?? key);
  const conflict = (error as { status?: number })?.status === 409;
  async function save() {
    if (lock.current || !changes.length || conflict) return;
    lock.current = true;
    setBusy(true);
    setError(undefined);
    const signature = JSON.stringify(changes);
    if (intent.current?.signature !== signature)
      intent.current = { signature, key: crypto.randomUUID() };
    try {
      await api.roles(staff, changes, intent.current.key);
      onSaved();
    } catch (caught) {
      setError(caught);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section
      className="state-card admin-editor"
      aria-label="Chỉnh sửa quyền nhân viên"
    >
      <header className="page-heading">
        <div>
          <h2>Phân quyền · {staff.phone}</h2>
          <p>
            Chỉ các quyền có thay đổi được lưu. Nhân viên cần đăng nhập lại sau
            khi quyền thay đổi.
          </p>
        </div>
        <button
          className="button button-secondary"
          onClick={onClose}
          disabled={busy}
        >
          Đóng
        </button>
      </header>
      <fieldset disabled={busy || confirm || conflict}>
        <legend>Quyền và phạm vi</legend>
        {draft.map((row, index) => (
          <label className="admin-role-row" key={row.capability + row.scopeKey}>
            <input
              type="checkbox"
              checked={row.enabled}
              onChange={(e) =>
                setDraft((rows) =>
                  rows.map((x, i) =>
                    i === index ? { ...x, enabled: e.target.checked } : x,
                  ),
                )
              }
            />
            <span>{roleNames[row.capability] ?? row.capability}</span>
            <small>{scopeLabel(row.scopeKey)}</small>
          </label>
        ))}
        <div className="admin-add-role">
          <label>
            Thêm quyền
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value)}
            >
              {Object.entries(roleNames).map(([value, label]) => (
                <option value={value} key={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Phạm vi
            <select
              value={newScope}
              onChange={(e) => setNewScope(e.target.value)}
            >
              <option value="GLOBAL">Toàn cơ sở</option>
              {departments.map((d) => (
                <option value={d.id} key={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            className="button button-secondary"
            onClick={() =>
              setDraft((rows) =>
                rows.some(
                  (x) => x.capability === newRole && x.scopeKey === newScope,
                )
                  ? rows.map((x) =>
                      x.capability === newRole && x.scopeKey === newScope
                        ? { ...x, enabled: true }
                        : x,
                    )
                  : [
                      ...rows,
                      {
                        capability: newRole,
                        scopeKey: newScope,
                        enabled: true,
                      },
                    ],
              )
            }
          >
            Thêm vào bản sửa
          </button>
        </div>
      </fieldset>
      {confirm && (
        <div
          className="admin-confirm"
          role="region"
          aria-label="Xem lại thay đổi quyền"
        >
          <h3>Xác nhận thay đổi cho {staff.phone}</h3>
          <ul>
            {changes.map((x) => (
              <li key={x.capability + x.scopeKey}>
                {x.enabled ? 'Cấp' : 'Thu hồi'}{' '}
                {roleNames[x.capability] ?? x.capability} ·{' '}
                {scopeLabel(x.scopeKey)}
              </li>
            ))}
          </ul>
          <p>
            Quyền có hiệu lực sau khi máy chủ xác nhận. Hệ thống sẽ chặn thu hồi
            quản trị viên cuối cùng.
          </p>
        </div>
      )}
      {error != null && <ErrorPanel error={error} />}
      {conflict && (
        <p role="alert">
          Không lưu tiếp trên dữ liệu cũ. Đóng bản sửa, làm mới danh sách và mở
          lại nhân viên để kiểm tra quyền hiện tại.
        </p>
      )}
      <div className="admin-actions">
        {confirm ? (
          <>
            <button
              className="button button-secondary"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              Quay lại chỉnh sửa
            </button>
            <button
              className="button button-primary"
              disabled={busy || conflict}
              onClick={save}
            >
              {busy ? 'Đang lưu…' : 'Xác nhận lưu quyền'}
            </button>
          </>
        ) : (
          <button
            className="button button-primary"
            disabled={!changes.length || busy || conflict}
            onClick={() => setConfirm(true)}
          >
            Xem lại {changes.length} thay đổi
          </button>
        )}
      </div>
    </section>
  );
}
export function AdminStaff({
  api,
  catalog,
}: {
  api: AdminApi;
  catalog: CatalogApi;
}) {
  const [page, setPage] = useState(1),
    [department, setDepartment] = useState(''),
    [revision, setRevision] = useState(0);
  const [data, setData] = useState<Page<Staff>>(),
    [error, setError] = useState<unknown>();
  const [departments, setDepartments] = useState<Department[]>([]),
    [catalogError, setCatalogError] = useState<unknown>();
  const [selected, setSelected] = useState<Staff>(),
    [notice, setNotice] = useState('');
  useEffect(() => {
    const c = new AbortController();
    setCatalogError(undefined);
    catalog.departments(c.signal).then(
      (x) => {
        if (!c.signal.aborted) setDepartments(x);
      },
      (e) => {
        if (!c.signal.aborted) setCatalogError(e);
      },
    );
    return () => c.abort();
  }, [catalog, revision]);
  useEffect(() => {
    const c = new AbortController();
    setData(undefined);
    setError(undefined);
    api.staff(page, department, c.signal).then(
      (x) => {
        if (!c.signal.aborted) {
          if (page > 1 && !x.items.length)
            setPage(Math.max(1, Math.ceil(x.total / 20)));
          else setData(x);
        }
      },
      (e) => {
        if (!c.signal.aborted) setError(e);
      },
    );
    return () => c.abort();
  }, [api, page, department, revision]);
  const reload = () => {
    setSelected(undefined);
    setRevision((x) => x + 1);
  };
  return (
    <section className="page-content quan-workflow admin-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">QUẢN TRỊ NHÂN SỰ</p>
          <h1>Nhân viên & phân quyền</h1>
          <p>Tài khoản nhân viên theo vai trò và phạm vi công tác.</p>
        </div>
        <button
          className="button button-secondary"
          onClick={reload}
          disabled={Boolean(selected)}
        >
          Làm mới
        </button>
      </header>
      {notice && (
        <p className="state-card" role="status">
          {notice}
        </p>
      )}
      {selected ? (
        <RolesEditor
          key={selected.id + ':' + selected.version}
          api={api}
          staff={selected}
          departments={departments}
          onClose={() => setSelected(undefined)}
          onSaved={() => {
            setNotice('Đã cập nhật quyền nhân viên.');
            reload();
          }}
        />
      ) : (
        <>
          <div className="admin-filter state-card">
            <label>
              Khoa / phạm vi
              <select
                value={department}
                onChange={(e) => {
                  setDepartment(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Tất cả nhân viên</option>
                {departments.map((d) => (
                  <option value={d.id} key={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <p className="field-hint">
              Tài khoản bác sĩ được quản lý riêng; danh sách này gồm tài khoản
              STAFF.
            </p>
          </div>
          {catalogError != null && (
            <ErrorPanel error={catalogError} onRetry={reload} />
          )}
          {error ? (
            <ErrorPanel error={error} onRetry={reload} />
          ) : !data ? (
            <Loading label="Đang tải nhân viên" />
          ) : !data.items.length ? (
            <EmptyState title="Không có nhân viên trong phạm vi này" />
          ) : (
            <div className="admin-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Tài khoản</th>
                    <th>Trạng thái</th>
                    <th>Quyền đang có</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((staff) => (
                    <tr key={staff.id}>
                      <th scope="row">
                        {staff.phone}
                        <small className="admin-id">{staff.id}</small>
                      </th>
                      <td>
                        {staff.status === 'ACTIVE'
                          ? 'Đang hoạt động'
                          : staff.status === 'LOCKED'
                            ? 'Đã khóa'
                            : staff.status}
                      </td>
                      <td>
                        <div className="admin-capabilities">
                          {staff.capabilities
                            .filter((x) => x.enabled)
                            .map((x) => (
                              <span
                                key={x.capability + x.scopeKey}
                                className="status-pill"
                              >
                                {roleNames[x.capability] ?? x.capability} ·{' '}
                                {x.scopeKey === 'GLOBAL'
                                  ? 'Toàn cơ sở'
                                  : (departments.find(
                                      (d) => d.id === x.scopeKey,
                                    )?.name ?? x.scopeKey)}
                              </span>
                            ))}
                          {!staff.capabilities.some((x) => x.enabled) &&
                            'Chưa có quyền'}
                        </div>
                      </td>
                      <td>
                        <button
                          className="button button-secondary"
                          onClick={() => {
                            setSelected(staff);
                            setNotice('');
                          }}
                          aria-label={'Phân quyền ' + staff.phone}
                        >
                          Phân quyền
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <Pagination
            page={page}
            total={data?.total ?? 0}
            busy={!data}
            onChange={setPage}
          />
        </>
      )}
    </section>
  );
}
const actionNames: Record<string, string> = {
  STAFF_ROLES_CHANGED: 'Thay đổi quyền nhân viên',
  LOGIN_SUCCESS: 'Đăng nhập thành công',
  LOGIN_FAILED: 'Đăng nhập thất bại',
  PASSWORD_CHANGED: 'Đổi mật khẩu',
};
export function AdminAudit({ api }: { api: AdminApi }) {
  const initial = {
    from: todayVN(),
    to: todayVN(),
    action: '',
    actorUserId: '',
  };
  const [draft, setDraft] = useState(initial),
    [filter, setFilter] = useState(initial),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0);
  const [data, setData] = useState<Page<Audit>>(),
    [error, setError] = useState<unknown>();
  useEffect(() => {
    const c = new AbortController();
    setData(undefined);
    setError(undefined);
    api.audit(page, filter, c.signal).then(
      (x) => {
        if (!c.signal.aborted) setData(x);
      },
      (e) => {
        if (!c.signal.aborted) setError(e);
      },
    );
    return () => c.abort();
  }, [api, page, filter, revision]);
  return (
    <section className="page-content quan-workflow admin-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">THEO DÕI HỆ THỐNG</p>
          <h1>Nhật ký thao tác</h1>
          <p>
            Nhật ký bảo mật và phân quyền do Identity ghi nhận, mới nhất trước.
          </p>
        </div>
        <button
          className="button button-secondary"
          onClick={() => setRevision((x) => x + 1)}
        >
          Làm mới
        </button>
      </header>
      <form
        className="admin-filter state-card"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setFilter({ ...draft });
        }}
      >
        <label>
          Từ ngày
          <input
            type="date"
            required
            max={draft.to}
            value={draft.from}
            onChange={(e) => setDraft((x) => ({ ...x, from: e.target.value }))}
          />
        </label>
        <label>
          Đến hết ngày
          <input
            type="date"
            required
            min={draft.from}
            value={draft.to}
            onChange={(e) => setDraft((x) => ({ ...x, to: e.target.value }))}
          />
        </label>
        <label>
          Mã hành động
          <input
            placeholder="Ví dụ: STAFF_ROLES_CHANGED"
            value={draft.action}
            onChange={(e) =>
              setDraft((x) => ({ ...x, action: e.target.value.trim() }))
            }
          />
        </label>
        <label>
          ID người thao tác
          <input
            placeholder="Để trống để xem tất cả"
            pattern="[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}"
            value={draft.actorUserId}
            onChange={(e) =>
              setDraft((x) => ({ ...x, actorUserId: e.target.value.trim() }))
            }
          />
        </label>
        <button className="button button-primary">Áp dụng bộ lọc</button>
      </form>
      <p className="field-hint">
        Đang xem từ {filter.from} đến hết {filter.to} · Giờ Việt Nam.
      </p>
      {error ? (
        <ErrorPanel error={error} onRetry={() => setRevision((x) => x + 1)} />
      ) : !data ? (
        <Loading label="Đang tải nhật ký" />
      ) : !data.items.length ? (
        <EmptyState title="Không có nhật ký khớp bộ lọc" />
      ) : (
        <div className="admin-table-wrap">
          <table>
            <thead>
              <tr>
                <th>Thời điểm</th>
                <th>Hành động</th>
                <th>Người thao tác</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    {new Date(row.at).toLocaleString('vi-VN', {
                      timeZone: 'Asia/Ho_Chi_Minh',
                    })}
                  </td>
                  <th scope="row">{actionNames[row.action] ?? row.action}</th>
                  <td className="admin-id">{row.actorUserId ?? 'Hệ thống'}</td>
                  <td>
                    <details>
                      <summary>Xem chi tiết</summary>
                      <dl>
                        <dt>Đối tượng</dt>
                        <dd className="admin-id">{row.targetId ?? '—'}</dd>
                        <dt>Mã đối chiếu</dt>
                        <dd className="admin-id">{row.correlationId}</dd>
                      </dl>
                      <pre>{JSON.stringify(row.detail, null, 2)}</pre>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        page={page}
        total={data?.total ?? 0}
        busy={!data}
        onChange={setPage}
      />
    </section>
  );
}
export function AdminReports({ api }: { api: AdminApi }) {
  const [draft, setDraft] = useState({
    from: todayVN().slice(0, 8) + '01',
    to: todayVN(),
  });
  const [period, setPeriod] = useState(draft),
    [revision, setRevision] = useState(0);
  const [data, setData] = useState<Revenue>(),
    [error, setError] = useState<unknown>();
  useEffect(() => {
    const c = new AbortController();
    setData(undefined);
    setError(undefined);
    api.revenue(period.from, period.to, c.signal).then(
      (x) => {
        if (!c.signal.aborted) setData(x);
      },
      (e) => {
        if (!c.signal.aborted) setError(e);
      },
    );
    return () => c.abort();
  }, [api, period, revision]);
  return (
    <section className="page-content quan-workflow admin-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">BÁO CÁO VIỆN PHÍ</p>
          <h1>Báo cáo thu–hoàn</h1>
          <p>Tổng hợp các giao dịch thu và hoàn tiền thành công trong kỳ.</p>
        </div>
        <button
          className="button button-secondary"
          onClick={() => setRevision((x) => x + 1)}
        >
          Làm mới
        </button>
      </header>
      <form
        className="admin-filter state-card"
        onSubmit={(e) => {
          e.preventDefault();
          setPeriod({ ...draft });
        }}
      >
        <label>
          Từ ngày
          <input
            type="date"
            required
            max={draft.to}
            value={draft.from}
            onChange={(e) => setDraft((x) => ({ ...x, from: e.target.value }))}
          />
        </label>
        <label>
          Đến hết ngày
          <input
            type="date"
            required
            min={draft.from}
            value={draft.to}
            onChange={(e) => setDraft((x) => ({ ...x, to: e.target.value }))}
          />
        </label>
        <button className="button button-primary">Xem báo cáo</button>
      </form>
      <p className="field-hint">
        Kỳ báo cáo: {period.from} đến hết {period.to} · Giờ Việt Nam.
      </p>
      {error ? (
        <ErrorPanel error={error} onRetry={() => setRevision((x) => x + 1)} />
      ) : !data ? (
        <Loading label="Đang tổng hợp thu–hoàn" />
      ) : (
        <>
          <div className="admin-revenue-cards">
            {[
              ['Tổng đã thu', data.receivedVnd],
              ['Tổng đã hoàn', data.refundedVnd],
              ['Thu trừ hoàn', data.receivedVnd - data.refundedVnd],
            ].map(([title, value]) => (
              <article className="state-card" key={title}>
                <span>{title}</span>
                <strong>{money(Number(value))}</strong>
              </article>
            ))}
          </div>
          <section className="state-card">
            <h2>Cách đọc báo cáo</h2>
            <p>
              Thu trừ hoàn là chênh lệch dòng tiền trong kỳ. Khoản hoàn có thể
              thuộc một khoản thu từ kỳ trước.
            </p>
            <p>
              Đã cập nhật lúc{' '}
              {new Date(data.asOf).toLocaleString('vi-VN', {
                timeZone: 'Asia/Ho_Chi_Minh',
              })}
              .
            </p>
            <p className="field-hint">
              Khoản hoàn được tính theo thời điểm cập nhật của yêu cầu hoàn
              thành công. Báo cáo hiện cung cấp số tổng hợp; chưa có bảng giao
              dịch chi tiết trong API này.
            </p>
          </section>
        </>
      )}
    </section>
  );
}
