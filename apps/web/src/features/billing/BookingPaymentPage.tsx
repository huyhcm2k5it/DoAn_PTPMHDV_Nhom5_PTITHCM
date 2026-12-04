import { useEffect, useRef, useState } from 'react';
import {
  Link,
  useLocation,
  useNavigate,
  useSearchParams,
} from 'react-router-dom';
import {
  CircleCheck,
  Clock3,
  Info,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import type { AppointmentApi } from '../appointment/types';
import { formatAppointmentTime } from '../appointment/display';
import type { BillingApi } from './types';
import {
  useBookingPayment,
  type BookingMode,
  type PaymentPhase,
} from './useBookingPayment';
import './booking-payment.css';

type BookingSelection = {
  holdId?: string;
  patientId?: string;
  expiresAt?: string;
  amountVnd?: number;
  startAt?: string;
  patientName?: string;
  doctorName?: string;
  serviceName?: string;
  departmentName?: string;
  timeSlot?: string;
  returnTo?: string;
};
type Props = {
  api: AppointmentApi;
  billingApi?: BillingApi;
  onRedirect?: (url: string) => void;
  mode?: BookingMode;
};
const money = (amount: number) => `${amount.toLocaleString('vi-VN')} đ`;
const titles: Record<PaymentPhase, string> = {
  idle: 'Chờ thanh toán',
  creating: 'Đang tạo lịch khám',
  preparing: 'Đang tạo khoản thu',
  ready: 'Chờ thanh toán',
  processing: 'Đang xử lý thanh toán',
  waiting_counter: 'Lịch chờ thanh toán tại quầy',
  confirmed: 'Lịch đã xác nhận',
  failed: 'Thanh toán thất bại',
  reconciling: 'Đang đối soát thanh toán',
  expired: 'Đã hết hạn thanh toán',
  cancelled: 'Lịch đã hủy',
  error: 'Chưa thể hoàn tất thao tác',
  created: 'Đã tạo lịch chờ thanh toán',
};
const notes: Record<PaymentPhase, string> = {
  idle: 'Chỉ xác nhận lịch sau khi hệ thống xác nhận đã thu.',
  creating: 'Đang tạo lịch khám từ khung giờ bạn đã giữ. Vui lòng chờ.',
  preparing: 'Lịch đã tạo. Đang chờ khoản thu đồng bộ từ hệ thống viện phí.',
  ready: 'Khoản thu đã sẵn sàng. Chọn phương thức để tiếp tục thanh toán.',
  processing: 'Đang chờ kết quả từ hệ thống. Không tạo giao dịch mới.',
  waiting_counter:
    'Lịch đang chờ thanh toán · Chưa xác nhận · Chưa cấp số khám.',
  confirmed: 'Phí khám đã thanh toán. Lịch khám đã được hệ thống xác nhận.',
  failed:
    'Giao dịch thất bại. Bạn có thể thử lại hoặc chọn thanh toán tại quầy.',
  reconciling:
    'Kết quả giao dịch chưa được xác nhận. Kiểm tra trạng thái, không thanh toán lại.',
  expired: 'Thời hạn thanh toán đã kết thúc. Chọn lại khung giờ để đặt khám.',
  cancelled:
    'Lịch này đã bị hủy. Mở chi tiết lịch để kiểm tra trạng thái phí và hoàn tiền.',
  error:
    'Chưa thể thực hiện yêu cầu. Thông tin đã nhập được giữ lại để bạn kiểm tra.',
  created:
    'Lịch đã tạo và đang chờ thanh toán. Mở chi tiết lịch để theo dõi khoản thu.',
};

export function BookingPaymentPage(props: Props) {
  const [params] = useSearchParams();
  const raw: unknown = useLocation().state;
  const details =
    raw && typeof raw === 'object' ? (raw as BookingSelection) : undefined;
  const patientId = params.get('patientId') || '';
  const holdId = params.get('holdId') || '';
  if (
    !patientId ||
    !holdId ||
    details?.patientId !== patientId ||
    details.holdId !== holdId ||
    !Number.isFinite(Date.parse(details.expiresAt || '')) ||
    !Number.isSafeInteger(details.amountVnd) ||
    details.amountVnd! < 0
  ) {
    return (
      <section
        className="page-content hqh-payment"
        aria-labelledby="payment-missing-heading"
      >
        <span className="page-eyebrow">CHĂM SÓC SỨC KHỎE</span>
        <h1 id="payment-missing-heading">Thiếu thông tin giữ chỗ</h1>
        <p>
          Vui lòng chọn hồ sơ và khung giờ khám trước khi xác nhận thanh toán.
        </p>
        <Link
          className="hp-button hp-button-inline"
          to="/patient/appointments/new"
        >
          Quay lại tra cứu
        </Link>
      </section>
    );
  }
  return (
    <PaymentScreen
      key={`${patientId}:${holdId}:${props.mode ?? 'patient'}`}
      {...props}
      patientId={patientId}
      holdId={holdId}
      details={details}
    />
  );
}

function PaymentScreen({
  api,
  billingApi,
  onRedirect,
  mode = 'patient',
  patientId,
  holdId,
  details,
}: Props & {
  patientId: string;
  holdId: string;
  details: BookingSelection;
}) {
  const payment = useBookingPayment({
    api,
    billingApi,
    patientId,
    holdId,
    onRedirect,
    mode,
  });
  const assisted = mode === 'assisted';
  const [copyNote, setCopyNote] = useState('');
  const navigate = useNavigate();
  const releaseKey = useRef(crypto.randomUUID());
  const releasing = useRef(false);
  const releaseRequest = useRef<AbortController | null>(null);
  const [releaseBusy, setReleaseBusy] = useState(false);
  const [releaseError, setReleaseError] = useState<unknown>();
  useEffect(() => () => releaseRequest.current?.abort(), []);
  const [agreed, setAgreed] = useState(false);
  const [now, setNow] = useState(Date.now);
  // Appointment has its own payment deadline; a consumed hold no longer controls it.
  const deadline =
    payment.deadline ??
    (!payment.appointmentId ? details.expiresAt : undefined);
  const expiry = Date.parse(deadline || '');
  useEffect(() => {
    if (
      !Number.isFinite(expiry) ||
      ['confirmed', 'expired', 'cancelled'].includes(payment.phase)
    )
      return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiry, payment.phase]);
  const seconds = Math.max(0, Math.ceil((expiry - now) / 1000));
  const holdExpired =
    !payment.appointmentId &&
    !payment.creationPending &&
    Number.isFinite(expiry) &&
    seconds === 0;
  const deadlinePassed = Number.isFinite(expiry) && seconds === 0;
  const phase = holdExpired ? 'expired' : payment.phase;
  const busy = ['creating', 'preparing', 'processing'].includes(payment.phase);
  const terminal = ['confirmed', 'expired', 'cancelled'].includes(phase);
  const canChoose =
    !terminal && ['idle', 'ready', 'failed', 'error'].includes(phase);
  const canPay = canChoose && (!deadlinePassed || payment.creationPending);
  const amount =
    payment.charge?.amountVnd ??
    (phase === 'confirmed' ? undefined : details.amountVnd);
  const amountLabel =
    amount === undefined ? 'Chưa có số tiền xác minh' : money(amount);
  useEffect(() => setAgreed(false), [amount]);
  const back =
    details.returnTo === '/patient/appointments/new' ||
    details.returnTo?.startsWith('/patient/appointments/new?') ||
    details.returnTo === '/staff/reception?tab=r02'
      ? details.returnTo
      : '/patient/appointments/new';
  async function changeSelection() {
    if (
      releasing.current ||
      payment.working ||
      payment.appointmentId ||
      payment.creationPending
    )
      return;
    releasing.current = true;
    setReleaseBusy(true);
    setReleaseError(undefined);
    const controller = new AbortController();
    releaseRequest.current = controller;
    try {
      await api.releaseHold(holdId, releaseKey.current, controller.signal);
      if (!controller.signal.aborted) navigate(back);
    } catch (error) {
      if (!controller.signal.aborted) setReleaseError(error);
    } finally {
      releasing.current = false;
      if (!controller.signal.aborted) setReleaseBusy(false);
    }
  }
  const appointmentUrl = payment.appointmentId
    ? `/patient/appointments/${encodeURIComponent(payment.appointmentId)}`
    : undefined;
  const failed = ['failed', 'expired', 'cancelled', 'error'].includes(phase);
  const pending = ['reconciling', 'waiting_counter', 'preparing'].includes(
    phase,
  );
  const StatusIcon =
    phase === 'confirmed'
      ? CircleCheck
      : failed
        ? TriangleAlert
        : busy
          ? LoaderCircle
          : pending
            ? Clock3
            : Info;
  const failure = (releaseError ?? payment.error) as
    { status?: number; message?: string; correlationId?: string } | undefined;
  const failureMessage =
    failure?.status === 403
      ? assisted
        ? 'Tài khoản không có quyền đặt hoặc xem lịch này.'
        : 'Tài khoản không có quyền thanh toán khoản thu này.'
      : failure?.status === 401
        ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'
        : failure?.message;
  const denied = failure?.status === 401 || failure?.status === 403;
  const statusTitle =
    assisted && phase === 'idle'
      ? 'Chờ xác nhận đặt hộ'
      : phase === 'idle' && payment.method === 'counter'
        ? 'Thanh toán tại quầy'
        : titles[phase];
  const note =
    payment.message ||
    (assisted && phase === 'idle'
      ? 'Kiểm tra người khám và khung giờ, sau đó tạo lịch chờ thu tại quầy.'
      : phase === 'idle' && payment.method === 'counter'
        ? 'Lịch chờ thanh toán tại quầy. Chưa xác nhận cho tới khi hoàn tất thu phí.'
        : notes[phase]);

  return (
    <section
      className="page-content hqh-payment"
      aria-labelledby="payment-heading"
    >
      <header className="hp-heading">
        <span className="page-eyebrow">CHĂM SÓC SỨC KHỎE</span>
        <h1 id="payment-heading">
          {assisted ? 'Xác nhận đặt lịch hộ' : 'Xác nhận & thanh toán'}
        </h1>
        <p>
          {!assisted && phase === 'idle' && payment.method === 'stripe'
            ? 'Kiểm tra thông tin trước khi chuyển sang Stripe thanh toán.'
            : `${statusTitle}${payment.appointmentId ? ` · ${payment.appointmentId}` : ''} · ${details.patientName || 'Hồ sơ đã chọn'}`}
        </p>
      </header>
      <div className="hp-layout">
        <div className="hp-main">
          <article className="hp-card" aria-labelledby="hp-appointment-heading">
            <div className="hp-card-heading">
              <h2 id="hp-appointment-heading">Thông tin lịch khám</h2>
              <span
                className={`hp-badge ${phase === 'confirmed' ? 'is-success' : failed ? 'is-danger' : pending || payment.method === 'counter' ? 'is-warning' : ''}`}
              >
                {statusTitle}
              </span>
            </div>
            <dl className="hp-details">
              <div>
                <dt>Bệnh nhân</dt>
                <dd>{details.patientName || '—'}</dd>
              </div>
              <div>
                <dt>Bác sĩ</dt>
                <dd>{details.doctorName || '—'}</dd>
              </div>
              <div>
                <dt>Chuyên khoa</dt>
                <dd>{details.departmentName || '—'}</dd>
              </div>
              {details.serviceName && (
                <div>
                  <dt>Dịch vụ khám</dt>
                  <dd>{details.serviceName}</dd>
                </div>
              )}
              <div>
                <dt>Thời gian</dt>
                <dd>
                  {details.timeSlot ||
                    (details.startAt
                      ? formatAppointmentTime(details.startAt)
                      : '—')}
                </dd>
              </div>
            </dl>
          </article>
          {assisted ? (
            <article className="hp-card" aria-labelledby="hp-handoff-heading">
              <h2 id="hp-handoff-heading">Bàn giao quầy thu ngân</h2>
              <p>
                Tạo lịch chờ thu, sau đó chuyển mã lịch cho thu ngân để tra cứu
                và thu phí. Chỉ tiếp nhận sau khi lịch đã được xác nhận.
              </p>
              {payment.appointmentId && (
                <>
                  <p>Mã lịch khám</p>
                  <output
                    aria-label="Mã lịch chờ thu"
                    style={{ display: 'block', overflowWrap: 'anywhere' }}
                  >
                    {payment.appointmentId}
                  </output>
                  <button
                    type="button"
                    className="hp-text-button"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(
                          payment.appointmentId!,
                        );
                        setCopyNote('Đã sao chép mã lịch.');
                      } catch {
                        setCopyNote(
                          'Chọn mã lịch phía trên để sao chép thủ công.',
                        );
                      }
                    }}
                  >
                    Sao chép mã lịch
                  </button>
                  {copyNote && <p role="status">{copyNote}</p>}
                  <p>
                    <Link
                      className="hp-text-button"
                      to="/staff/reception?tab=r02"
                    >
                      Về bàn tiếp nhận
                    </Link>
                  </p>
                </>
              )}
            </article>
          ) : (
            <article className="hp-card" aria-labelledby="hp-method-heading">
              <h2 id="hp-method-heading">Chọn phương thức thanh toán</h2>
              <fieldset
                className="hp-methods"
                disabled={!canChoose || releaseBusy}
              >
                <legend className="hp-sr-only">Phương thức thanh toán</legend>
                <label
                  className={`hp-method ${payment.method === 'stripe' ? 'is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="booking-payment-method"
                    value="stripe"
                    checked={payment.method === 'stripe'}
                    onChange={() => payment.setMethod('stripe')}
                  />
                  <span>
                    <strong>Thanh toán trực tuyến (Stripe)</strong>
                    <small>Thẻ quốc tế qua cổng Stripe Sandbox</small>
                  </span>
                </label>
                <label
                  className={`hp-method ${payment.method === 'counter' ? 'is-selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="booking-payment-method"
                    value="counter"
                    disabled={payment.hasUnresolvedIntent}
                    checked={payment.method === 'counter'}
                    onChange={() => payment.setMethod('counter')}
                  />
                  <span>
                    <strong>Thanh toán tại quầy</strong>
                    <small>Lịch chờ thanh toán tại quầy</small>
                  </span>
                </label>
              </fieldset>
              <p className="hp-method-note">
                {payment.method === 'stripe'
                  ? 'Bạn sẽ được chuyển sang trang Stripe Checkout để thanh toán an toàn.'
                  : 'Đến quầy thu ngân để hoàn tất phí khám trong thời hạn thanh toán.'}
              </p>
            </article>
          )}
          <div
            className={`hp-status ${phase === 'confirmed' ? 'is-success' : failed ? 'is-danger' : pending ? 'is-warning' : ''}`}
            role={failed ? 'alert' : 'status'}
            aria-live="polite"
            aria-atomic="true"
          >
            <StatusIcon
              size={20}
              className={busy ? 'hp-spinner' : ''}
              aria-hidden="true"
            />
            <div>
              <strong>{statusTitle}</strong>
              <p>{note}</p>
              {failureMessage && <p>{failureMessage}</p>}
              {failure?.correlationId && (
                <small>Mã tra cứu: {failure.correlationId}</small>
              )}
              {payment.charge && (
                <small>Mã khoản thu: {payment.charge.id}</small>
              )}
            </div>
          </div>
          {phase === 'failed' && payment.method !== 'counter' && !denied && (
            <button
              type="button"
              className="hp-text-button"
              onClick={() => void payment.useCounter()}
            >
              Chuyển sang thanh toán tại quầy
            </button>
          )}
        </div>
        <aside
          className="hp-card hp-summary"
          aria-label="Tổng quan thanh toán"
          aria-busy={busy}
        >
          <div
            className={`hp-countdown ${phase === 'confirmed' ? 'is-success' : phase === 'expired' ? 'is-danger' : 'is-warning'}`}
          >
            <span>
              {phase === 'confirmed'
                ? 'Phí khám đã thanh toán'
                : phase === 'cancelled'
                  ? 'Lịch đã hủy'
                  : phase === 'expired'
                    ? 'Đã hết hạn thanh toán'
                    : payment.appointmentId
                      ? 'Thời hạn thanh toán'
                      : 'Giữ chỗ · Còn lại'}
            </span>
            <strong>
              {phase === 'confirmed'
                ? amountLabel
                : phase === 'cancelled'
                  ? 'Đã hủy'
                  : phase === 'expired'
                    ? '00:00'
                    : Number.isFinite(expiry)
                      ? `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
                      : 'Đang cập nhật'}
            </strong>
          </div>
          <h2>Chi tiết thanh toán</h2>
          <dl className="hp-breakdown">
            <div>
              <dt>Phí khám</dt>
              <dd>{amountLabel}</dd>
            </div>
            <div>
              <dt>Giảm trừ BHYT</dt>
              <dd>Chưa áp dụng</dd>
            </div>
            <div>
              <dt>Phí dịch vụ</dt>
              <dd>Không có khoản riêng</dd>
            </div>
          </dl>
          <div className="hp-total">
            <strong>Tổng thanh toán</strong>
            <strong>{amountLabel}</strong>
          </div>
          {canPay && !assisted && (
            <label className="hp-terms">
              <input
                type="checkbox"
                checked={agreed}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>
                Tôi đồng ý với điều khoản đặt khám và chính sách thanh toán của
                bệnh viện.
              </span>
            </label>
          )}
          {phase === 'confirmed' || phase === 'created' ? (
            <Link className="hp-button" to={appointmentUrl!}>
              {assisted ? 'Xem chi tiết lịch →' : 'Xem lịch khám của tôi →'}
            </Link>
          ) : phase === 'waiting_counter' ? (
            <Link className="hp-button" to={appointmentUrl!}>
              Xem lịch chờ thanh toán →
            </Link>
          ) : phase === 'expired' ? (
            <Link className="hp-button" to={back}>
              Chọn lại khung giờ
            </Link>
          ) : phase === 'cancelled' ? (
            <Link className="hp-button" to={appointmentUrl!}>
              Xem chi tiết lịch
            </Link>
          ) : canPay && !denied ? (
            <button
              className="hp-button"
              type="button"
              disabled={(!assisted && !agreed) || releaseBusy}
              onClick={() => void payment.pay(amount)}
            >
              {assisted
                ? payment.appointmentId
                  ? 'Kiểm tra lại lịch'
                  : 'Tạo lịch chờ thu'
                : payment.method === 'counter'
                  ? 'Tạo lịch chờ thanh toán'
                  : phase === 'failed'
                    ? 'Thử lại thanh toán'
                    : 'Thanh toán qua Stripe'}
            </button>
          ) : (
            <button className="hp-button" type="button" disabled>
              {busy ? (
                <>
                  <LoaderCircle
                    className="hp-spinner"
                    size={16}
                    aria-hidden="true"
                  />
                  {phase === 'creating' || phase === 'preparing'
                    ? assisted
                      ? 'Đang kiểm tra lịch…'
                      : 'Đang tạo khoản thu…'
                    : 'Đang xử lý · Không thanh toán lại'}
                </>
              ) : assisted ? (
                'Chưa thể tạo lịch'
              ) : (
                'Chưa thể thanh toán'
              )}
            </button>
          )}
          {appointmentUrl && !terminal && !denied && (
            <button
              type="button"
              className="hp-text-button hp-check"
              disabled={payment.working}
              onClick={() => void payment.check()}
            >
              Kiểm tra trạng thái
            </button>
          )}
          {appointmentUrl &&
            !['confirmed', 'created', 'waiting_counter', 'cancelled'].includes(
              phase,
            ) && (
              <Link className="hp-text-button hp-check" to={appointmentUrl}>
                Theo dõi chi tiết lịch →
              </Link>
            )}
          {!payment.appointmentId && !busy && !payment.creationPending && (
            <button
              type="button"
              className="hp-text-button hp-check"
              disabled={releaseBusy}
              onClick={() => void changeSelection()}
            >
              {releaseBusy
                ? 'Đang giải phóng khung giờ…'
                : 'Chọn lại thông tin khám'}
            </button>
          )}
          <p className="hp-security">
            <ShieldCheck size={15} aria-hidden="true" />{' '}
            {assisted
              ? 'Thu phí và xác nhận tại quầy thu ngân.'
              : 'Thanh toán an toàn qua Stripe Sandbox'}
          </p>
        </aside>
      </div>
    </section>
  );
}
