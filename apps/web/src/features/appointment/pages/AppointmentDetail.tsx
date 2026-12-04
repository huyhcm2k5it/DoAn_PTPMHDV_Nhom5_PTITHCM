import { appointmentLabels, formatAppointmentTime } from '../display';
import { useEffect, useRef, useState } from 'react';
import type { PatientApi } from '../../patient/types';
import type { CatalogApi } from '../../catalog/types';
import { useAppointmentCatalog } from '../useAppointmentCatalog';
import { AppointmentIdentity } from '../AppointmentIdentity';
import { safePatientReturnTo } from '../../../shared/patientNavigation';
import { chargeLabels, chargeSyncLabels } from '../display';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import type { AppointmentApi, AvailableSlot } from '../types';
import { Loading } from '../../../shared/ui/Loading';
import { ErrorPanel } from '../../../shared/ui/ErrorPanel';
import { useAppointmentPolling } from '../hooks/useAppointmentPolling';

import { AppointmentRecords } from './AppointmentRecords';
import type { ClinicalApi } from '../../clinical/types';
import type { DiagnosticApi } from '../../diagnostic/types';
import { RescheduleAppointment } from './RescheduleAppointment';

const refundLabels: Record<string, string> = {
  PENDING_SYNC: 'Đang đồng bộ yêu cầu hoàn tiền',
  REQUESTED: 'Đã yêu cầu hoàn tiền',
  SUCCEEDED: 'Đã hoàn tiền',
  FAILED: 'Hoàn tiền thất bại',
  NONE: 'Đã hủy, chưa thu phí',
};

export function AppointmentDetail(
  props: Parameters<typeof AppointmentDetailContent>[0],
) {
  const { appointmentId } = useParams();
  return <AppointmentDetailContent key={appointmentId} {...props} />;
}

function AppointmentDetailContent({
  api,
  mode,
  records,
  patientApi,
  catalog,
}: {
  api: AppointmentApi;
  patientApi?: PatientApi;
  catalog?: CatalogApi;
  mode?: 'reschedule' | 'cancel';
  records?: { clinical: ClinicalApi; diagnostic: DiagnosticApi };
}) {
  const labels = useAppointmentCatalog(catalog);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const requestedBack = safePatientReturnTo(params.get('returnTo'));
  const back = requestedBack?.startsWith('/patient/appointments?')
    ? requestedBack
    : '/patient/appointments';
  const context = 'returnTo=' + encodeURIComponent(back);
  const { appointmentId = '' } = useParams();
  const { data, error, retry } = useAppointmentPolling(api, appointmentId);
  const [reasonCode, setReasonCode] = useState('PATIENT_REQUEST');
  const [newSlotId, setNewSlotId] = useState('');
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<AvailableSlot[]>();
  const [searching, setSearching] = useState(false);
  const [actionError, setActionError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const intention = useRef<{ signature: string; key: string } | null>(null);
  const alive = useRef(true);
  const slotRequest = useRef<AbortController | undefined>(undefined);
  const [clock, setClock] = useState(Date.now);
  useEffect(() => {
    alive.current = true;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => {
      alive.current = false;
      window.clearInterval(timer);
      slotRequest.current?.abort();
    };
  }, []);
  const currentStart = data?.appointment?.startAt;
  useEffect(() => {
    if (mode !== 'reschedule' || typeof currentStart !== 'string') return;
    const start = new Date(currentStart);
    if (Number.isFinite(start.getTime()))
      setDate(
        (value) =>
          value ||
          new Intl.DateTimeFormat('sv-SE', {
            timeZone: 'Asia/Ho_Chi_Minh',
          }).format(start),
      );
  }, [mode, currentStart]);
  function mutationKey(signature: string) {
    if (intention.current?.signature !== signature)
      intention.current = { signature, key: crypto.randomUUID() };
    return intention.current.key;
  }

  if (error != null) {
    return (
      <section className="page-content">
        <ErrorPanel error={error} onRetry={retry} />
      </section>
    );
  }
  if (!data) {
    return (
      <section className="page-content">
        <Loading label="Đang tải lịch hẹn" />
      </section>
    );
  }

  const appointment = data.appointment ?? {};
  const appointmentState = String(appointment.state ?? data.state);
  const version = Number(appointment.version ?? 0);
  const refund = String(data.refundStatus ?? appointment.refundStatus ?? '');
  const refundLabel = refundLabels[refund] ?? (refund || 'Chưa phát sinh');
  const patientId =
    typeof appointment.patientId === 'string' ? appointment.patientId : '';
  const tab = params.get('tab');
  const recordTab = tab === 'lab' || tab === 'prescription' ? tab : undefined;

  const detailPath =
    '/patient/appointments/' + encodeURIComponent(appointmentId);
  const startMs =
    typeof appointment.startAt === 'string'
      ? Date.parse(appointment.startAt)
      : NaN;
  const withinWindow =
    Number.isFinite(startMs) && startMs - clock >= 2 * 60 * 60 * 1000;
  const windowMessage = Number.isFinite(startMs)
    ? 'Chỉ được đổi hoặc hủy lịch trước giờ khám ít nhất 2 giờ.'
    : 'Chưa có giờ khám hợp lệ để xác nhận quyền đổi hoặc hủy lịch.';
  function checkWindow() {
    if (Number.isFinite(startMs) && startMs - Date.now() >= 2 * 60 * 60 * 1000)
      return true;
    setClock(Date.now());
    setActionError(new Error(windowMessage));
    return false;
  }
  const canCancel =
    ['PENDING_PAYMENT', 'CONFIRMED'].includes(appointmentState) &&
    Boolean(api.cancel && version) &&
    withinWindow;
  const canReschedule =
    appointmentState === 'CONFIRMED' &&
    Boolean(api.reschedule && version) &&
    withinWindow;
  async function findSlots(event: React.FormEvent) {
    event.preventDefault();
    if (
      typeof appointment.doctorId !== 'string' ||
      typeof appointment.serviceId !== 'string'
    )
      return;
    slotRequest.current?.abort();
    const controller = new AbortController();
    slotRequest.current = controller;
    setSearching(true);
    setNewSlotId('');
    setSlots(undefined);
    setActionError(undefined);
    try {
      const available = await api.listAvailable(
        {
          doctorId: appointment.doctorId,
          serviceId: appointment.serviceId,
          date,
        },
        controller.signal,
      );
      if (!alive.current || controller.signal.aborted) return;
      setSlots(
        available.filter(
          (slot) =>
            slot.slotId !== appointment.slotId &&
            slot.remainingCapacity > 0 &&
            Date.parse(slot.startAt) > Date.now(),
        ),
      );
    } catch (caught) {
      if (alive.current && !controller.signal.aborted) setActionError(caught);
    } finally {
      if (alive.current && !controller.signal.aborted) setSearching(false);
    }
  }
  async function cancel() {
    if (busy || !canCancel || !checkWindow()) return;
    setBusy(true);
    setActionError(undefined);
    try {
      await api.cancel?.(
        appointmentId,
        { reasonCode, expectedVersion: version },
        mutationKey(
          JSON.stringify([appointmentId, 'cancel', reasonCode, version]),
        ),
      );
      if (!alive.current) return;
      navigate(detailPath + '?' + context, { replace: true });
      retry();
    } catch (caught) {
      if (alive.current)
        setActionError(
          ['CANCELLATION_WINDOW_CLOSED', 'RESCHEDULE_WINDOW_CLOSED'].includes(
            (caught as { code?: string })?.code ?? '',
          )
            ? new Error(windowMessage)
            : caught,
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  async function reschedule() {
    if (busy || !canReschedule || !newSlotId || !checkWindow()) return;
    setBusy(true);
    setActionError(undefined);
    try {
      await api.reschedule?.(
        appointmentId,
        { newSlotId, expectedVersion: version },
        mutationKey(
          JSON.stringify([appointmentId, 'reschedule', newSlotId, version]),
        ),
      );
      if (!alive.current) return;
      navigate(detailPath + '?' + context, { replace: true });
      retry();
    } catch (caught) {
      if (alive.current)
        setActionError(
          ['CANCELLATION_WINDOW_CLOSED', 'RESCHEDULE_WINDOW_CLOSED'].includes(
            (caught as { code?: string })?.code ?? '',
          )
            ? new Error(windowMessage)
            : caught,
        );
    } finally {
      if (alive.current) setBusy(false);
    }
  }

  if (mode === 'reschedule')
    return (
      <section className="page-content quan-workflow reschedule-page">
        <Link className="back-link" to={detailPath + '?' + context}>
          ← Chi tiết lịch khám
        </Link>
        <header className="page-heading">
          <div>
            <p className="eyebrow">QUẢN LÝ LỊCH HẸN</p>
            <h1>Đổi lịch khám</h1>
            <p>
              Chọn thời gian mới cho lịch #
              {data.appointmentId.slice(0, 8).toUpperCase()}.
            </p>
          </div>
          <span className="status-pill">
            {appointmentLabels[appointmentState] ?? appointmentState}
          </span>
        </header>
        {canReschedule ? (
          <RescheduleAppointment
            currentTime={appointment.startAt}
            identity={
              <AppointmentIdentity
                appointment={appointment}
                labels={labels}
                patientApi={patientApi}
                detailsId="reschedule-summary-fields"
              />
            }
            paymentLabel={
              chargeLabels[data.chargeStatus ?? 'PENDING'] ??
              'Đang kiểm tra thanh toán'
            }
            date={date}
            slots={slots}
            selectedId={newSlotId}
            searching={searching}
            busy={busy}
            error={actionError}
            back={detailPath + '?' + context}
            onDate={(value) => {
              slotRequest.current?.abort();
              setSearching(false);
              setDate(value);
              setNewSlotId('');
              setSlots(undefined);
              setActionError(undefined);
            }}
            onSelect={setNewSlotId}
            onSearch={findSlots}
            onConfirm={() => void reschedule()}
          />
        ) : (
          <div className="state-card" role="status">
            <h2>Lịch này chưa thể thay đổi</h2>
            <p>
              {!withinWindow
                ? windowMessage
                : 'Trạng thái hiện tại không cho phép thao tác này.'}
            </p>
            <Link to={detailPath + '?' + context}>Xem chi tiết lịch khám</Link>
          </div>
        )}
      </section>
    );

  return (
    <section className="page-content quan-workflow">
      <Link className="back-link" to={back}>
        ← Lịch hẹn
      </Link>
      <div className="page-heading">
        <div>
          <p className="eyebrow">CHI TIẾT LỊCH HẸN</p>
          <h1>
            {mode === 'cancel'
              ? 'Hủy lịch khám'
              : mode === 'reschedule'
                ? 'Đổi lịch khám'
                : 'Chi tiết lịch khám'}
          </h1>
          <p>Mã lịch #{data.appointmentId.slice(0, 8).toUpperCase()}</p>
        </div>
        <span
          className="status-pill"
          title={appointmentLabels[appointmentState]}
        >
          {appointmentLabels[appointmentState] ?? appointmentState}
        </span>
      </div>
      <AppointmentIdentity
        appointment={appointment}
        labels={labels}
        patientApi={patientApi}
      />
      {!mode && records && patientId && (
        <nav className="quan-record-tabs" aria-label="Nội dung lịch khám">
          <Link
            aria-current={!recordTab ? 'page' : undefined}
            to={detailPath + '?' + context}
          >
            Lịch hẹn của tôi
          </Link>
          <Link
            aria-current={recordTab === 'lab' ? 'page' : undefined}
            to={detailPath + '?tab=lab&' + context}
          >
            Kết quả xét nghiệm
          </Link>
          <Link
            aria-current={recordTab === 'prescription' ? 'page' : undefined}
            to={detailPath + '?tab=prescription&' + context}
          >
            Đơn thuốc
          </Link>
        </nav>
      )}
      {!mode && records && patientId && recordTab ? (
        <AppointmentRecords
          key={appointmentId + recordTab}
          appointmentId={appointmentId}
          patientId={patientId}
          returnTo={detailPath + '?' + context}
          view={recordTab}
          {...records}
        />
      ) : (
        <>
          <section className="state-card appointment-payment">
            <h2>Thời gian và thanh toán</h2>
            <dl className="detail-grid">
              <div>
                <dt>Thời gian khám</dt>
                <dd>{formatAppointmentTime(appointment.startAt)}</dd>
              </div>
              <div>
                <dt>Đồng bộ phí</dt>
                <dd>
                  {chargeSyncLabels[
                    typeof data.chargeSync === 'object'
                      ? data.chargeSync?.state
                      : (data.chargeSync ?? 'PENDING')
                  ] ?? 'Đang kiểm tra đồng bộ'}
                </dd>
              </div>
              <div>
                <dt>Trạng thái phí</dt>
                <dd>
                  {chargeLabels[data.chargeStatus ?? 'PENDING'] ??
                    'Đang kiểm tra thanh toán'}
                </dd>
              </div>
              <div>
                <dt>Trạng thái hoàn</dt>
                <dd>
                  {appointmentState === 'CANCELLED'
                    ? refundLabel
                    : 'Chưa phát sinh'}
                </dd>
              </div>
            </dl>
            <details className="appointment-reference">
              <summary>Mã đối chiếu lịch và hồ sơ</summary>
              <p>Mã lịch: {data.appointmentId}</p>
              <p>Mã hồ sơ: {String(appointment.patientId ?? 'Chưa có')}</p>
            </details>
          </section>
          {(data.chargeStatus === 'REJECTED' ||
            (typeof data.chargeSync === 'object'
              ? data.chargeSync?.state
              : data.chargeSync) === 'REJECTED') && (
            <p role="status">
              Khoản thu bị từ chối. Vui lòng liên hệ quầy tiếp nhận để được kiểm
              tra trước khi thanh toán.
            </p>
          )}
          {appointmentState === 'CANCELLED' &&
            ['PENDING_SYNC', 'REQUESTED', 'FAILED'].includes(refund) && (
              <button
                type="button"
                className="button button-secondary"
                onClick={retry}
              >
                Cập nhật kết quả hoàn tiền
              </button>
            )}
          {actionError != null && (
            <ErrorPanel
              error={actionError}
              onRetry={() => setActionError(undefined)}
            />
          )}
          {!mode &&
            ['CONFIRMED', 'PENDING_PAYMENT'].includes(appointmentState) && (
              <p className="field-hint" role="status">
                {windowMessage}
              </p>
            )}
          {!mode && (
            <div className="quan-actions">
              {canReschedule && (
                <Link
                  className="button button-secondary"
                  to={detailPath + '/reschedule?' + context}
                >
                  Đổi lịch
                </Link>
              )}
              {canCancel && (
                <Link
                  className="button button-secondary"
                  to={detailPath + '/cancel?' + context}
                >
                  Hủy lịch
                </Link>
              )}
            </div>
          )}
          {mode === 'cancel' && canCancel && (
            <form
              className="state-card quan-review"
              onSubmit={(event) => {
                event.preventDefault();
                void cancel();
              }}
            >
              <label>
                Lý do hủy
                <select
                  value={reasonCode}
                  onChange={(event) => setReasonCode(event.target.value)}
                >
                  <option value="PATIENT_REQUEST">
                    Thay đổi kế hoạch cá nhân
                  </option>
                  <option value="HEALTH_REASON">Lý do sức khỏe</option>
                  <option value="OTHER">Lý do khác</option>
                </select>
              </label>
              <div className="quan-actions">
                <Link to={detailPath + '?' + context}>Quay lại</Link>
                <button className="button quan-danger" disabled={busy}>
                  Xác nhận hủy lịch
                </button>
              </div>
            </form>
          )}
          {mode === 'cancel' && !canCancel && (
            <p role="status">
              {!withinWindow
                ? windowMessage
                : 'Trạng thái hiện tại không cho phép thao tác này.'}{' '}
              <Link to={detailPath + '?' + context}>
                Xem chi tiết lịch khám
              </Link>
            </p>
          )}
        </>
      )}
    </section>
  );
}
