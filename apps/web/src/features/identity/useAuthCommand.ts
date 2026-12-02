import { useEffect, useRef, useState } from 'react';
import type { GatewayTransport } from '../../app/runtime';

/** Passwords, OTPs and retry intents stay in component memory, never browser storage. */
export function useAuthCommand(transport: GatewayTransport = fetch) {
  const intent = useRef<{ signature: string; key: string } | null>(null);
  const current = useRef<AbortController | null>(null);
  const [pending, setPending] = useState(false);
  useEffect(() => {
    setPending(false);
    return () => {
      current.current?.abort();
      current.current = null;
      intent.current = null;
    };
  }, [transport]);

  async function send(
    path: string,
    payload: Record<string, unknown>,
    method = 'POST',
  ) {
    if (current.current) return;
    const body = JSON.stringify(payload);
    const signature = JSON.stringify([path, method, body]);
    if (intent.current?.signature !== signature)
      intent.current = { signature, key: crypto.randomUUID() };
    const controller = new AbortController();
    current.current = controller;
    setPending(true);
    try {
      const response = await transport(path, {
        method,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': intent.current.key,
        },
        body,
      });
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (
        !response.ok &&
        response.status < 500 &&
        ![408, 429].includes(response.status)
      )
        intent.current = null;
      return { response, result };
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (current.current === controller) {
        current.current = null;
        if (!controller.signal.aborted) setPending(false);
      }
    }
  }
  return {
    send,
    pending,
    reset: () => {
      intent.current = null;
    },
  };
}

export const otpResendAt = (seconds: unknown) =>
  Date.now() +
  (typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0
    ? seconds
    : 60) *
    1000;
