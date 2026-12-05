import type { WebSession } from './runtime';

export function homeForSession(session?: WebSession) {
  if (!session) return '/login';
  if (session.actorType === 'DOCTOR') return '/doctor/clinical';
  if (session.actorType === 'STAFF') {
    const destinations = [
      ['ADMIN', '/staff/summary'],
      ['RECEPTION', '/staff/reception'],
      ['LAB_TECH', '/staff/diagnostic'],
      ['LAB_REVIEW', '/staff/diagnostic'],
      ['CASHIER', '/staff/cashier'],
      ['PHARMACY', '/staff/pharmacy'],
    ];
    return (
      destinations.find(([capability]) =>
        session.capabilities.includes(capability),
      )?.[1] ?? '/staff/no-access'
    );
  }
  return '/patient/home';
}
