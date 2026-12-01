import { useEffect, useState } from 'react';
import type {
  CatalogApi,
  Department,
  Doctor,
  MedicalService,
} from '../catalog/types';

/** Labels come from Catalog; authorization remains on each business API. */
export function useAppointmentCatalog(catalog?: CatalogApi) {
  const [data, setData] = useState<{
    doctors: Doctor[];
    services: MedicalService[];
    departments: Department[];
  }>({ doctors: [], services: [], departments: [] });
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (!catalog) return;
    const controller = new AbortController();
    setError(undefined);
    async function load() {
      const doctors: Doctor[] = [];
      for (let page = 1; ; page++) {
        const result = await catalog!.doctors('', page, controller.signal);
        doctors.push(...result.items);
        if (!result.items.length || page * 20 >= result.total) break;
      }
      const [departments, services] = await Promise.all([
        catalog!.departments(controller.signal),
        catalog!.services('', controller.signal),
      ]);
      if (!controller.signal.aborted)
        setData({ doctors, departments, services });
    }
    load().catch((e) => {
      if (!controller.signal.aborted) setError(e);
    });
    return () => controller.abort();
  }, [catalog]);
  return { ...data, error };
}
