import { useEffect, useRef, useState } from 'react';

export type CashierPhase =
  | 'loading'
  | 'ready'
  | 'submitting'
  | 'polling'
  | 'reconciling'
  | 'failed'
  | 'succeeded'
  | 'blocked'
  | 'error';
export type CashierIntent<I> = {
  key: string;
  payload: I;
  fingerprint: string;
  accepted: boolean;
};
export type CashierOperationOptions<T, I> = {
  storageKey: string;
  load: (signal: AbortSignal) => Promise<T>;
  inspect: (
    data: T,
    intent?: CashierIntent<I>,
  ) => 'ready' | 'pending' | 'failed' | 'succeeded' | 'blocked';
  fingerprint: (data: T) => string;
  validPayload: (value: unknown) => value is I;
  send: (
    input: I,
    key: string,
    signal: AbortSignal,
  ) => Promise<{ data?: T; accepted?: boolean; failed?: boolean }>;
};

function readIntent<T, I>(
  options: CashierOperationOptions<T, I>,
): CashierIntent<I> | undefined {
  try {
    const saved = JSON.parse(
      sessionStorage.getItem(options.storageKey) || 'null',
    );
    if (
      typeof saved?.key === 'string' &&
      typeof saved.fingerprint === 'string' &&
      typeof saved.accepted === 'boolean' &&
      options.validPayload(saved.payload)
    )
      return saved;
  } catch {
    /* Storage may be disabled; retain in-memory retry keys. */
  }
}

function pause(ms: number, signal: AbortSignal) {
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

// Shared retry/polling lifecycle for the two cashier operations, not their business rules.
export function useCashierOperation<T, I>(
  options: CashierOperationOptions<T, I>,
) {
  const [data, setData] = useState<T>();
  const [phase, setPhase] = useState<CashierPhase>('loading');
  const [error, setError] = useState<unknown>();
  const [working, setWorking] = useState(false);
  const intent = useRef<CashierIntent<I> | undefined>(undefined);
  const [pendingInput, setPendingInput] = useState<I>();
  const controller = useRef<AbortController | null>(null);
  const lock = useRef(false);

  function save(next?: CashierIntent<I>) {
    intent.current = next;
    setPendingInput(next?.payload);
    try {
      if (next)
        sessionStorage.setItem(options.storageKey, JSON.stringify(next));
      else sessionStorage.removeItem(options.storageKey);
    } catch {
      /* See readIntent. */
    }
  }

  async function run(buildInput?: (fresh: T) => I) {
    if (lock.current) return;
    lock.current = true;
    const operation = new AbortController();
    controller.current = operation;
    const { signal } = operation;
    setWorking(true);
    setError(undefined);
    setPhase(buildInput ? 'submitting' : 'loading');
    let writeStarted = false;
    const timeout = window.setTimeout(() => {
      if (signal.aborted) return;
      operation.abort();
      lock.current = false;
      setWorking(false);
      setError(
        new Error(
          'Kết nối phản hồi chậm. Vui lòng thử kiểm tra lại trạng thái.',
        ),
      );
      setPhase(writeStarted || intent.current ? 'reconciling' : 'error');
    }, 60_000);
    let awaitingWrite = false;
    try {
      let current: T = await options.load(signal);
      if (signal.aborted) return;
      const fingerprint = options.fingerprint(current);
      const viewed = data;
      setData(current);
      if (buildInput && viewed && options.fingerprint(viewed) !== fingerprint) {
        throw new Error(
          'Khoản tiền đã thay đổi. Kiểm tra số tiền mới trước khi xác nhận lại.',
        );
      }
      if (intent.current && intent.current.fingerprint !== fingerprint) {
        throw new Error(
          'Khoản tiền không khớp yêu cầu đang đối soát. Kiểm tra lại trước khi tiếp tục.',
        );
      }
      let status = options.inspect(current, intent.current);
      if (status === 'succeeded' || status === 'blocked') {
        save();
        setPhase(status);
        return;
      }
      if (status === 'failed') save();
      if (buildInput && status !== 'pending') {
        const next = intent.current ?? {
          key: crypto.randomUUID(),
          payload: buildInput(current),
          fingerprint,
          accepted: false,
        };
        save(next);
        writeStarted = true;
        awaitingWrite = true;
        const result = await options.send(next.payload, next.key, signal);
        awaitingWrite = false;
        if (signal.aborted) return;
        if (result.failed) {
          save();
          setPhase('failed');
          return;
        }
        if (result.data) {
          if (options.fingerprint(result.data) !== fingerprint)
            throw new Error('Kết quả giao dịch không khớp khoản tiền đã chọn.');
          current = result.data;
          setData(current);
        }
        next.accepted = result.accepted ?? true;
        save(next);
        status = options.inspect(current, next);
        if (
          status === 'succeeded' ||
          status === 'failed' ||
          status === 'blocked'
        ) {
          save();
          setPhase(status);
          return;
        }
        status = 'pending';
      }
      for (let attempt = 0; ; attempt++) {
        if (status === 'ready' && intent.current?.accepted) status = 'pending';
        if (status !== 'pending') {
          if (
            status === 'failed' ||
            status === 'succeeded' ||
            status === 'blocked'
          )
            save();
          setPhase(status);
          return;
        }
        setPhase('polling');
        await pause(
          [1000, 2000, 5000][Math.min(attempt, 2)] *
            (0.9 + Math.random() * 0.2),
          signal,
        );
        current = await options.load(signal);
        if (signal.aborted) return;
        if (options.fingerprint(current) !== fingerprint)
          throw new Error(
            'Khoản tiền đã thay đổi trong lúc đối soát. Vui lòng kiểm tra lại.',
          );
        setData(current);
        status = options.inspect(current, intent.current);
      }
    } catch (caught) {
      if (signal.aborted) return;
      const http = (caught as { status?: number })?.status;
      const rejected =
        http != null && http >= 400 && http < 500 && ![408, 429].includes(http);
      if (
        rejected &&
        awaitingWrite &&
        !(caught as { requestNotSent?: boolean })?.requestNotSent
      )
        save();
      setError(caught);
      setPhase(
        intent.current || (!rejected && writeStarted) ? 'reconciling' : 'error',
      );
    } finally {
      clearTimeout(timeout);
      if (controller.current === operation && !signal.aborted) {
        lock.current = false;
        setWorking(false);
      }
    }
  }

  useEffect(() => {
    intent.current = readIntent(options);
    setPendingInput(intent.current?.payload);
    void run();
    return () => {
      controller.current?.abort();
      lock.current = false;
    };
  }, [options]);

  return {
    data,
    phase,
    error,
    working,
    pendingInput,
    check: () => run(),
    submit: (build: (fresh: T) => I) => run(build),
  };
}
