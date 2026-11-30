import { useEffect, useState } from 'react';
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
  const [loaded, setLoaded] = useState<Record<string, PatientSummary>>({});
  const [unavailable, setUnavailable] = useState<string[]>([]);
  const ids = [...new Set(patientIds.filter(Boolean))].sort().join(',');
  useEffect(() => {
    if (!api || !ids) return;
    const abort = new AbortController();
    const queue = ids.split(',').filter((id) => !supplied?.[id]);
    async function worker() {
      while (queue.length && !abort.signal.aborted) {
        const id = queue.shift()!;
        try {
          const patient = await api!.getById(id, abort.signal);
          if (abort.signal.aborted) return;
          if (patient.id !== id)
            throw new Error('Patient response ID mismatch');
          setLoaded((current) => ({ ...current, [id]: patient }));
          setUnavailable((current) => current.filter((value) => value !== id));
        } catch {
          if (abort.signal.aborted) return;
          // Never retain stale demographics after revoked access or a failed refresh.
          setLoaded((current) => {
            const next = { ...current };
            delete next[id];
            return next;
          });
          setUnavailable((current) => [...new Set([...current, id])]);
        }
      }
    }
    void Promise.all(Array.from({ length: Math.min(3, queue.length) }, worker));
    return () => abort.abort();
  }, [api, ids, supplied, refreshKey]);
  return { patients: { ...loaded, ...supplied }, unavailable };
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
