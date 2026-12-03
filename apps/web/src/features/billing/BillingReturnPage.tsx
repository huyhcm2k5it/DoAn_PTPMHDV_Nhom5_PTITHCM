import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CircleCheck,
  Clock3,
  LoaderCircle,
  ShieldCheck,
  TriangleAlert,
} from 'lucide-react';
import type { AppointmentApi } from '../appointment/types';
import type { BillingApi, Charge } from './types';
import './booking-payment.css';

type ReturnPhase =
  | 'confirming'
  | 'polling'
  | 'confirmed'
  | 'reconciling'
  | 'cancelled_payment'
  | 'failed'
  | 'expired'
  | 'cancelled_appointment'
  | 'error';

type SavedReturnContext = {
  appointmentId?: string;
  patientId?: string;
  holdId?: string;
  chargeId?: string;
};

type Props = {
  api: AppointmentApi;
  billingApi: BillingApi;
};

const money = (amount: number) => `${amount.toLocaleString('vi-VN')} đ`;

function readSavedContext(chargeId: string): SavedReturnContext | undefined {
  if (!chargeId) return undefined;
  try {
    const raw = JSON.parse(
      sessionStorage.getItem(`hqh:stripe-return:${chargeId}`) || 'null',
    );
    return raw && typeof raw === 'object'
      ? (raw as SavedReturnContext)
      : undefined;
  } catch {
    return undefined;
  }
}

function delay(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
}

export function BillingReturnPage({ api, billingApi }: Props) {
  const [params] = useSearchParams();
  const statusParam = (params.get('status') || '').toLowerCase();
  const sessionId = params.get('session_id') || params.get('sessionId') || '';
  const chargeIdParam = params.get('chargeId') || '';
  const saved = readSavedContext(chargeIdParam);

  const [phase, setPhase] = useState<ReturnPhase>(() => {
    if (statusParam === 'cancel') return 'cancelled_payment';
    if (statusParam === 'success' && sessionId) return 'confirming';
    return 'error';
  });
  const [charge, setCharge] = useState<Charge | undefined>();
  const [appointmentId, setAppointmentId] = useState<string | undefined>(
    saved?.appointmentId,
  );
  const [message, setMessage] = useState<string>(() => {
    if (statusParam === 'cancel') {
      return 'Bạn đã hủy giao dịch trên Stripe. Khoản thu chưa được thanh toán.';
    }
    if (statusParam === 'success' && sessionId) {
      return 'Đang xác minh giao dịch với Stripe và đồng bộ khoản thu…';
    }
    return 'Thiếu thông tin phiên thanh toán Stripe để xác nhận.';
  });
  const [errorDetail, setErrorDetail] = useState<string | undefined>();
  const [working, setWorking] = useState(false);
  const active = useRef<AbortController | null>(null);

  const verifyAndPoll = useCallback(async () => {
    if (!sessionId) return;
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;

    setWorking(true);
    setErrorDetail(undefined);
    setPhase('confirming');
    setMessage('Đang xác minh giao dịch với Stripe…');

    try {
      const confirmed = await billingApi.confirmStripePayment(
        { sessionId },
        signal,
      );
      if (signal.aborted) return;

      const resolvedChargeId = confirmed.chargeId || chargeIdParam;
      const resolvedAppointmentId =
        (confirmed.sourceType === 'APPOINTMENT'
          ? confirmed.sourceId
          : undefined) || saved?.appointmentId;

      if (resolvedAppointmentId) setAppointmentId(resolvedAppointmentId);

      if (confirmed.state === 'FAILED') {
        setPhase('failed');
        setMessage(
          'Giao dịch không thể chốt khoản thu. Vui lòng kiểm tra lại.',
        );
        return;
      }

      setPhase('polling');
      setMessage(
        resolvedAppointmentId
          ? 'Stripe đã ghi nhận thanh toán. Đang chờ hệ thống xác nhận lịch khám…'
          : 'Stripe đã ghi nhận thanh toán. Đang cập nhật trạng thái khoản thu…',
      );

      const startedAt = Date.now();
      for (let attempt = 0; Date.now() - startedAt < 60_000; attempt++) {
        if (resolvedChargeId) {
          const detail = await billingApi.getCharge(resolvedChargeId, signal);
          if (signal.aborted) return;
          setCharge(detail.charge);

          if (!resolvedAppointmentId) {
            if (detail.charge.state === 'PAID') {
              setPhase('confirmed');
              setMessage('Khoản thu đã được thanh toán qua Stripe thành công.');
              return;
            }
            if (detail.charge.state === 'VOID') {
              setPhase('cancelled_appointment');
              setMessage('Khoản thu đã bị hủy.');
              return;
            }
          }

          if (
            detail.latestPayment?.state === 'FAILED' ||
            detail.charge.settlementState === 'FAILED'
          ) {
            setPhase('failed');
            setMessage(
              'Thanh toán Stripe đã trừ nhưng không thể giữ chỗ nguồn. Vui lòng kiểm tra chi tiết hoặc liên hệ quầy.',
            );
            return;
          }
          if (
            detail.latestPayment?.state === 'IN_DOUBT' ||
            detail.charge.settlementState === 'IN_DOUBT'
          ) {
            setPhase('reconciling');
            setMessage(
              'Hệ thống đang đối soát giao dịch. Vui lòng kiểm tra lại sau ít phút.',
            );
            return;
          }
        }

        if (resolvedAppointmentId) {
          const appointment = await api.getAppointment(
            resolvedAppointmentId,
            signal,
          );
          if (signal.aborted) return;
          const aptState = String(
            appointment.appointment?.state ?? appointment.state,
          );
          if (aptState === 'CONFIRMED') {
            setPhase('confirmed');
            setMessage(
              'Thanh toán Stripe thành công. Lịch khám đã được hệ thống xác nhận.',
            );
            return;
          }
          if (aptState === 'EXPIRED') {
            setPhase('expired');
            setMessage(
              'Lịch khám đã hết hạn giữ chỗ trong lúc đối soát. Vui lòng kiểm tra khoản hoàn tiền.',
            );
            return;
          }
          if (aptState === 'CANCELLED') {
            setPhase('cancelled_appointment');
            setMessage('Lịch khám đã bị hủy.');
            return;
          }
        }

        const remaining = 60_000 - (Date.now() - startedAt);
        if (remaining <= 0) break;
        await delay(
          Math.min(remaining, [1000, 2000, 5000][Math.min(attempt, 2)]),
          signal,
        );
      }

      setPhase('reconciling');
      setMessage(
        'Hệ thống vẫn đang đồng bộ trạng thái. Không cần thanh toán lại; hãy bấm kiểm tra sau ít giây.',
      );
    } catch (error) {
      if (signal.aborted) return;
      const err = error as { message?: string; status?: number };
      setPhase('error');
      setMessage('Chưa xác nhận được kết quả thanh toán từ Stripe.');
      setErrorDetail(
        err?.status === 401
          ? 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại rồi mở chi tiết lịch.'
          : err?.message,
      );
    } finally {
      if (active.current === controller && !signal.aborted) {
        setWorking(false);
      }
    }
  }, [api, billingApi, chargeIdParam, saved?.appointmentId, sessionId]);

  useEffect(() => {
    if (statusParam === 'success' && sessionId) {
      void verifyAndPoll();
    }
    return () => {
      active.current?.abort();
    };
  }, [statusParam, sessionId, verifyAndPoll]);

  const busy = phase === 'confirming' || phase === 'polling';
  const failed = [
    'failed',
    'expired',
    'cancelled_appointment',
    'error',
  ].includes(phase);
  const warning = phase === 'reconciling' || phase === 'cancelled_payment';
  const StatusIcon =
    phase === 'confirmed'
      ? CircleCheck
      : failed
        ? TriangleAlert
        : busy
          ? LoaderCircle
          : Clock3;

  const title =
    phase === 'confirmed'
      ? 'Thanh toán Stripe thành công'
      : phase === 'cancelled_payment'
        ? 'Đã hủy thanh toán Stripe'
        : phase === 'reconciling'
          ? 'Đang đối soát thanh toán'
          : failed
            ? 'Chưa thể hoàn tất xác nhận'
            : 'Đang xử lý kết quả Stripe';

  const appointmentUrl = appointmentId
    ? `/patient/appointments/${encodeURIComponent(appointmentId)}`
    : undefined;

  return (
    <section
      className="page-content hqh-payment"
      aria-labelledby="stripe-return-heading"
    >
      <header className="hp-heading">
        <span className="page-eyebrow">THANH TOÁN STRIPE SANDBOX</span>
        <h1 id="stripe-return-heading">{title}</h1>
        <p>
          {charge
            ? `Khoản thu ${charge.id} · ${money(charge.amountVnd)}`
            : chargeIdParam
              ? `Khoản thu ${chargeIdParam}`
              : 'Kết quả quay về từ cổng thanh toán Stripe'}
        </p>
      </header>

      <div className="hp-layout">
        <div className="hp-main">
          <div
            className={`hp-status ${phase === 'confirmed' ? 'is-success' : failed ? 'is-danger' : warning ? 'is-warning' : ''}`}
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
              <strong>{title}</strong>
              <p>{message}</p>
              {errorDetail && <p>{errorDetail}</p>}
              {sessionId && <small>Mã phiên Stripe: {sessionId}</small>}
            </div>
          </div>

          <article className="hp-card">
            <div className="hp-card-heading">
              <h2>Thông tin đối soát</h2>
              <span
                className={`hp-badge ${phase === 'confirmed' ? 'is-success' : failed ? 'is-danger' : warning ? 'is-warning' : ''}`}
              >
                {phase === 'confirmed'
                  ? 'Đã xác nhận'
                  : busy
                    ? 'Đang đồng bộ'
                    : warning
                      ? 'Chờ kiểm tra'
                      : 'Cần kiểm tra'}
              </span>
            </div>
            <dl className="hp-details">
              <div>
                <dt>Mã khoản thu</dt>
                <dd>{charge?.id || chargeIdParam || '—'}</dd>
              </div>
              <div>
                <dt>Số tiền</dt>
                <dd>{charge ? money(charge.amountVnd) : '—'}</dd>
              </div>
              <div>
                <dt>Trạng thái khoản thu</dt>
                <dd>{charge?.state || 'Đang cập nhật'}</dd>
              </div>
              {appointmentId && (
                <div>
                  <dt>Mã lịch khám</dt>
                  <dd>{appointmentId}</dd>
                </div>
              )}
            </dl>
          </article>
        </div>

        <aside className="hp-card hp-summary" aria-busy={working}>
          <h2>Thao tác tiếp theo</h2>
          {appointmentUrl ? (
            <Link className="hp-button" to={appointmentUrl}>
              {phase === 'confirmed'
                ? 'Xem lịch khám của tôi →'
                : 'Mở chi tiết lịch khám →'}
            </Link>
          ) : (
            <Link className="hp-button" to="/patient/appointments">
              Danh sách lịch khám →
            </Link>
          )}
          {statusParam === 'success' &&
            sessionId &&
            phase !== 'confirmed' &&
            !busy && (
              <button
                type="button"
                className="hp-text-button hp-check"
                disabled={working}
                onClick={() => void verifyAndPoll()}
              >
                Kiểm tra lại trạng thái
              </button>
            )}
          <Link className="hp-text-button hp-check" to="/patient/home">
            Về trang chủ bệnh nhân
          </Link>
          <p className="hp-security">
            <ShieldCheck size={15} aria-hidden="true" /> Xác minh trực tiếp với
            Stripe qua máy chủ Billing
          </p>
        </aside>
      </div>
    </section>
  );
}
