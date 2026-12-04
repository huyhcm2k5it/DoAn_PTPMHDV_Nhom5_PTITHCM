import React, { useEffect, useRef, useState } from 'react';
import { ApiError, errorMessage } from './api';
import type {
  ClinicalApi,
  ClinicalSession,
  DraftInput,
  StartInput,
  StartResult,
  VisitDetail,
  Worklist,
  WaitingTicket,
} from './types';
import './clinical.css';
import { TreatmentPanel } from './TreatmentPanel';
import {
  ArrowRight,
  ClipboardList,
  RefreshCw,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import {
  Empty,
  Loading,
  Notice,
  shortId,
  timeLabel,
  ConfirmDialog,
} from './ClinicalUI';
import { DraftEditor } from './DraftEditor';
import { MedicalHistory } from './MedicalHistory';
import { pollWhileVisible } from './polling';
import { PublishedLabResults } from '../diagnostic/PublishedLabResults';
import type { DiagnosticApi } from '../diagnostic/types';
import type { PatientSummary } from './types';
import {
  usePatientSummaries,
  patientDemographics,
  type PatientReader,
} from './usePatientSummaries';

export type ClinicalFeatureProps = {
  api: ClinicalApi;
  session?: ClinicalSession;
  selectedTicket?: StartInput;
  initialView?: 'exam' | 'treatment';
  initialVisitId?: string;
  diagnosticApi?: DiagnosticApi;
  patients?: Record<string, PatientSummary>;
  patientApi?: PatientReader;
  onNavigate?: (view: 'exam' | 'treatment', visitId: string) => void;
};
const labels: Record<string, string> = {
  IN_PROGRESS: 'Đang khám',
  LAB_REQUEST_PENDING: 'Đang tạo chỉ định',
  WAITING_LAB: 'Chờ xét nghiệm',
  RETURN_READY: 'Sẵn sàng quay lại',
  WAITING_RETURN: 'Chờ quay lại',
  SIGNED: 'Đã ký',
};

function visitUnavailable(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status);
}

export function ClinicalFeature({
  api,
  session,
  selectedTicket,
  initialView,
  initialVisitId,
  diagnosticApi,
  patientApi,
  patients,
  onNavigate,
}: ClinicalFeatureProps) {
  if (!session || session.actorType !== 'DOCTOR')
    return (
      <section className="clinical-feature">
        <h1>Bàn khám</h1>
        <p role="alert">Màn hình này chỉ dành cho bác sĩ đã đăng nhập.</p>
      </section>
    );
  return (
    <Workbench
      key={session.userId}
      api={api}
      selectedTicket={selectedTicket}
      initialView={initialView}
      initialVisitId={initialVisitId}
      diagnosticApi={diagnosticApi}
      patientApi={patientApi}
      patients={patients}
      onNavigate={onNavigate}
    />
  );
}
function Workbench({
  api,
  selectedTicket: transferredTicket,
  initialView = 'exam',
  initialVisitId = '',
  diagnosticApi,
  patients: suppliedPatients,
  patientApi,
  onNavigate,
}: Omit<ClinicalFeatureProps, 'session'>) {
  const [view, setView] = useState(initialView);
  useEffect(() => setView(initialView), [initialView]);
  const [queueTab, setQueueTab] = useState<'waiting' | 'assigned'>(
    initialVisitId ? 'assigned' : 'waiting',
  );
  const [chosenTicket, setChosenTicket] = useState<WaitingTicket | null>(null);
  const [acceptedTicketId, setAcceptedTicketId] = useState('');
  const ticketInput = chosenTicket
    ? {
        ticketId: chosenTicket.ticketId,
        doctorId: chosenTicket.doctorId,
        expectedTicketVersion: chosenTicket.version,
      }
    : transferredTicket;
  const selectedTicket =
    ticketInput?.ticketId === acceptedTicketId ? undefined : ticketInput;
  const [tab, setTab] = useState<'exam' | 'history' | 'results'>('exam');
  const [dirty, setDirty] = useState(false);
  const [draftPending, setDraftPending] = useState(false);
  const [nextVisit, setNextVisit] = useState('');
  const apiRef = useRef(api);
  apiRef.current = api;
  const [date, setDate] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [patientReload, setPatientReload] = useState(0);
  const [list, setList] = useState<Worklist>({
    items: [],
    total: 0,
    startRequest: null,
  });
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<unknown>();
  const [selected, setSelected] = useState(initialVisitId);
  // Keep URL navigation in sync without remounting the worklist and its filters.
  useEffect(() => {
    setSelected(initialVisitId);
    if (initialVisitId) setQueueTab('assigned');
  }, [initialVisitId]);
  const [detail, setDetail] = useState<VisitDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<unknown>();
  const loadingSelectedVisit = Boolean(
    selected &&
    (detailLoading || detail?.visit.id !== selected) &&
    detailError === undefined,
  );
  const showingWaiting =
    queueTab === 'waiting' && list.waitingTotal !== undefined;
  const { patients, unavailable: unavailablePatients } = usePatientSummaries(
    patientApi,
    [
      (showingWaiting ? chosenTicket?.patientId : undefined) ??
        (detail?.visit.id === selected ? detail.visit.patientId : undefined) ??
        list.items.find((visit) => visit.id === selected)?.patientId ??
        '',
      ...(!selected || (view === 'exam' && !loadingSelectedVisit)
        ? showingWaiting
          ? (list.waitingTickets ?? []).map((ticket) => ticket.patientId)
          : list.items.map((visit) => visit.patientId)
        : []),
    ],
    suppliedPatients,
    patientReload,
  );
  const [detailReload, setDetailReload] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<unknown>();
  const [operation, setOperation] = useState<StartResult | null>(null);
  const [pollReload, setPollReload] = useState(0);
  const intent = useRef<{ input: StartInput; key: string } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setLoading(true);
    setListError(undefined);
    apiRef.current
      .worklist({ date, state, page, limit: 20 }, controller.signal)
      .then((data) => {
        if (active) {
          setList(data);
          setSelected(
            (current) =>
              current ||
              (initialView === 'exam' && data.waitingTotal === undefined
                ? (
                    data.items.find((visit) => visit.state === 'IN_PROGRESS') ??
                    data.items.find((visit) => visit.state !== 'SIGNED') ??
                    data.items[0]
                  )?.id
                : '') ||
              '',
          );
        }
      })
      .catch((error) => {
        if (active) setListError(error);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [date, state, page, reload]);
  useEffect(() => {
    if (!selected) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    let active = true;
    setDetail((current) => (current?.visit.id === selected ? current : null));
    setDetailLoading(true);
    setDetailError(undefined);
    apiRef.current
      .detail(selected, controller.signal)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((error) => {
        if (!active) return;
        setDetailError(error);
        if (visitUnavailable(error)) setDetail(null);
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [selected, detailReload]);
  const hasPendingLab =
    detail?.labRequests.some((request) =>
      ['PENDING', 'CREATED'].includes(request.state),
    ) ?? false;
  const labPollInterval = detail?.labRequests.some(
    (request) => request.state === 'PENDING',
  )
    ? 2000
    : 5000;
  useEffect(() => {
    if (!selected || !hasPendingLab || detailLoading) return;
    const controller = new AbortController();
    let active = true;
    const poll = async () => {
      try {
        const next = await apiRef.current.detail(selected, controller.signal);
        if (active) {
          setDetail(next);
          setDetailError(undefined);
        }
      } catch (error) {
        if (!active) return false;
        setDetailError(error);
        if (visitUnavailable(error)) {
          setDetail(null);
          active = false;
        }
        if (!active) return false;
        throw error;
      }
    };
    const stop = pollWhileVisible(poll, labPollInterval, { immediate: false });
    return () => {
      active = false;
      stop();
      controller.abort();
    };
  }, [selected, hasPendingLab, detailLoading, detailReload, labPollInterval]);
  useEffect(() => {
    if (!operation?.operationId || operation.state !== 'PENDING') return;
    const controller = new AbortController();
    let active = true;
    const id = operation.operationId;
    const poll = async () => {
      try {
        const data = await apiRef.current.worklist(
          { operationId: id },
          controller.signal,
        );
        if (!active) return false;
        const result = data.startRequest;
        if (!result || result.operationId !== id)
          throw new ApiError(
            502,
            'INVALID_RESPONSE',
            'Chưa đọc được trạng thái nhận lượt',
          );
        setStartError(undefined);
        if (result.state === 'PENDING') {
          return;
        }
        if (result.state === 'ACCEPTED' && !result.visitId)
          throw new ApiError(
            502,
            'INVALID_RESPONSE',
            'Lượt khám chưa có mã hợp lệ',
          );
        setOperation(result);
        if (result.state === 'ACCEPTED') {
          setAcceptedTicketId(intent.current?.input.ticketId ?? '');
          setChosenTicket(null);
          setQueueTab('assigned');
        }
        intent.current = null;
        if (result.state === 'ACCEPTED' && result.visitId) {
          setSelected(result.visitId);
          setDetailReload((n) => n + 1);
          setReload((n) => n + 1);
          onNavigate?.('exam', result.visitId);
        }
        return false;
      } catch (error) {
        if (!active) return false;
        setStartError(error);
        if (error instanceof ApiError && [401, 403, 404].includes(error.status))
          return false;
        throw error;
      }
    };
    const stop = pollWhileVisible(poll, 1000);
    return () => {
      active = false;
      stop();
      controller.abort();
    };
  }, [operation?.operationId, operation?.state, pollReload]);
  async function start() {
    if (starting || operation?.state === 'PENDING') return;
    if (!intent.current && selectedTicket)
      intent.current = {
        input: { ...selectedTicket },
        key: crypto.randomUUID(),
      };
    if (!intent.current) return;
    setStarting(true);
    setStartError(undefined);
    try {
      const result = await apiRef.current.start(
        intent.current.input,
        intent.current.key,
      );
      if (alive.current) setOperation(result);
    } catch (error) {
      if (alive.current) {
        // These responses definitively rejected the request before 202. A
        // corrected queue selection starts a new intention; ambiguous failures
        // preserve the original body/key so a committed start can be replayed.
        if (
          error instanceof ApiError &&
          [400, 401, 403, 404, 409, 422].includes(error.status)
        ) {
          intent.current = null;
        }
        setStartError(error);
      }
    } finally {
      if (alive.current) setStarting(false);
    }
  }
  const patient = detail ? patients?.[detail.visit.patientId] : undefined;
  const waitingTickets = (list.waitingTickets ?? []).filter(
    (ticket) => ticket.ticketId !== acceptedTicketId,
  );
  const receivingLocked =
    draftPending ||
    starting ||
    operation?.state === 'PENDING' ||
    Boolean(intent.current);
  const queueLocked = dirty || receivingLocked;
  const previewTicket =
    chosenTicket ??
    list.waitingTickets?.find(
      (ticket) => ticket.ticketId === selectedTicket?.ticketId,
    );
  const waitingPatient = previewTicket
    ? patients[previewTicket.patientId]
    : undefined;
  function changeView(next: 'exam' | 'treatment') {
    if (onNavigate) onNavigate(next, selected);
    else setView(next);
  }
  const choose = (id: string) => {
    if (dirty && id !== selected) setNextVisit(id);
    else {
      setSelected(id);
      onNavigate?.(view, id);
    }
  };
  return (
    <section className="clinical-feature huy-workspace">
      <header className="huy-page-heading">
        <div>
          <p className="huy-eyebrow">KHÁM VÀ ĐIỀU TRỊ</p>
          <h1>
            {view === 'exam' ? 'Bàn khám bác sĩ' : 'Chỉ định & kê đơn thuốc'}
          </h1>
          <p>
            {view === 'exam'
              ? 'Theo dõi hàng chờ, ghi nhận bệnh án và tiếp tục điều trị.'
              : 'Chỉ định xét nghiệm, kê đơn và hoàn tất lượt khám.'}
          </p>
        </div>
        <button
          className="huy-button secondary"
          type="button"
          onClick={() => {
            setPatientReload((n) => n + 1);
            setReload((n) => n + 1);
          }}
        >
          <RefreshCw size={16} aria-hidden="true" />
          Làm mới
        </button>
      </header>
      <div className="huy-view-switch" aria-label="Không gian bác sĩ">
        <button
          type="button"
          aria-pressed={view === 'exam'}
          disabled={view !== 'exam' && dirty}
          onClick={() => changeView('exam')}
        >
          <Stethoscope size={17} aria-hidden="true" />
          Bàn khám bác sĩ
        </button>
        <button
          type="button"
          aria-pressed={view === 'treatment'}
          disabled={!detail || dirty}
          onClick={() => changeView('treatment')}
        >
          <ClipboardList size={17} aria-hidden="true" />
          Chỉ định & kê đơn
        </button>
      </div>
      {startError !== undefined && (
        <Notice tone="error">
          {errorMessage(startError)}
          {operation?.state === 'PENDING' && (
            <button type="button" onClick={() => setPollReload((n) => n + 1)}>
              Kiểm tra lại trạng thái
            </button>
          )}
        </Notice>
      )}
      {operation?.state === 'PENDING' && (
        <Notice>
          Đang tiếp nhận lượt khám. Chờ hàng chờ xác nhận trước khi mở bệnh án.
        </Notice>
      )}
      {operation?.state === 'REJECTED' && (
        <Notice tone="error">
          Không nhận được lượt.{' '}
          {operation.reasonCode ?? 'Vui lòng chọn lại vé.'}
        </Notice>
      )}
      {detailError !== undefined && detail !== null && (
        <Notice tone="error">
          {errorMessage(detailError)} Đang giữ bản xác nhận gần nhất và nội dung
          chưa lưu.
          <button type="button" onClick={() => setDetailReload((n) => n + 1)}>
            Tải lại lượt khám
          </button>
        </Notice>
      )}
      <div
        className={
          view === 'exam' || !selected
            ? 'huy-doctor-grid'
            : 'huy-treatment-workspace'
        }
      >
        {(view === 'exam' || !selected) && (
          <aside
            className={
              'huy-paper huy-queue' + (!list.items.length ? ' is-empty' : '')
            }
          >
            <div className="huy-section-title">
              <h2>Lượt khám của bạn</h2>
              <span className="huy-count">
                {showingWaiting ? list.waitingTotal : list.total}
              </span>
            </div>
            {list.waitingTotal !== undefined && (
              <>
                <div
                  className="huy-queue-summary"
                  aria-label="Số lượt theo dữ liệu máy chủ"
                >
                  <div>
                    <strong>{list.waitingTotal}</strong>
                    <span>Chờ nhận khám</span>
                  </div>
                  <div>
                    <strong>{list.total}</strong>
                    <span>Đã nhận · Theo bộ lọc</span>
                  </div>
                </div>
                <div
                  className="huy-queue-tabs"
                  aria-label="Loại danh sách khám"
                >
                  {(['waiting', 'assigned'] as const).map((tab) => (
                    <button
                      type="button"
                      key={tab}
                      aria-pressed={showingWaiting === (tab === 'waiting')}
                      disabled={queueLocked}
                      onClick={() => {
                        setQueueTab(tab);
                        setPage(1);
                        if (tab === 'waiting') {
                          setSelected('');
                          onNavigate?.('exam', '');
                        } else setChosenTicket(null);
                      }}
                    >
                      {tab === 'waiting' ? 'Chờ nhận' : 'Đã nhận'}
                    </button>
                  ))}
                </div>
              </>
            )}
            {!showingWaiting && (
              <div className="huy-filter-pair">
                <label>
                  Ngày bắt đầu khám
                  <input
                    type="date"
                    disabled={queueLocked}
                    value={date}
                    onChange={(e) => {
                      setDate(e.target.value);
                      setPage(1);
                    }}
                  />
                </label>
                <label>
                  Trạng thái
                  <select
                    disabled={queueLocked}
                    value={state}
                    onChange={(e) => {
                      setState(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">Tất cả</option>
                    {Object.entries(labels).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {loading ? (
              <Loading />
            ) : listError ? (
              <Notice tone="error">{errorMessage(listError)}</Notice>
            ) : showingWaiting ? (
              waitingTickets.length ? (
                <ul className="huy-queue-list">
                  {waitingTickets.map((ticket) => (
                    <li key={ticket.ticketId}>
                      <button
                        type="button"
                        aria-pressed={
                          chosenTicket?.ticketId === ticket.ticketId
                        }
                        className={
                          chosenTicket?.ticketId === ticket.ticketId
                            ? 'selected'
                            : ''
                        }
                        disabled={queueLocked}
                        aria-label={'Chọn vé ' + ticket.ticketId}
                        onClick={() => {
                          setChosenTicket(ticket);
                          setSelected('');
                          setStartError(undefined);
                          setOperation(null);
                          onNavigate?.('exam', '');
                        }}
                      >
                        <span className="huy-queue-number" aria-hidden="true">
                          <Stethoscope size={20} />
                        </span>
                        <span>
                          <strong>
                            {patients[ticket.patientId]?.fullName ||
                              'Đang xác minh người bệnh'}
                          </strong>
                          <small>
                            {patientDemographics(patients[ticket.patientId])}
                          </small>
                          <small>
                            {ticket.ticketType === 'RETURN'
                              ? 'Quay lại sau xét nghiệm'
                              : 'Khám lần đầu'}
                          </small>
                          <span
                            className={
                              'huy-badge ' +
                              (ticket.state === 'CALLED' ? 'success' : 'info')
                            }
                          >
                            {ticket.state === 'CALLED'
                              ? 'Tiếp nhận đã gọi'
                              : 'Đang chờ'}
                          </span>
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>
                  Chưa có vé chờ nhận đã đồng bộ. Chọn Đã nhận để tiếp tục các
                  lượt đang xử lý.
                </Empty>
              )
            ) : !list.items.length ? (
              <Empty>
                Chưa có lượt khám được phân công phù hợp với bộ lọc. Lượt khám
                sẽ xuất hiện sau khi nhận vé do tiếp nhận chuyển sang.
              </Empty>
            ) : (
              <ul className="huy-queue-list">
                {list.items.map((v, i) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      className={selected === v.id ? 'selected' : ''}
                      aria-pressed={selected === v.id}
                      disabled={receivingLocked}
                      aria-label={
                        'Mở lượt ' + (patients?.[v.patientId]?.fullName || v.id)
                      }
                      onClick={() => choose(v.id)}
                    >
                      <span
                        className="huy-queue-number"
                        title="Thứ tự dòng, không phải số gọi khám"
                      >
                        {String((page - 1) * 20 + i + 1).padStart(2, '0')}
                      </span>
                      <span>
                        <strong>
                          {patients?.[v.patientId]?.fullName ||
                            'Thông tin người bệnh'}
                        </strong>
                        <small>
                          {patientDemographics(patients[v.patientId]) && (
                            <>
                              {patientDemographics(patients[v.patientId])}
                              <br />
                            </>
                          )}
                          {v.returnRound
                            ? 'Quay lại sau xét nghiệm'
                            : 'Khám lần đầu'}
                        </small>
                        <span
                          className={
                            'huy-badge ' +
                            (v.state === 'SIGNED' ? 'success' : 'info')
                          }
                        >
                          {labels[v.state]}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <nav className="huy-pagination" aria-label="Phân trang">
              <button
                type="button"
                disabled={loading || queueLocked || page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Trước
              </button>
              <span>Trang {page}</span>
              <button
                type="button"
                disabled={
                  loading ||
                  queueLocked ||
                  page * 20 >=
                    (showingWaiting ? list.waitingTotal! : list.total)
                }
                onClick={() => setPage((p) => p + 1)}
              >
                Sau
              </button>
            </nav>
            <div className="huy-queue-bottom">
              <p>
                {selectedTicket
                  ? 'Đối chiếu người bệnh trước khi nhận. Hàng chờ sẽ xác nhận lượt khám.'
                  : 'Chọn vé ở Chờ nhận để bắt đầu, hoặc mở lượt Đã nhận để tiếp tục khám.'}
              </p>
              {(showingWaiting || selectedTicket || intent.current) && (
                <button
                  className="huy-button"
                  type="button"
                  disabled={
                    starting ||
                    dirty ||
                    draftPending ||
                    (Boolean(patientApi && selectedTicket) &&
                      !waitingPatient?.fullName) ||
                    operation?.state === 'PENDING' ||
                    (!selectedTicket && !intent.current)
                  }
                  onClick={() => void start()}
                >
                  {starting
                    ? 'Đang gửi…'
                    : intent.current && startError && !operation
                      ? 'Thử lại yêu cầu nhận lượt'
                      : 'Nhận lượt khám'}
                  <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </aside>
        )}
        <div className="huy-visit-workspace">
          {detailLoading && !detail ? (
            <div className="huy-paper">
              <Loading>Đang tải lượt khám…</Loading>
            </div>
          ) : detailError && !detail ? (
            <Notice tone="error">
              {errorMessage(detailError)}
              <button
                type="button"
                onClick={() => setDetailReload((n) => n + 1)}
              >
                Tải lại lượt khám
              </button>
            </Notice>
          ) : detail ? (
            <>
              <section
                className={
                  'huy-paper huy-patient-summary ' +
                  (view === 'exam' ? 'exam' : '')
                }
              >
                <span className="huy-patient-avatar" aria-hidden="true">
                  <UserRound size={24} />
                </span>
                <div>
                  <h2>
                    {patient?.fullName ||
                      'Hồ sơ ' + shortId(detail.visit.patientId)}
                  </h2>
                  <p>
                    {patientDemographics(patient) && (
                      <>{patientDemographics(patient)} · </>
                    )}
                    Lượt {shortId(detail.visit.id)} ·{' '}
                    {detail.visit.returnRound
                      ? 'Quay lại sau xét nghiệm'
                      : 'Khám lần đầu'}
                  </p>
                  {unavailablePatients.includes(detail.visit.patientId) && (
                    <p role="status" className="huy-muted">
                      Chưa lấy được họ tên từ hồ sơ người bệnh. Cần đối chiếu
                      danh tính trước khi thao tác.
                    </p>
                  )}
                </div>
                <span
                  className={
                    'huy-badge ' +
                    (detail.visit.state === 'SIGNED' ? 'success' : 'info')
                  }
                >
                  {labels[detail.visit.state]}
                </span>
                {patient?.allergies && (
                  <span className="huy-badge danger">
                    Dị ứng {patient.allergies}
                  </span>
                )}
              </section>
              {patientApi && !patient?.fullName ? (
                <Notice>
                  {unavailablePatients.includes(detail.visit.patientId)
                    ? 'Chưa tải được thông tin người bệnh. Vui lòng thử lại để đối chiếu họ tên trước khi khám.'
                    : 'Đang xác minh thông tin người bệnh. Chỉ mở biểu mẫu khám khi đã đối chiếu được họ tên.'}
                  {unavailablePatients.includes(detail.visit.patientId) && (
                    <button
                      type="button"
                      onClick={() => setPatientReload((n) => n + 1)}
                    >
                      Tải lại thông tin người bệnh
                    </button>
                  )}
                </Notice>
              ) : view === 'exam' ? (
                <section className="huy-paper huy-exam-panel">
                  <div className="huy-visit-facts">
                    <div>
                      <small>Bắt đầu khám</small>
                      <strong>{timeLabel(detail.visit.startedAt)}</strong>
                    </div>
                    <div>
                      <small>Lượt khám</small>
                      <strong>
                        {detail.visit.returnRound ? 'Quay lại' : 'Lần đầu'}
                      </strong>
                    </div>
                    <div>
                      <small>Bệnh án</small>
                      <strong>
                        {detail.visit.state === 'SIGNED'
                          ? 'Đã ký'
                          : 'Đang cập nhật'}
                      </strong>
                    </div>
                  </div>
                  <div
                    className="huy-tabs"
                    role="tablist"
                    aria-label="Thông tin khám"
                  >
                    {(
                      [
                        ['exam', 'Khám lâm sàng'],
                        ['history', 'Lịch sử khám'],
                        ['results', 'Kết quả xét nghiệm'],
                      ] as const
                    ).map(([id, label]) => (
                      <button
                        type="button"
                        key={id}
                        role="tab"
                        id={'tab-' + id}
                        aria-selected={tab === id}
                        aria-controls={'panel-' + id}
                        onClick={() => setTab(id)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div
                    id="panel-exam"
                    role="tabpanel"
                    aria-labelledby="tab-exam"
                    hidden={tab !== 'exam'}
                  >
                    <DraftEditor
                      key={detail.visit.id}
                      api={api}
                      detail={detail}
                      onDirty={setDirty}
                      onPending={setDraftPending}
                      onContinue={() => changeView('treatment')}
                      onReload={() => setDetailReload((n) => n + 1)}
                      onSaved={() => {
                        setDetailReload((n) => n + 1);
                      }}
                    />
                  </div>
                  {tab === 'history' && (
                    <div
                      id="panel-history"
                      role="tabpanel"
                      aria-labelledby="tab-history"
                    >
                      {detail.visit.state === 'SIGNED' ? (
                        <Notice>
                          <p>
                            Lịch sử toàn bộ hồ sơ chỉ được mở khi có lượt khám
                            đang điều trị. Lượt này đã ký kết luận.
                          </p>
                          <button type="button" onClick={() => setTab('exam')}>
                            Xem bệnh án lượt này
                          </button>{' '}
                          <button
                            type="button"
                            onClick={() => changeView('treatment')}
                          >
                            Xem chỉ định và toa thuốc
                          </button>
                        </Notice>
                      ) : (
                        <MedicalHistory
                          api={api}
                          patientId={detail.visit.patientId}
                          patient={patient}
                        />
                      )}
                    </div>
                  )}
                  {tab === 'results' && (
                    <div
                      id="panel-results"
                      role="tabpanel"
                      aria-labelledby="tab-results"
                    >
                      {diagnosticApi ? (
                        <PublishedLabResults
                          api={diagnosticApi}
                          patientId={detail.visit.patientId}
                          patient={patient}
                        />
                      ) : (
                        <Empty>
                          Kết nối kết quả xét nghiệm chưa được cung cấp.
                        </Empty>
                      )}
                    </div>
                  )}
                </section>
              ) : api.treatment ? (
                <TreatmentPanel
                  key={detail.visit.id}
                  api={api.treatment}
                  diagnosticApi={diagnosticApi}
                  detail={detail}
                  patient={patient}
                  onDirty={setDirty}
                  onChanged={(change) => {
                    setDetailReload((n) => n + 1);
                    if (change !== 'prescription') setReload((n) => n + 1);
                  }}
                />
              ) : (
                <Empty>Kết nối chỉ định và kê đơn chưa sẵn sàng.</Empty>
              )}
            </>
          ) : previewTicket ? (
            <section className="huy-paper huy-route-empty">
              <p className="huy-eyebrow">VÉ CHỜ NHẬN KHÁM</p>
              <h2>{waitingPatient?.fullName || 'Đang xác minh người bệnh'}</h2>
              <p>{patientDemographics(waitingPatient)}</p>
              <p>
                {previewTicket.ticketType === 'RETURN'
                  ? 'Quay lại sau xét nghiệm'
                  : 'Khám lần đầu'}{' '}
                ·{' '}
                {previewTicket.state === 'CALLED'
                  ? 'Tiếp nhận đã gọi'
                  : 'Đang chờ nhận'}
              </p>
              <p>
                Đối chiếu họ tên và ngày sinh với người bệnh, sau đó chọn “Nhận
                lượt khám” bên trái để mở bệnh án.
              </p>
              {unavailablePatients.includes(previewTicket.patientId) && (
                <Notice tone="error">
                  Chưa đọc được thông tin người bệnh. Hãy làm mới và kiểm tra
                  quyền truy cập trước khi nhận lượt.
                </Notice>
              )}
            </section>
          ) : (
            <section className="huy-paper huy-route-empty">
              <h2>
                {view === 'treatment'
                  ? 'Chọn lượt khám để chỉ định và kê đơn'
                  : 'Bắt đầu từ lượt khám được phân công'}
              </h2>
              <p>
                Chọn một lượt khám trong danh sách bên trái để xem thông tin
                đúng người bệnh.
              </p>
              <ol>
                <li>
                  Chọn đúng người bệnh trong Chờ nhận, sau đó nhận lượt khám.
                </li>
                <li>Mở lượt khám, ghi nhận triệu chứng và lưu bệnh án.</li>
                <li>
                  Chuyển sang chỉ định xét nghiệm hoặc kê đơn cho lượt đang mở.
                </li>
              </ol>
              {view === 'treatment' && (
                <button
                  type="button"
                  className="huy-button secondary"
                  onClick={() => changeView('exam')}
                >
                  Về bàn khám để chọn lượt
                </button>
              )}
            </section>
          )}
        </div>
      </div>
      {nextVisit && (
        <ConfirmDialog
          title="Chuyển lượt khám?"
          onClose={() => setNextVisit('')}
          onConfirm={() => {
            setDirty(false);
            setSelected(nextVisit);
            onNavigate?.(view, nextVisit);
            setNextVisit('');
          }}
        >
          <p>
            Nội dung khám chưa lưu sẽ được bỏ. Bạn có thể quay lại để lưu trước
            khi chuyển.
          </p>
        </ConfirmDialog>
      )}
    </section>
  );
}
