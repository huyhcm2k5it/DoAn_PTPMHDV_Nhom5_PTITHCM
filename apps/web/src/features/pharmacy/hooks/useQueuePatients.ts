import { useEffect, useRef, useState } from 'react';
import type { PatientApi, PatientProfile } from '../../patient/types';
import type { Prescription } from '../types';

const empty = new Map<string, PatientProfile>();
// Keep list summaries scoped to one loaded page and session.
// Dispensing verifies the selected prescription independently.
export function useQueuePatients(
  items: Prescription[] | undefined,
  api?: PatientApi,
) {
  const list = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState<{
    items: Prescription[];
    api: PatientApi;
    patients: Map<string, PatientProfile>;
  }>();
  useEffect(() => {
    const root = list.current;
    setPage(undefined);
    if (!items?.length || !api || !root) return;
    const controller = new AbortController();
    const visible = new Set<HTMLElement>();
    const requested = new Set<string>();
    const patients = new Map<string, PatientProfile>();
    let active = 0;
    function loadVisible() {
      if (controller.signal.aborted || !api || !items) return;
      for (const node of visible) {
        if (active >= 3) break;
        const id = node.dataset.patientId;
        if (!id || requested.has(id)) continue;
        requested.add(id);
        active++;
        api
          .getById(id, controller.signal)
          .then(
            (profile) => {
              if (controller.signal.aborted || profile?.id !== id) return;
              patients.set(id, profile);
              setPage({ items, api, patients: new Map(patients) });
            },
            () => {
              // Keep the short ID on a failed lookup. Refreshing the queue retries it.
            },
          )
          .finally(() => {
            active--;
            loadVisible();
          });
      }
    }
    const cards = root.querySelectorAll<HTMLElement>('[data-patient-id]');
    if (typeof IntersectionObserver === 'undefined') {
      cards.forEach((card) => visible.add(card));
      loadVisible();
      return () => controller.abort();
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const { target, isIntersecting } of entries) {
          if (isIntersecting) visible.add(target as HTMLElement);
          else visible.delete(target as HTMLElement);
        }
        loadVisible();
      },
      { root, rootMargin: '90px 0px' },
    );
    cards.forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [items, api]);
  return {
    list,
    patients:
      page && page.api === api && page.items === items ? page.patients : empty,
  };
}
