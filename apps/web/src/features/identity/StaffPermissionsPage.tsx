import { useEffect, useRef, useState } from 'react';
import type { SubmitEvent } from 'react';
import { refreshSessionPermissions } from '../../app/runtime';
import { AdminPage, AdminPagination } from '../../shared/ui/AdminPage';
import { ErrorPanel, type ApiFailure } from '../../shared/ui/ErrorPanel';
import { Loading } from '../../shared/ui/Loading';
import { isUuid, staffCapabilities } from './adminApi';
import type {
  CapabilityAssignment,
  IdentityAdminApi,
  Page,
  RoleUpdate,
  StaffAccount,
} from './adminApi';

export function StaffPermissionsPage({
  api,
  userId,
  onOwnPermissionsChanged = refreshSessionPermissions,
}: {
  api: IdentityAdminApi;
  userId: string;
  onOwnPermissionsChanged?: () => Promise<void>;
}) {
  const [page, setPage] = useState(1);
  const [department, setDepartment] = useState('');
  const [filter, setFilter] = useState('');
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Page<StaffAccount>>();
  const [error, setError] = useState<unknown>();
  const [selected, setSelected] = useState<StaffAccount>();
  const [locked, setLocked] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setData(undefined);
    setError(undefined);
    setSelected(undefined);
    api
      .listStaff({ page, limit: 20, departmentId: filter }, controller.signal)
      .then(
        (value) => {
          if (controller.signal.aborted) return;
          const lastPage = Math.max(1, Math.ceil(value.total / 20));
          if (page > lastPage) {
            setPage(lastPage);
            return;
          }
          setData(value);
        },
        (failure) => {
          if (!controller.signal.aborted) setError(failure);
        },
      );
    return () => controller.abort();
  }, [api, page, filter, revision]);
  return (
    <AdminPage title="Nhân viên và phân quyền">
      <section className="ha-card">
        <h2>Nhân viên · Capability và scope</h2>
        <p className="ha-muted">
          Quyền do quản trị viên cấp theo phạm vi. Không được thu hồi ADMIN cuối
          cùng.
        </p>
        <details className="ha-permission-guide">
          <summary>Ý nghĩa quyền và phạm vi</summary>
          <dl>
            <dt>ADMIN · Quản trị</dt>
            <dd>
              Quản lý nhân viên, phân quyền, nhật ký và báo cáo. Luôn phải giữ
              ít nhất một ADMIN.
            </dd>
            <dt>RECEPTION · Tiếp nhận</dt>
            <dd>Tiếp nhận người bệnh và điều phối lượt khám.</dd>
            <dt>CASHIER · Thu ngân</dt>
            <dd>Thu viện phí, xem biên nhận và xử lý hoàn tiền.</dd>
            <dt>LAB_TECH · Nhập kết quả</dt>
            <dd>Nhập, sửa kết quả nháp và gửi duyệt.</dd>
            <dt>LAB_REVIEW · Duyệt kết quả</dt>
            <dd>
              Duyệt độc lập với người đóng góp; không được tự duyệt kết quả mình
              đã nhập.
            </dd>
            <dt>PHARMACY · Nhà thuốc</dt>
            <dd>Quản lý tồn kho, giữ và phát thuốc theo toa.</dd>
            <dt>Phạm vi (scopeKey)</dt>
            <dd>
              GLOBAL là phạm vi toàn hệ thống. Các mã phạm vi khác được giữ đúng
              theo tài khoản và kiểm tra bởi hệ thống; không tự suy ra quyền từ
              tên màn hình.
            </dd>
          </dl>
        </details>
        <form
          className="ha-toolbar"
          onSubmit={(event) => {
            event.preventDefault();
            if (locked) return;
            setFilter(department.trim());
            setPage(1);
            setRevision((n) => n + 1);
          }}
        >
          <label>
            Lọc theo mã khoa
            <input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              disabled={locked}
              aria-invalid={!!department && !isUuid(department.trim())}
            />
          </label>
          <button
            type="submit"
            disabled={
              locked || (!!department.trim() && !isUuid(department.trim()))
            }
          >
            Áp dụng bộ lọc
          </button>
          <button
            type="button"
            disabled={locked}
            onClick={() => setRevision((n) => n + 1)}
          >
            Tải lại dữ liệu
          </button>
        </form>
        {error ? (
          <ErrorPanel error={error} onRetry={() => setRevision((n) => n + 1)} />
        ) : !data ? (
          <Loading label="Đang tải nhân viên" />
        ) : (
          <>
            {!data.items.length ? (
              <p>Không có nhân viên phù hợp.</p>
            ) : (
              <div className="ha-table">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Nhân viên</th>
                      <th scope="col">Quyền và phạm vi</th>
                      <th scope="col">Trạng thái</th>
                      <th scope="col">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((staff) => (
                      <tr key={staff.id}>
                        <td>
                          {staff.phone}
                          <div className="ha-id">{staff.id}</div>
                        </td>
                        <td>
                          {staff.capabilities.length
                            ? staff.capabilities.map((c) => (
                                <div key={c.capability + ':' + c.scopeKey}>
                                  {c.capability} · {c.scopeKey} ·{' '}
                                  {c.enabled ? 'Đang cấp' : 'Đã thu hồi'}
                                </div>
                              ))
                            : 'Chưa được cấp quyền'}
                        </td>
                        <td>{staff.status}</td>
                        <td>
                          <button
                            type="button"
                            disabled={locked}
                            onClick={() => setSelected(staff)}
                            aria-label={`Chỉnh sửa quyền ${staff.phone}`}
                          >
                            Chỉnh sửa quyền
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <AdminPagination
              page={page}
              total={data.total}
              busy={locked}
              onChange={setPage}
            />
          </>
        )}
      </section>
      {selected && (
        <RoleEditor
          key={selected.id}
          api={api}
          staff={selected}
          onLock={setLocked}
          onSaved={(updated) => {
            setData(
              (previous) =>
                previous && {
                  ...previous,
                  items: previous.items.map((s) =>
                    s.id === updated.id ? updated : s,
                  ),
                },
            );
            setSelected(updated);
          }}
          onReload={() => setRevision((n) => n + 1)}
          onOwnPermissionsChanged={
            selected.id === userId ? onOwnPermissionsChanged : undefined
          }
        />
      )}
    </AdminPage>
  );
}

function RoleEditor({
  api,
  staff,
  onLock,
  onSaved,
  onReload,
  onOwnPermissionsChanged,
}: {
  api: IdentityAdminApi;
  staff: StaffAccount;
  onLock: (value: boolean) => void;
  onSaved: (staff: StaffAccount) => void;
  onReload: () => void;
  onOwnPermissionsChanged?: () => Promise<void>;
}) {
  const [assignment, setAssignment] = useState<CapabilityAssignment>({
    capability: 'RECEPTION',
    scopeKey: '',
    enabled: true,
  });
  const [working, setWorking] = useState(false);
  const [retry, setRetry] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState<unknown>();
  const pending = useRef<{ key: string; input: RoleUpdate } | null>(null);
  const operation = useRef<AbortController | null>(null);
  const busy = useRef(false);
  useEffect(
    () => () => {
      operation.current?.abort();
      onLock(false);
    },
    [onLock],
  );

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current || conflict) return;
    const scopeKey = assignment.scopeKey.trim();
    if (!pending.current && (!scopeKey || scopeKey.length > 50)) return;
    pending.current ??= {
      key: crypto.randomUUID(),
      input: {
        expectedVersion: staff.version,
        capabilities: [{ ...assignment, scopeKey }],
      },
    };
    busy.current = true;
    setWorking(true);
    onLock(true);
    setError(undefined);
    setNotice('');
    const controller = new AbortController();
    operation.current = controller;
    try {
      const updated = await api.updateRoles(
        staff.id,
        pending.current.input,
        pending.current.key,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      pending.current = null;
      setRetry(false);
      onSaved({
        ...staff,
        version: updated.version,
        capabilities: updated.capabilities,
      });
      setNotice('Đã lưu quyền nhân viên.');
      if (onOwnPermissionsChanged) {
        setNotice('Đã lưu quyền. Đang cập nhật phiên của bạn…');
        await onOwnPermissionsChanged();
        if (!controller.signal.aborted)
          setNotice('Đã lưu quyền và cập nhật phiên của bạn.');
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      setError(failure);
      const status = (failure as { status?: number }).status;
      const unsent = (failure as { requestNotSent?: boolean }).requestNotSent;
      if (!pending.current) {
        setNotice(
          'Quyền đã được lưu. Vui lòng đăng nhập lại nếu chưa cập nhật được phiên.',
        );
      } else if (status === 409) {
        pending.current = null;
        setRetry(false);
        setConflict(true);
      } else if (
        unsent ||
        (status &&
          status >= 400 &&
          status < 500 &&
          ![408, 429].includes(status))
      ) {
        pending.current = null;
        setRetry(false);
      } else {
        setRetry(true);
      }
    } finally {
      busy.current = false;
      if (!controller.signal.aborted) {
        setWorking(false);
        onLock(!!pending.current);
      }
    }
  }
  const frozen = working || retry || conflict;
  const lastAdmin =
    (error as ApiFailure | undefined)?.code === 'LAST_ADMIN_REQUIRED';
  const displayError = lastAdmin
    ? {
        ...(error as ApiFailure),
        message:
          'Phải giữ ít nhất một ADMIN. Quyền chưa được thay đổi. Tải lại dữ liệu trước khi chỉnh sửa tiếp.',
      }
    : error;
  return (
    <section className="ha-card" aria-labelledby="staff-editor-title">
      <h2 id="staff-editor-title">Chỉnh sửa quyền · {staff.phone}</h2>
      <p className="ha-id">
        {staff.id} · Phiên bản {staff.version}
      </p>
      {staff.capabilities.map((c) => (
        <div className="ha-assignment" key={c.capability + ':' + c.scopeKey}>
          <span>
            {c.capability} · {c.scopeKey} ·{' '}
            {c.enabled ? 'Đang cấp' : 'Đã thu hồi'}
          </span>
          <button
            type="button"
            disabled={frozen}
            onClick={() => setAssignment({ ...c })}
            aria-label={`Sửa ${c.capability} ${c.scopeKey}`}
          >
            Sửa
          </button>
        </div>
      ))}
      <form onSubmit={save}>
        <div className="ha-toolbar">
          <label>
            Quyền
            <select
              value={assignment.capability}
              disabled={frozen}
              onChange={(e) =>
                setAssignment({ ...assignment, capability: e.target.value })
              }
            >
              {staffCapabilities.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          <label>
            Phạm vi (scopeKey)
            <input
              required
              maxLength={50}
              value={assignment.scopeKey}
              disabled={frozen}
              onChange={(e) =>
                setAssignment({ ...assignment, scopeKey: e.target.value })
              }
            />
          </label>
          <label>
            Trạng thái cấp quyền
            <select
              value={String(assignment.enabled)}
              disabled={frozen}
              onChange={(e) =>
                setAssignment({
                  ...assignment,
                  enabled: e.target.value === 'true',
                })
              }
            >
              <option value="true">Cấp quyền</option>
              <option value="false">Thu hồi quyền</option>
            </select>
          </label>
          <button
            type="submit"
            disabled={
              working || conflict || (!retry && !assignment.scopeKey.trim())
            }
          >
            {working
              ? 'Đang lưu…'
              : retry
                ? 'Thử lại cùng yêu cầu'
                : 'Lưu quyền'}
          </button>
        </div>
        <p className="ha-muted">
          Phạm vi phải khớp mã được hệ thống sử dụng. Thay đổi có hiệu lực theo
          xác nhận của máy chủ.
        </p>
      </form>
      {notice && (
        <p role="status" className="ha-notice">
          {notice}
        </p>
      )}
      {error != null && (
        <ErrorPanel
          error={displayError}
          title={
            lastAdmin
              ? 'Không thể thu hồi ADMIN cuối cùng'
              : 'Không thể lưu quyền'
          }
        />
      )}
      {retry && (
        <p className="ha-notice ha-warning">
          Chưa xác định kết quả. Thử lại giữ nguyên nhân viên, nội dung và mã
          yêu cầu để tránh cập nhật hai lần.
        </p>
      )}
      {conflict && (
        <>
          <p className="ha-notice ha-warning">
            Máy chủ đã từ chối cập nhật. Tải lại dữ liệu trước khi chỉnh sửa
            tiếp.
          </p>
          <button type="button" onClick={onReload}>
            Tải lại dữ liệu nhân viên
          </button>
        </>
      )}
    </section>
  );
}
