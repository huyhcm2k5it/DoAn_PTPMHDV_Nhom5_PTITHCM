import { useEffect, useRef, useState } from 'react';
import type { AppointmentApi } from '../appointment/types';
import type { BillingApi, Charge, ChargeDetail } from './types';

export type PaymentMethod = 'stripe' | 'counter';
export type BookingMode = 'patient' | 'assisted';
export type PaymentPhase =
  | 'idle'
  | 'creating'
  | 'preparing'
  | 'ready'
  | 'processing'
  | 'waiting_counter'
  | 'confirmed'
  | 'failed'
  | 'reconciling'
  | 'expired'
  | 'cancelled'
  | 'error'
  | 'created';

type Intent = {
  chargeId: string;
  key: string;
  transactionId: string;
  accepted: boolean;
};
type Recovery = {
  createKey: string;
  creationAttempted?: boolean;
  appointmentId?: string;
  method: PaymentMethod;
  intent?: Intent;
};
export type BookingPaymentState = {
  phase: PaymentPhase;
  appointmentId?: string;
  charge?: Charge;
  deadline?: string;
  message?: string;
  error?: unknown;
};

// Only opaque resource IDs and retry keys; never credentials or demographic data.
function restore(key: string): Recovery {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || 'null');
    const method = saved?.method === 'simulate' ? 'stripe' : saved?.method;
    if (
      typeof saved?.createKey === 'string' &&
      (saved.creationAttempted === undefined ||
        typeof saved.creationAttempted === 'boolean') &&
      (!saved.appointmentId || typeof saved.appointmentId === 'string') &&
      ['stripe', 'counter'].includes(method) &&
      (!saved.intent ||
        (typeof saved.intent.chargeId === 'string' &&
          typeof saved.intent.key === 'string' &&
          typeof saved.intent.transactionId === 'string'))
    ) {
      return { ...saved, method };
    }
  } catch {
    /* Storage may be disabled. Keep in-memory retry keys in that case. */
  }
  return { createKey: crypto.randomUUID(), method: 'stripe' };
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

export function useBookingPayment({
  api,
  billingApi,
  patientId,
  holdId,
  onRedirect,
  mode = 'patient',
}: {
  api: AppointmentApi;
  billingApi?: BillingApi;
  patientId: string;
  holdId: string;
  onRedirect?: (url: string) => void;
  mode?: BookingMode;
}) {
  const storageKey = `hqh:booking-payment:${patientId}:${holdId}`;
  const recovery = useRef<Recovery | null>(null);
  if (!recovery.current) recovery.current = restore(storageKey);
  const [state, setState] = useState<BookingPaymentState>(() => ({
    phase: recovery.current?.appointmentId
      ? 'preparing'
      : recovery.current?.creationAttempted
        ? 'error'
        : 'idle',
    appointmentId: recovery.current?.appointmentId,
  }));
  const [method, setMethod] = useState<PaymentMethod>(
    mode === 'assisted' ? 'counter' : recovery.current.method,
  );
  const [working, setWorking] = useState(false);
  const active = useRef<AbortController | null>(null);
  const busy = useRef(false);
  const save = () => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(recovery.current));
    } catch {
      /* see restore */
    }
  };

  async function run(
    allowPayment: boolean,
    selectedMethod: PaymentMethod,
    acceptedAmountVnd?: number,
  ) {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const record = recovery.current!;
    const timeout = window.setTimeout(() => {
      if (signal.aborted) return;
      setState((old) => ({
        ...old,
        phase: record.appointmentId
          ? old.phase === 'waiting_counter'
            ? 'waiting_counter'
            : 'reconciling'
          : 'error',
        message: record.appointmentId
          ? 'Hệ thống đang đối soát. Kiểm tra trạng thái hoặc mở chi tiết lịch; không tạo giao dịch mới.'
          : 'Chưa nhận được kết quả tạo lịch. Thử lại sẽ tiếp tục cùng yêu cầu đã gửi.',
      }));
      controller.abort();
      busy.current = false;
      setWorking(false);
    }, 60_000);
    const update = (next: Partial<BookingPaymentState>) => {
      if (!signal.aborted) setState((old) => ({ ...old, ...next }));
    };
    let submitted = false;
    try {
      // An unresolved stripe intent keeps its method and retry identity until reconciled.
      if (mode === 'assisted') selectedMethod = 'counter';
      if (
        mode !== 'assisted' &&
        selectedMethod === 'counter' &&
        record.intent
      ) {
        selectedMethod = 'stripe';
        setMethod('stripe');
      }
      record.method = selectedMethod;
      save();
      update({ error: undefined, message: undefined });
      if (!record.appointmentId) {
        if (!allowPayment) return;
        record.creationAttempted = true;
        save();
        update({ phase: 'creating' });
        // Keep Appointment's existing hold -> appointment boundary and payload.
        const result = await api.createAppointment(
          { patientId, holdId },
          record.createKey,
          signal,
        );
        if (signal.aborted) return;
        if (!result.appointmentId)
          throw new Error('Chưa nhận được mã lịch từ hệ thống.');
        record.appointmentId = result.appointmentId;
        save();
        update({ appointmentId: result.appointmentId });
      }
      const appointmentId = record.appointmentId;
      if (mode === 'assisted') {
        update({ phase: 'preparing', message: 'Đang kiểm tra lịch chờ thu…' });
        const result = await api.getAppointment(appointmentId, signal);
        if (signal.aborted) return;
        if (
          result.appointmentId !== appointmentId ||
          result.appointment?.patientId !== patientId
        )
          throw new Error('Lịch không khớp hồ sơ đang đặt hộ.');
        const appointmentState = String(
          result.appointment.state ?? result.state,
        );
        const deadline = result.appointment.expiresAt;
        update({
          deadline: typeof deadline === 'string' ? deadline : undefined,
        });
        if (appointmentState === 'PENDING_PAYMENT')
          update({
            phase: 'waiting_counter',
            message:
              'Đã tạo lịch chờ thu. Chuyển mã lịch cho quầy thu ngân; lịch chưa được xác nhận và chưa cấp số khám.',
          });
        else if (appointmentState === 'CONFIRMED')
          update({
            phase: 'confirmed',
            message:
              'Hệ thống đã xác nhận lịch khám. Có thể tiếp nhận theo ngày hẹn.',
          });
        else if (
          appointmentState === 'CANCELLED' ||
          appointmentState === 'EXPIRED'
        )
          update({
            phase: appointmentState === 'EXPIRED' ? 'expired' : 'cancelled',
          });
        else if (appointmentState === 'SETTLEMENT_LOCKED')
          update({
            phase: 'reconciling',
            message:
              'Lịch đang được đối soát. Kiểm tra trạng thái trước khi tiếp tục.',
          });
        else
          throw new Error(
            'Lịch không còn ở bước chờ thu. Mở chi tiết để kiểm tra trạng thái.',
          );
        return;
      }
      if (!billingApi) {
        update({
          phase: 'created',
          message:
            'Đã tạo lịch chờ thanh toán. Mở chi tiết lịch để theo dõi khoản thu.',
        });
        return;
      }
      update({ phase: 'preparing' });
      let chargeId: string | undefined;
      const startedAt = Date.now();
      for (let attempt = 0; Date.now() - startedAt < 60_000; attempt++) {
        const appointment = await api.getAppointment(appointmentId, signal);
        if (signal.aborted) return;
        if (
          appointment.appointment?.patientId &&
          appointment.appointment.patientId !== patientId
        )
          throw new Error('Lịch khám không thuộc hồ sơ đang thanh toán.');
        const appointmentState = String(
          appointment.appointment?.state ?? appointment.state,
        );
        const deadline = appointment.appointment?.expiresAt;
        if (typeof deadline === 'string') update({ deadline });
        if (appointmentState === 'CONFIRMED') {
          update({
            phase: 'confirmed',
            message:
              'Phí khám đã thanh toán. Lịch khám đã được hệ thống xác nhận.',
          });
          return;
        }
        if (
          appointmentState === 'EXPIRED' ||
          appointmentState === 'CANCELLED'
        ) {
          update({
            phase: appointmentState === 'EXPIRED' ? 'expired' : 'cancelled',
          });
          return;
        }
        if (appointmentState !== 'PENDING_PAYMENT')
          throw new Error(
            'Lịch không còn ở trạng thái chờ thanh toán. Mở chi tiết lịch để kiểm tra.',
          );

        if (!chargeId) {
          for (let page = 1; ; page++) {
            const list = await billingApi.getPatientCharges(
              patientId,
              { page, limit: 100 },
              signal,
            );
            if (signal.aborted) return;
            const match = list.items.find(
              (c) =>
                c.sourceType === 'APPOINTMENT' &&
                c.sourceId === appointmentId &&
                c.patientId === patientId,
            );
            if (match) {
              chargeId = match.id;
              break;
            }
            if (!list.items.length || page * 100 >= list.total) break;
          }
        }
        if (chargeId) {
          const detail: ChargeDetail = await billingApi.getCharge(
            chargeId,
            signal,
          );
          if (signal.aborted) return;
          const { charge, latestPayment } = detail;
          if (
            charge.id !== chargeId ||
            charge.patientId !== patientId ||
            charge.sourceId !== appointmentId ||
            charge.sourceType !== 'APPOINTMENT' ||
            !Number.isSafeInteger(charge.amountVnd) ||
            charge.amountVnd < 0
          )
            throw new Error(
              'Khoản thu không khớp lịch khám hoặc số tiền không hợp lệ.',
            );
          update({ charge });
          const locked = [
            'REQUESTED',
            'RESERVED',
            'IN_DOUBT',
            'SUCCEEDED',
          ].includes(charge.settlementState);
          const paymentPending =
            latestPayment &&
            ['PENDING', 'IN_DOUBT', 'SUCCEEDED'].includes(latestPayment.state);
          const deadlinePassed =
            typeof deadline === 'string' && Date.parse(deadline) <= Date.now();
          if (
            latestPayment?.state === 'FAILED' &&
            (!record.intent ||
              latestPayment.transactionId === record.intent.transactionId)
          ) {
            record.intent = undefined;
            save();
            if (selectedMethod !== 'counter' && (!allowPayment || submitted)) {
              update({
                phase: 'failed',
                message:
                  'Thanh toán thất bại. Bạn có thể thử lại hoặc chọn thanh toán tại quầy.',
              });
              return;
            }
          }
          if (
            charge.state === 'PAID' ||
            paymentPending ||
            locked ||
            charge.state === 'VOID' ||
            deadlinePassed
          ) {
            // A receipt / accepted payment alone cannot confirm an appointment.
            allowPayment = false;
            update({
              phase:
                latestPayment?.state === 'IN_DOUBT' ||
                charge.settlementState === 'IN_DOUBT' ||
                deadlinePassed ||
                charge.state === 'VOID'
                  ? 'reconciling'
                  : 'processing',
            });
          } else if (selectedMethod === 'counter') {
            update({ phase: 'waiting_counter' });
            allowPayment = false;
          } else if (!allowPayment || record.intent?.accepted) {
            if (!record.intent || !record.intent.accepted) {
              update({ phase: 'ready' });
              return;
            }
            update({ phase: 'processing' });
          } else {
            if (
              acceptedAmountVnd !== undefined &&
              charge.amountVnd !== acceptedAmountVnd
            ) {
              update({
                phase: 'ready',
                message:
                  'Số tiền đã cập nhật theo viện phí. Vui lòng kiểm tra và đồng ý lại trước khi thanh toán.',
              });
              return;
            }
            if (!record.intent) {
              record.intent = {
                chargeId,
                key: crypto.randomUUID(),
                transactionId: crypto.randomUUID(),
                accepted: false,
              };
              save();
            }
            if (record.intent.chargeId !== chargeId)
              throw new Error(
                'Khoản thu đã thay đổi. Vui lòng kiểm tra chi tiết lịch.',
              );
            const intent = record.intent;
            update({ phase: 'processing' });
            submitted = true;
            const session = await billingApi.createStripeCheckoutSession(
              { chargeId },
              intent.key,
              signal,
            );
            if (signal.aborted) return;
            if (!session?.checkoutUrl) {
              throw new Error('Chưa nhận được đường dẫn thanh toán Stripe.');
            }
            try {
              sessionStorage.setItem(
                `hqh:stripe-return:${chargeId}`,
                JSON.stringify({
                  appointmentId,
                  patientId,
                  holdId,
                  chargeId,
                }),
              );
            } catch {
              /* see restore */
            }
            record.intent = undefined;
            save();
            update({
              phase: 'processing',
              message: 'Đang chuyển hướng sang cổng thanh toán Stripe…',
            });
            const redirect =
              onRedirect ?? ((url: string) => window.location.assign(url));
            redirect(session.checkoutUrl);
            return;
          }
        }
        const remaining = 60_000 - (Date.now() - startedAt);
        if (remaining <= 0) break;
        await delay(
          Math.min(
            remaining,
            [1000, 2000, 5000][Math.min(attempt, 2)] *
              (0.9 + Math.random() * 0.2),
          ),
          signal,
        );
      }
      update({
        phase:
          selectedMethod === 'counter' && chargeId
            ? 'waiting_counter'
            : 'reconciling',
        message:
          'Hệ thống đang đối soát. Bạn có thể kiểm tra trạng thái hoặc mở chi tiết lịch; không tạo giao dịch mới.',
      });
    } catch (error) {
      const ambiguous = submitted || !!record.intent;
      const leaseFailure =
        (error as { requestNotSent?: boolean })?.requestNotSent === true;
      update({
        phase:
          leaseFailure && !record.intent?.accepted
            ? 'error'
            : ambiguous
              ? 'reconciling'
              : 'error',
        error,
        message: leaseFailure
          ? 'Chưa cấp được quyền thanh toán. Thử lại để lấy quyền mới và tiếp tục cùng yêu cầu.'
          : ambiguous
            ? 'Chưa xác nhận được kết quả giao dịch. Kiểm tra trạng thái trước khi thanh toán tiếp.'
            : undefined,
      });
    } finally {
      clearTimeout(timeout);
      if (active.current === controller) {
        busy.current = false;
        if (!signal.aborted) setWorking(false);
      }
    }
  }

  useEffect(() => {
    setWorking(false);
    if (recovery.current?.appointmentId)
      void run(false, recovery.current.method);
    else if (recovery.current?.creationAttempted)
      setState((old) => ({
        ...old,
        phase: 'error',
        message:
          'Chưa xác nhận được kết quả tạo lịch. Thử lại để tiếp tục cùng yêu cầu đã gửi.',
      }));
    return () => {
      active.current?.abort();
      busy.current = false;
    };
  }, [api, billingApi, storageKey, mode]);

  return {
    ...state,
    method,
    setMethod: (next: PaymentMethod) => {
      if (mode === 'assisted') return;
      if (next !== 'counter' || !recovery.current?.intent) setMethod(next);
    },
    working,
    creationPending:
      !!recovery.current.creationAttempted && !state.appointmentId,
    hasUnresolvedIntent: !!recovery.current.intent,
    pay: (acceptedAmountVnd?: number) => run(true, method, acceptedAmountVnd),
    check: () => run(false, method),
    useCounter: () => {
      if (recovery.current?.intent) return run(false, 'stripe');
      setMethod('counter');
      return run(false, 'counter');
    },
  };
}
