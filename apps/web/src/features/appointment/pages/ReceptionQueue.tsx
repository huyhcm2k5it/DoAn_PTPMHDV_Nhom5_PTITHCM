import { useSearchParams } from 'react-router-dom';
import type { PatientApi, PatientProfile } from '../../patient/types';
import type { CatalogApi } from '../../catalog/types';
import { formatAppointmentTime } from '../display';
import { AvailableSlots } from './AvailableSlots';
import { useEffect, useRef, useState } from 'react';
import type { AppointmentApi, AppointmentSummary, QueueTicket } from '../types';
import { ErrorPanel } from '../../../shared/ui/ErrorPanel';
import { Loading } from '../../../shared/ui/Loading';
import { formatBirthDate, sexLabel } from '../../patient/display';
import { appointmentLabels } from '../display';
import { ReceptionWaitingQueue } from './ReceptionWaitingQueue';

export function ReceptionQueue({
  api,
  patientApi,
  catalog,
}: {
  api: AppointmentApi;
  patientApi?: PatientApi;
  catalog?: CatalogApi;
}) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') ?? 'r01';
  const [lookup, setLookup] = useState('');
  const [profileQuery, setProfileQuery] = useState('');
  const [profilePage, setProfilePage] = useState(1);
  const [profileTotal, setProfileTotal] = useState(0);
  const [profileRevision, setProfileRevision] = useState(0);
  const [profileLoading, setProfileLoading] = useState(false);
  const lookupRequest = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => lookupRequest.current?.abort(), []);

  const [profiles, setProfiles] = useState<PatientProfile[]>();
  const [selected, setSelected] = useState<PatientProfile>();
  const [appointments, setAppointments] = useState<AppointmentSummary[]>();
  const [listPatientId, setListPatientId] = useState<string>();
  const [listPage, setListPage] = useState(1);
  const [listScope, setListScope] = useState<'today' | 'all'>('today');
  const [listTotal, setListTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<unknown>();
  const [listRevision, setListRevision] = useState(0);
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date());
  useEffect(() => {
    if (!listPatientId || tab !== 'r01') {
      setListLoading(false);
      return;
    }
    const controller = new AbortController();
    setListLoading(true);
    setListError(undefined);
    setAppointments(undefined);
    const to = new Date(Date.parse(today + 'T00:00:00Z') + 86400000)
      .toISOString()
      .slice(0, 10);
    api
      .listAppointments(listPatientId, controller.signal, {
        page: String(listPage),
        limit: '20',
        ...(listScope === 'today' ? { from: today, to } : {}),
      })
      .then(
        (result) => {
          if (controller.signal.aborted) return;
          const lastPage = Math.max(1, Math.ceil(result.total / 20));
          if (listPage > lastPage) {
            setListPage(lastPage);
            return;
          }
          setAppointments(result.items);
          setListTotal(result.total);
        },
        (caught) => {
          if (!controller.signal.aborted) setListError(caught);
        },
      )
      .finally(() => {
        if (!controller.signal.aborted) setListLoading(false);
      });
    return () => controller.abort();
  }, [api, listPatientId, listPage, listScope, listRevision, tab, today]);
  const [appointment, setAppointment] = useState<AppointmentSummary>();
  const [ticket, setTicket] = useState<QueueTicket>();
  const [checkKey, setCheckKey] = useState<string>();
  useEffect(() => {
    if (!profileQuery || !patientApi?.search || !['r01', 'r02'].includes(tab))
      return;
    const controller = new AbortController();
    setProfileLoading(true);
    setProfiles(undefined);
    setError(undefined);
    patientApi
      .search(profileQuery, controller.signal, { page: profilePage, limit: 20 })
      .then(
        (result) => {
          if (controller.signal.aborted) return;
          const last = Math.max(1, Math.ceil(result.total / 20));
          if (profilePage > last) {
            setProfilePage(last);
            return;
          }
          setProfiles(result.items);
          setProfileTotal(result.total);
        },
        (caught) => {
          if (!controller.signal.aborted) setError(caught);
        },
      )
      .finally(() => {
        if (!controller.signal.aborted) setProfileLoading(false);
      });
    return () => controller.abort();
  }, [profileQuery, profilePage, profileRevision, patientApi, tab]);
  const queueVisible = tab === 'r04' || tab === 'r05';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  function openAppointment(item: AppointmentSummary) {
    lookupRequest.current?.abort();
    setBusy(false);
    setRefreshFailed(false);
    setAppointment(item);
    setTicket(undefined);
    setCheckKey(undefined);
    setParams({ tab: 'r01' });
  }
  async function search(event: React.FormEvent) {
    event.preventDefault();
    if (lookup.trim().length < 2) return;
    lookupRequest.current?.abort();
    const controller = new AbortController();
    lookupRequest.current = controller;
    setProfileQuery('');
    setProfileLoading(false);
    setProfilePage(1);
    setProfileTotal(0);
    setBusy(true);
    setError(undefined);
    setProfiles(undefined);
    setSelected(undefined);
    setRefreshFailed(false);
    setAppointment(undefined);
    setTicket(undefined);
    setCheckKey(undefined);
    setAppointments(undefined);
    setListPatientId(undefined);
    setListPage(1);
    setListTotal(0);
    try {
      const query = lookup.trim();
      if (
        tab === 'r01' &&
        /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(query)
      ) {
        try {
          const result = await api.getAppointment(query, controller.signal);
          if (controller.signal.aborted) return;
          openAppointment(result);
          return;
        } catch (caught) {
          if (controller.signal.aborted) return;
          if ((caught as { status?: number }).status !== 404) throw caught;
        }
      }
      if (!controller.signal.aborted) {
        setProfileQuery(query);
        setProfileRevision((x) => x + 1);
      }
    } catch (caught) {
      if (!controller.signal.aborted) setError(caught);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }
  async function chooseProfile(profile: PatientProfile) {
    setSelected(profile);
    setRefreshFailed(false);
    setAppointment(undefined);
    setTicket(undefined);
    setCheckKey(undefined);
    if (tab === 'r02') return;
    setError(undefined);
    setAppointments(undefined);
    setListPatientId(profile.id);
    setListPage(1);
    setListTotal(0);
    setListRevision((value) => value + 1);
  }
  const version = Number(appointment?.appointment?.version);
  const startAt = appointment?.appointment?.startAt;
  const dayVN = (value: Date) =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
      value,
    );
  const startDate = typeof startAt === 'string' ? new Date(startAt) : undefined;
  const sameDay =
    startDate &&
    Number.isFinite(startDate.getTime()) &&
    dayVN(startDate) === dayVN(new Date());
  const canCheckIn =
    appointment?.state === 'CONFIRMED' &&
    appointment.chargeStatus === 'PAID' &&
    sameDay;
  const appointmentPatientId = appointment?.appointment?.patientId;
  useEffect(() => {
    if (typeof appointmentPatientId !== 'string' || !patientApi) return;
    const controller = new AbortController();
    setSelected(undefined);
    patientApi.getById(appointmentPatientId, controller.signal).then(
      (profile) => {
        if (!controller.signal.aborted) setSelected(profile);
      },
      (e) => {
        if (!controller.signal.aborted) setError(e);
      },
    );
    return () => controller.abort();
  }, [appointmentPatientId, patientApi]);
  const [refreshFailed, setRefreshFailed] = useState(false);
  async function refreshAppointment(id: string, controller: AbortController) {
    try {
      const fresh = await api.getAppointment(id, controller.signal);
      if (controller.signal.aborted) return;
      setAppointment(fresh);
      setTicket(undefined);
      setCheckKey(undefined);
      setRefreshFailed(false);
      setError(
        new Error(
          'Lịch đã thay đổi. Vui lòng kiểm tra trạng thái mới trước khi xác nhận lại.',
        ),
      );
    } catch (caught) {
      if (!controller.signal.aborted) {
        setRefreshFailed(true);
        setError(caught);
      }
    }
  }
  async function checkIn() {
    if (
      !api.checkIn ||
      !appointment ||
      busy ||
      !version ||
      !canCheckIn ||
      refreshFailed
    )
      return;
    lookupRequest.current?.abort();
    const controller = new AbortController();
    lookupRequest.current = controller;
    const id = appointment.appointmentId;
    const key = checkKey ?? crypto.randomUUID();
    setCheckKey(key);
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.checkIn(id, version, key, controller.signal);
      if (!controller.signal.aborted) setTicket(result);
    } catch (caught) {
      if (controller.signal.aborted) return;
      if (
        (caught as { status?: number; code?: string })?.status === 409 &&
        (caught as { code?: string })?.code === 'VERSION_CONFLICT'
      ) {
        await refreshAppointment(id, controller);
      } else setError(caught);
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const tabs = {
    r01: 'Bàn tiếp đón',
    r02: 'Đặt lịch hộ',
    r03: 'Check-in',
    r04: 'Hàng đợi phòng khám',
    r05: 'Điều phối lượt khám',
  };
  return (
    <section className="page-content quan-workflow reception-design">
      <div className="page-heading">
        <div>
          <p className="eyebrow">KHÔNG GIAN LÀM VIỆC</p>
          <h1>Tiếp nhận bệnh nhân</h1>
          <p>Quản lý lịch hẹn và tiếp nhận nhanh tại quầy.</p>
        </div>
      </div>
      <nav className="quan-tabs" aria-label="Nghiệp vụ tiếp đón">
        {Object.entries(tabs).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={
              'button ' + (tab === id ? 'button-primary' : 'button-secondary')
            }
            aria-current={tab === id ? 'page' : undefined}
            onClick={() => {
              setError(undefined);
              lookupRequest.current?.abort();
              setBusy(false);
              setProfileLoading(false);
              setProfileQuery('');
              setProfilePage(1);
              setProfileTotal(0);
              setProfiles(undefined);
              setSelected(undefined);
              setAppointments(undefined);
              setListPatientId(undefined);
              setListPage(1);
              setListTotal(0);
              setTicket(undefined);
              setParams((current) => {
                const next = new URLSearchParams(current);
                next.set('tab', id);
                if (!['r04', 'r05'].includes(id)) {
                  next.delete('queuePage');
                  next.delete('doctorId');
                  next.delete('ticketType');
                }
                return next;
              });
            }}
          >
            {label}
          </button>
        ))}
      </nav>
      {!queueVisible && (
        <>
          {error != null && (
            <ErrorPanel
              error={error}
              onRetry={
                profileQuery
                  ? () => setProfileRevision((x) => x + 1)
                  : undefined
              }
            />
          )}
          {(tab === 'r01' || tab === 'r02') && (
            <>
              <h1>
                {tab === 'r01' ? 'Tra cứu người bệnh' : 'Đặt lịch hộ tại quầy'}
              </h1>
              <form className="search-panel" onSubmit={search}>
                <label>
                  {tab === 'r01'
                    ? 'Mã lịch hẹn, số điện thoại hoặc tên người khám'
                    : 'Số điện thoại hoặc tên người khám'}
                  <input
                    required
                    minLength={2}
                    value={lookup}
                    onChange={(event) => setLookup(event.target.value)}
                  />
                </label>
                <button className="button button-primary" disabled={busy}>
                  Tra cứu
                </button>
              </form>
              {profileLoading && <Loading label="Đang tìm hồ sơ" />}
              {profiles?.length === 0 && <p>Không tìm thấy hồ sơ phù hợp.</p>}
              <div className="quan-list">
                {profiles?.map((profile) => (
                  <article className="state-card quan-actions" key={profile.id}>
                    <strong>{profile.fullName}</strong>{' '}
                    <span>
                      {formatBirthDate(profile.birthDate)} ·{' '}
                      {sexLabel(profile.sex)} · {profile.contactPhone}
                    </span>
                    <button
                      className="button button-secondary"
                      disabled={busy}
                      onClick={() => void chooseProfile(profile)}
                    >
                      {tab === 'r01' ? 'Xem lịch hẹn' : 'Chọn hồ sơ'}
                    </button>
                  </article>
                ))}
              </div>
              {profiles && !profileLoading && (
                <nav className="pagination" aria-label="Phân trang tìm hồ sơ">
                  <span>
                    {profileTotal} hồ sơ · Trang {profilePage} /{' '}
                    {Math.max(1, Math.ceil(profileTotal / 20))}
                  </span>
                  <button
                    className="button button-secondary"
                    disabled={profilePage === 1}
                    onClick={() => setProfilePage((p) => p - 1)}
                  >
                    Hồ sơ trước
                  </button>
                  <button
                    className="button button-secondary"
                    disabled={profilePage * 20 >= profileTotal}
                    onClick={() => setProfilePage((p) => p + 1)}
                  >
                    Hồ sơ tiếp
                  </button>
                </nav>
              )}
              {tab === 'r01' && listPatientId && (
                <section className="state-card reception-table">
                  <h2>Lịch hẹn của {selected?.fullName ?? 'người khám'}</h2>
                  <div className="search-panel">
                    <label>
                      Phạm vi lịch
                      <select
                        value={listScope}
                        onChange={(event) => {
                          setListScope(event.target.value as 'today' | 'all');
                          setListPage(1);
                        }}
                      >
                        <option value="today">Hôm nay</option>
                        <option value="all">Tất cả</option>
                      </select>
                    </label>
                    {!listLoading && !listError && appointments && (
                      <span>{listTotal} lịch hẹn</span>
                    )}
                  </div>
                  {listLoading && <Loading label="Đang tải lịch hẹn" />}
                  {listError != null && (
                    <ErrorPanel
                      error={listError}
                      onRetry={() => setListRevision((value) => value + 1)}
                    />
                  )}
                  {!listLoading &&
                    listError == null &&
                    appointments?.length === 0 && (
                      <p>
                        {listScope === 'today'
                          ? 'Hôm nay chưa có lịch hẹn.'
                          : 'Hồ sơ chưa có lịch hẹn.'}
                      </p>
                    )}
                  {!listLoading &&
                    listError == null &&
                    appointments &&
                    appointments.length > 0 && (
                      <>
                        <div className="table-scroll">
                          <table>
                            <thead>
                              <tr>
                                <th>Giờ hẹn</th>
                                <th>Mã đặt lịch</th>
                                <th>Người khám</th>
                                <th>Trạng thái</th>
                                <th>Thao tác</th>
                              </tr>
                            </thead>
                            <tbody>
                              {appointments.map((item) => (
                                <tr key={item.appointmentId}>
                                  <td>
                                    {formatAppointmentTime(
                                      item.appointment?.startAt,
                                    )}
                                  </td>
                                  <td>{item.appointmentId}</td>
                                  <td>{selected?.fullName}</td>
                                  <td>
                                    {appointmentLabels[item.state] ??
                                      item.state}
                                  </td>
                                  <td>
                                    <button
                                      className="button button-secondary"
                                      disabled={busy}
                                      onClick={() => openAppointment(item)}
                                    >
                                      Tiếp nhận →
                                    </button>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        {listTotal > 20 && (
                          <nav
                            className="pagination"
                            aria-label="Phân trang lịch bệnh nhân"
                          >
                            <button
                              className="button button-secondary"
                              disabled={listPage === 1}
                              onClick={() => setListPage((value) => value - 1)}
                            >
                              Trang trước
                            </button>
                            <span>
                              Trang {listPage} /{' '}
                              {Math.max(1, Math.ceil(listTotal / 20))}
                            </span>
                            <button
                              className="button button-secondary"
                              disabled={listPage >= Math.ceil(listTotal / 20)}
                              onClick={() => setListPage((value) => value + 1)}
                            >
                              Trang sau
                            </button>
                          </nav>
                        )}
                      </>
                    )}
                </section>
              )}
              {tab === 'r02' && selected && catalog && (
                <AvailableSlots
                  key={selected.id}
                  api={api}
                  catalog={catalog}
                  assistedPatient={selected}
                />
              )}
            </>
          )}
          {(tab === 'r03' || (tab === 'r01' && appointment)) && (
            <>
              <h2>Đối chiếu thông tin và cấp số khám</h2>
              {appointment ? (
                <section className="reception-checkin">
                  <div className="state-card">
                    <dl className="detail-grid">
                      <div>
                        <dt>Mã lịch</dt>
                        <dd>{appointment.appointmentId}</dd>
                      </div>
                      <div>
                        <dt>Giờ khám</dt>
                        <dd>
                          {formatAppointmentTime(
                            appointment.appointment?.startAt,
                          )}
                        </dd>
                      </div>
                      <div>
                        <dt>Trạng thái</dt>
                        <dd>
                          {appointmentLabels[appointment.state] ??
                            appointment.state}
                        </dd>
                      </div>
                      <div>
                        <dt>Hồ sơ</dt>
                        <dd>
                          {String(appointment.appointment?.patientId ?? '')}
                        </dd>
                      </div>
                    </dl>
                    {selected && (
                      <p>
                        <strong>{selected.fullName}</strong> ·{' '}
                        {formatBirthDate(selected.birthDate)} ·{' '}
                        {sexLabel(selected.sex)}
                      </p>
                    )}
                    {ticket ? (
                      <p role="status">
                        Đã tiếp nhận ·{' '}
                        {ticket.ticketType === 'RETURN'
                          ? 'Tái khám'
                          : 'Khám lần đầu'}
                      </p>
                    ) : (
                      <button
                        className="button button-primary"
                        disabled={
                          busy || !version || !canCheckIn || refreshFailed
                        }
                        onClick={() => void checkIn()}
                      >
                        Xác nhận check-in
                      </button>
                    )}
                    {refreshFailed && appointment && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          lookupRequest.current?.abort();
                          const controller = new AbortController();
                          lookupRequest.current = controller;
                          setBusy(true);
                          await refreshAppointment(
                            appointment.appointmentId,
                            controller,
                          );
                          if (!controller.signal.aborted) setBusy(false);
                        }}
                      >
                        Tải lại lịch
                      </button>
                    )}
                    {!ticket && !canCheckIn && (
                      <p className="field-hint">
                        {appointment.state !== 'CONFIRMED'
                          ? 'Chỉ tiếp nhận lịch đã xác nhận và chưa check-in.'
                          : !sameDay
                            ? 'Chỉ tiếp nhận người bệnh trong đúng ngày hẹn.'
                            : 'Chưa xác nhận đã thanh toán phí khám.'}
                      </p>
                    )}
                  </div>
                  <aside className="state-card checkin-ticket">
                    <h3>PHIẾU KHÁM NGOẠI TRÚ</h3>
                    <strong>{ticket ? ticket.ticketId : '—'}</strong>
                    <p>
                      {formatAppointmentTime(appointment.appointment?.startAt)}
                    </p>
                    <p>
                      {ticket
                        ? 'Đã check-in thành công.'
                        : 'Chỉ cấp lượt khám sau khi check-in thành công.'}
                    </p>
                  </aside>
                </section>
              ) : (
                <p>Chọn một lịch hẹn từ bàn tiếp đón.</p>
              )}
            </>
          )}
        </>
      )}
      {queueVisible && (
        <ReceptionWaitingQueue
          api={api}
          catalog={catalog}
          patientApi={patientApi}
          dispatch={tab === 'r05'}
        />
      )}
    </section>
  );
}
