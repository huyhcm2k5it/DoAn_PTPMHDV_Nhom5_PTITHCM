import { useEffect, useMemo, useState } from 'react';
import type { PatientApi } from '../patient/types';
import type { PatientSummary } from './types';

export type PatientReader = Pick<PatientApi, 'getById'>;

// Component-local data only. The parent remounts this hook when the actor changes.
// Patient API remains responsible for checking access to each requested profile.
export function usePatientSummaries(
  api: PatientReader | undefined,
  patientIds: string[],
  supplied?: Record<string, PatientSummary>,
  refreshKey = 0,
) {
  const [, redraw] = useState(0);
  const cache = useMemo(() => {
    const current = {
      active: false,
      patients: new Map<string, { patient: PatientSummary; expires: number }>(),
      unavailable: new Set<string>(),
      requests: new Map<string, AbortController>(),
      wanted: new Set<string>(),
      queue: [] as string[],
      notify: () => {},
      pump: () => {},
    };
    current.pump = () => {
      while (
        api &&
        current.active &&
        current.requests.size < 3 &&
        current.queue.length
      ) {
        const id = current.queue.shift()!;
        if (!current.wanted.has(id) || current.requests.has(id)) continue;
        const abort = new AbortController();
        current.requests.set(id, abort);
        const ownsRequest = () =>
          current.active &&
          current.requests.get(id) === abort &&
          !abort.signal.aborted;
        void Promise.resolve()
          .then(async () => {
            for (let attempt = 0; ; attempt++) {
              if (abort.signal.aborted)
                throw new DOMException('Cancelled', 'AbortError');
              try {
                return await api.getById(id, abort.signal);
              } catch (error) {
                const status = (error as { status?: number })?.status;
                const transient =
                  [502, 503, 504].includes(status ?? 0) ||
                  error instanceof TypeError;
                if (attempt || !transient || abort.signal.aborted) throw error;
                // One bounded retry for a read-only transient failure. Never retry
                // denied access, invalid identity or a write operation here.
                await new Promise<void>((resolve, reject) => {
                  const timer = setTimeout(() => {
                    abort.signal.removeEventListener('abort', cancel);
                    resolve();
                  }, 500);
                  function cancel() {
                    clearTimeout(timer);
                    reject(new DOMException('Cancelled', 'AbortError'));
                  }
                  abort.signal.addEventListener('abort', cancel, {
                    once: true,
                  });
                });
              }
            }
          })
          .then((patient) => {
            if (!ownsRequest()) return;
            if (patient.id !== id)
              throw new Error('Patient response ID mismatch');
            current.patients.set(id, { patient, expires: Date.now() + 60_000 });
            // Bound demographics retained while moving between pages in this screen.
            if (current.patients.size > 100)
              current.patients.delete(current.patients.keys().next().value!);
            current.unavailable.delete(id);
            current.notify();
          })
          .catch(() => {
            if (!ownsRequest()) return;
            current.patients.delete(id);
            current.unavailable.add(id);
            current.notify();
          })
          .finally(() => {
            if (current.requests.get(id) === abort) current.requests.delete(id);
            current.pump();
          });
      }
    };
    return current;
  }, [api, refreshKey]);
  const ids = [...new Set(patientIds.filter(Boolean))].join(',');
  useEffect(() => {
    cache.active = true;
    cache.notify = () => redraw((n) => n + 1);
    return () => {
      cache.active = false;
      cache.requests.forEach((request) => request.abort());
      cache.requests.clear();
      cache.patients.clear();
    };
  }, [cache]);
  useEffect(() => {
    const wanted = new Set(ids ? ids.split(',') : []);
    cache.requests.forEach((request, id) => {
      if (!wanted.has(id) || supplied?.[id]) {
        request.abort();
        cache.requests.delete(id);
      }
    });
    cache.unavailable.forEach((id) => {
      if (!wanted.has(id)) cache.unavailable.delete(id);
    });
    cache.patients.forEach((entry, id) => {
      if (entry.expires <= Date.now()) cache.patients.delete(id);
    });
    cache.wanted = wanted;
    cache.queue = [...wanted].filter(
      (id) =>
        !supplied?.[id] &&
        !cache.patients.has(id) &&
        !cache.requests.has(id) &&
        !cache.unavailable.has(id),
    );
    cache.pump();
    cache.notify();
    // Keep requests for retained IDs alive when a page expands or changes order.
  }, [cache, ids, supplied]);
  const patients: Record<string, PatientSummary> = {};
  for (const id of patientIds) {
    const entry = cache.patients.get(id);
    if (entry) patients[id] = entry.patient;
  }
  return {
    patients: { ...patients, ...supplied },
    unavailable: [...cache.unavailable],
  };
}

export function patientDemographics(patient?: PatientSummary) {
  if (!patient) return '';
  const parts: string[] = [];
  if (patient.sex) {
    const sex = {
      MALE: 'Nam',
      FEMALE: 'Nữ',
      OTHER: 'Khác',
      UNKNOWN: 'Chưa ghi nhận giới tính',
    };
    parts.push(
      sex[patient.sex as keyof typeof sex] ?? 'Chưa ghi nhận giới tính',
    );
  }
  if (patient.birthDate && /^\d{4}-\d{2}-\d{2}$/.test(patient.birthDate)) {
    const [year, month, day] = patient.birthDate.split('-').map(Number);
    const birth = new Date(Date.UTC(year, month - 1, day));
    if (birth.toISOString().slice(0, 10) === patient.birthDate) {
      const today = Object.fromEntries(
        new Intl.DateTimeFormat('en-CA', {
          timeZone: 'Asia/Ho_Chi_Minh',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
        })
          .formatToParts(new Date())
          .map((part) => [part.type, part.value]),
      );
      const [nowYear, nowMonth, nowDay] = [
        Number(today.year),
        Number(today.month),
        Number(today.day),
      ];
      const age =
        nowYear -
        year -
        (nowMonth < month || (nowMonth === month && nowDay < day) ? 1 : 0);
      if (age >= 0)
        parts.push(
          `${age} tuổi · ${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`,
        );
    }
  }
  return parts.join(' · ');
}
