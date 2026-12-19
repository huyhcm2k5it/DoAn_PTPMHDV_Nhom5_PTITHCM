import type { PatientApi, PatientProfile } from '../../patient/types';
import {
  appointmentLabels,
  formatAppointmentTime,
  shortAppointmentId,
} from '../display';
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AppointmentApi, AppointmentSummary } from '../types';
import { Loading } from '../../../shared/ui/Loading';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { ErrorPanel } from '../../../shared/ui/ErrorPanel';
import type { CatalogApi } from '../../catalog/types';
import { useAppointmentCatalog } from '../useAppointmentCatalog';
function hasTicket(state: string) {
  return state === 'CONFIRMED' || state === 'CHECKED_IN';
}
function AppointmentCode({ id }: { id: string }) {
  const [status, setStatus] = useState<'copied' | 'manual'>();
  return (
    <div className="appointment-code">
      <span className="ticket-code">{shortAppointmentId(id)}</span>
      <button
        className="button button-secondary"
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(id);
            setStatus('copied');
          } catch {
            setStatus('manual');
          }
        }}
      >
        {status === 'copied' ? 'Đã sao chép' : 'Sao chép mã lịch'}
      </button>
      {shortAppointmentId(id) !== id && (
        <details open={status === 'manual'}>
          <summary>Xem mã đầy đủ</summary>
          <code>{id}</code>
        </details>
      )}
    </div>
  );
}
export function MyAppointments({
  api,
  patientApi,
  catalog,
}: {
  api: AppointmentApi;
  patientApi?: PatientApi;
  catalog?: CatalogApi;
}) {
  const labels = useAppointmentCatalog(catalog);
  function describe(item: AppointmentSummary) {
    const doctor = labels.doctors.find(
      (x) => x.id === item.appointment?.doctorId,
    );
    const service = labels.services.find(
      (x) => x.id === item.appointment?.serviceId,
    );
    return {
      doctor: doctor?.displayName ?? 'Bác sĩ chưa có thông tin',
      service: service?.name ?? 'Dịch vụ chưa có thông tin',
      department: labels.departments.find(
        (x) => x.id === (doctor?.departmentId ?? service?.departmentId),
      )?.name,
      room:
        typeof item.appointment?.room === 'string'
          ? item.appointment.room
          : undefined,
    };
  }
  const [params, setParams] = useSearchParams();
  const [patientId, setPatientId] = useState(params.get('patientId') ?? '');
  const [items, setItems] = useState<AppointmentSummary[]>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(false);
  const [profiles, setProfiles] = useState<PatientProfile[]>();
  const [profileError, setProfileError] = useState<unknown>();
  const [filter, setFilter] = useState(params.get('state') ?? 'all');
  const [page, setPage] = useState(
    Math.max(1, Number(params.get('page')) || 1),
  );
  const [total, setTotal] = useState(0);
  const [retry, setRetry] = useState(0);
  const ticket = useRef<HTMLElement>(null);
  const [selectedId, setSelectedId] = useState<string>();
  useEffect(() => {
    if (!patientApi) return;
    const controller = new AbortController();
    patientApi.list(1, 100, controller.signal).then(
      ({ items }) => {
        if (controller.signal.aborted) return;
        const active = items.filter((item) => item.active !== false);
        setProfiles(active);
        setPatientId((value) =>
          active.some((item) => item.id === value)
            ? value
            : (active.find((item) => item.relation === 'SELF')?.id ??
              active[0]?.id ??
              ''),
        );
      },
      (error) => {
        if (!controller.signal.aborted) setProfileError(error);
      },
    );
    return () => controller.abort();
  }, [patientApi]);
  useEffect(() => {
    if (!patientApi) return;
    setItems(undefined);
    setSelectedId(undefined);
    if (!patientId) {
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(undefined);
    api
      .listAppointments(patientId, controller.signal, {
        page: String(page),
        ...(filter === 'all' ? {} : { state: filter }),
      })
      .then(
        (result) => {
          if (!controller.signal.aborted) {
            setItems(result.items);
            setTotal(result.total);
            setLoading(false);
          }
        },
        (error) => {
          if (!controller.signal.aborted) {
            setError(error);
            setLoading(false);
          }
        },
      );
    return () => controller.abort();
  }, [api, patientApi, patientId, page, filter, retry]);
  const visible = items?.filter(
    (item) => filter === 'all' || item.state === filter,
  );
  const returnTo =
    '/patient/appointments?' +
    new URLSearchParams({ patientId, state: filter, page: String(page) });
  const detailQuery = '?returnTo=' + encodeURIComponent(returnTo);
  useEffect(() => {
    if (patientId)
      setParams(
        { patientId, state: filter, page: String(page) },
        { replace: true },
      );
  }, [patientId, filter, page, setParams]);
  const selected =
    visible?.find((item) => item.appointmentId === selectedId) ?? visible?.[0];
  const patientName =
    profiles?.find((profile) => profile.id === patientId)?.fullName ??
    patientId;
  async function load(event?: React.FormEvent) {
    event?.preventDefault();
    if (!patientId) return;
    setLoading(true);
    setItems(undefined);
    setError(undefined);
    try {
      setItems((await api.listAppointments(patientId)).items);
    } catch (caught) {
      setError(caught);
    } finally {
      setLoading(false);
    }
  }
  return (
    <section className="page-content quan-workflow">
      <div className="page-heading">
        <div>
          <p className="eyebrow">LỊCH CỦA TÔI</p>
          <h1>Lịch khám của tôi</h1>
          <p>Theo dõi trạng thái lịch và đồng bộ thanh toán từ máy chủ.</p>
        </div>
        <Link to="/patient/appointments/new" className="button button-primary">
          Đặt lịch khám mới
        </Link>
      </div>
      <nav
        className="quan-record-tabs"
        aria-label="Lịch khám và hồ sơ sức khỏe"
      >
        <Link aria-current="page" to="/patient/appointments">
          Lịch hẹn của tôi
        </Link>
        <Link
          to={
            selected
              ? '/patient/appointments/' +
                encodeURIComponent(selected.appointmentId) +
                '?tab=lab&returnTo=' +
                encodeURIComponent(returnTo)
              : '/patient/lab-results?' +
                new URLSearchParams({ patientId, returnTo })
          }
        >
          Kết quả xét nghiệm
        </Link>
        <Link
          to={
            selected
              ? '/patient/appointments/' +
                encodeURIComponent(selected.appointmentId) +
                '?tab=prescription&returnTo=' +
                encodeURIComponent(returnTo)
              : '/patient/medical-records?' +
                new URLSearchParams({ patientId, returnTo })
          }
        >
          Đơn thuốc
        </Link>
      </nav>
      {profileError != null && <ErrorPanel error={profileError} />}
      {labels.error != null && (
        <p role="status" className="field-hint">
          Chưa tải được tên bác sĩ và dịch vụ. Bạn vẫn có thể xem trạng thái
          lịch.
        </p>
      )}
      {patientApi ? (
        <div className="search-panel">
          <label>
            Người khám
            <select
              value={patientId}
              onChange={(event) => {
                setItems(undefined);
                setPage(1);
                setPatientId(event.target.value);
              }}
            >
              <option value="">
                {profiles ? 'Chọn hồ sơ' : 'Đang tải hồ sơ…'}
              </option>
              {profiles?.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.fullName}
                </option>
              ))}
            </select>
          </label>
          <label>
            Trạng thái
            <select
              value={filter}
              onChange={(event) => {
                setPage(1);
                setFilter(event.target.value);
              }}
            >
              <option value="all">Tất cả</option>
              {Object.entries(appointmentLabels).map(([state, label]) => (
                <option key={state} value={state}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {profiles?.length === 0 && (
            <Link to="/patient/profiles/new">Tạo hồ sơ người khám</Link>
          )}
        </div>
      ) : (
        <form className="search-panel" onSubmit={load}>
          <label>
            Mã hồ sơ bệnh nhân
            <input
              required
              value={patientId}
              onChange={(event) => setPatientId(event.target.value)}
              placeholder="UUID hồ sơ"
            />
          </label>
          <button className="button button-primary" type="submit">
            Tải lịch hẹn
          </button>
        </form>
      )}
      {loading && <Loading label="Đang tải lịch hẹn" />}
      {!loading && error != null && (
        <ErrorPanel
          error={error}
          onRetry={
            patientApi ? () => setRetry((value) => value + 1) : () => load()
          }
        />
      )}
      {!loading && visible?.length === 0 && (
        <EmptyState
          title="Chưa có lịch hẹn"
          description="Các lịch đã tạo sẽ xuất hiện ở đây."
        />
      )}
      {!loading && (visible?.length ?? 0) > 0 && (
        <div className="appointments-layout">
          <div className="state-card appointments-list">
            {visible?.map((item) => (
              <article
                className="appointment-card"
                key={item.appointmentId}
                aria-current={
                  selected?.appointmentId === item.appointmentId || undefined
                }
              >
                <div className="profile-card-copy">
                  <p className="status-pill">
                    {appointmentLabels[item.state] ?? item.state}
                  </p>
                  <p className="field-hint">
                    Mã lịch: {shortAppointmentId(item.appointmentId)}
                  </p>
                  <h2>{describe(item).doctor}</h2>
                  <p>
                    {[describe(item).department, describe(item).service]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  <p>Người khám: {patientName}</p>
                  <p>
                    Phòng khám: {describe(item).room ?? 'Chưa được cung cấp'}
                  </p>
                  <p>{formatAppointmentTime(item.appointment?.startAt)}</p>
                </div>
                <div className="appointment-card-actions">
                  <Link
                    className="button button-primary"
                    to={`/patient/appointments/${encodeURIComponent(item.appointmentId)}${detailQuery}`}
                  >
                    Xem chi tiết
                  </Link>
                  <button
                    type="button"
                    className="button button-secondary"
                    aria-pressed={
                      selected?.appointmentId === item.appointmentId
                    }
                    aria-controls="selected-appointment"
                    onClick={() => {
                      setSelectedId(item.appointmentId);
                      ticket.current?.focus({ preventScroll: true });
                      ticket.current?.scrollIntoView?.({ block: 'nearest' });
                    }}
                  >
                    {hasTicket(item.state) ? 'Xem vé khám' : 'Xem tóm tắt'}
                  </button>
                </div>
              </article>
            ))}
          </div>
          <aside
            className="state-card appointment-ticket"
            ref={ticket}
            id="selected-appointment"
            tabIndex={-1}
            aria-labelledby="ticket-heading"
          >
            <h2 id="ticket-heading">
              {selected && hasTicket(selected.state)
                ? 'Vé khám điện tử'
                : 'Tóm tắt lịch khám'}
            </h2>
            {selected && (
              <>
                <span className="status-pill">
                  {appointmentLabels[selected.state] ?? selected.state}
                </span>
                <AppointmentCode
                  key={selected.appointmentId}
                  id={selected.appointmentId}
                />
                <h3>{patientName}</h3>
                <p>{describe(selected).doctor}</p>
                <p>{describe(selected).service}</p>
                <p>
                  Phòng khám: {describe(selected).room ?? 'Chưa được cung cấp'}
                </p>
                <p>{formatAppointmentTime(selected.appointment?.startAt)}</p>
                <p>
                  Hồ sơ:{' '}
                  {shortAppointmentId(
                    String(selected.appointment?.patientId ?? patientId),
                  )}
                </p>
                {selected.state === 'CONFIRMED' && (
                  <p>
                    Đến quầy lễ tân trước giờ hẹn để check-in và cấp số khám.
                  </p>
                )}
                <Link
                  className="button button-secondary"
                  to={
                    '/patient/appointments/' +
                    encodeURIComponent(selected.appointmentId) +
                    detailQuery
                  }
                >
                  Mở chi tiết lịch khám
                </Link>
              </>
            )}
          </aside>
        </div>
      )}
      {patientApi && patientId && !error && (page > 1 || total > 20) && (
        <nav className="pagination" aria-label="Phân trang lịch khám">
          <button
            className="button button-secondary"
            disabled={loading || page === 1}
            onClick={() => setPage((value) => value - 1)}
          >
            Trang trước
          </button>
          <span>Trang {page}</span>
          <button
            className="button button-secondary"
            disabled={loading || page * 20 >= total}
            onClick={() => setPage((value) => value + 1)}
          >
            Trang sau
          </button>
        </nav>
      )}
    </section>
  );
}
