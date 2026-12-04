import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppointmentApi, AppointmentSummary } from '../types';

const TERMINAL_STATES = new Set([
  'CONFIRMED',
  'EXPIRED',
  'CANCELLED',
  'COMPLETED',
]);

export function useAppointmentPolling(
  api: AppointmentApi,
  appointmentId: string,
  options: { intervalMs?: number; maxIntervalMs?: number } = {},
) {
  const [result, setData] = useState<{
    identity: string;
    data: AppointmentSummary;
  }>();
  const [failure, setError] = useState<{ identity: string; error: unknown }>();
  const [loading, setLoading] = useState(true);
  const cleanupRef = useRef<(() => void) | undefined>(undefined);
  const intervalMs = options.intervalMs ?? 3000;
  const maxIntervalMs = options.maxIntervalMs ?? 15000;

  const load = useCallback(() => {
    cleanupRef.current?.();
    const controller = new AbortController();
    let disposed = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let delay = intervalMs;
    setLoading(true);
    setError(undefined);

    const schedule = () => {
      if (!disposed) timeout = setTimeout(run, delay);
    };
    const run = async () => {
      try {
        const result = await api.getAppointment(
          appointmentId,
          controller.signal,
        );
        if (disposed) return;
        if (result.appointmentId !== appointmentId)
          throw new Error('Phản hồi không khớp lịch đang xem.');
        setData({ identity: appointmentId, data: result });
        setLoading(false);
        const state = String(result.appointment?.state ?? result.state);
        const refund = String(
          result.refundStatus ?? result.appointment?.refundStatus ?? '',
        );
        const awaitingRefund =
          state === 'CANCELLED' &&
          ['PENDING_SYNC', 'REQUESTED', 'FAILED'].includes(refund);
        if (!TERMINAL_STATES.has(state) || awaitingRefund) {
          delay = intervalMs;
          schedule();
        }
      } catch (caught) {
        if (disposed || controller.signal.aborted) return;
        setError({ identity: appointmentId, error: caught });
        setLoading(false);
        const status = (caught as { status?: number })?.status;
        if (status === 401 || status === 403 || status === 404) return;
        delay = Math.min(delay * 2, maxIntervalMs);
        schedule();
      }
    };
    void run();
    const cleanup = () => {
      disposed = true;
      controller.abort();
      if (timeout) clearTimeout(timeout);
    };
    cleanupRef.current = cleanup;
    return cleanup;
  }, [api, appointmentId, intervalMs, maxIntervalMs]);

  useEffect(() => load(), [load]);
  return {
    data: result?.identity === appointmentId ? result.data : undefined,
    error: failure?.identity === appointmentId ? failure.error : undefined,
    loading: loading || result?.identity !== appointmentId,
    retry: load,
  };
}
