import type { Handoff } from './PatientChat';
export function bookingTarget(card: Handoff, owner?: string) {
  const start = new Date(card.start_at);
  if (
    !Number.isFinite(start.getTime()) ||
    start.getTime() <= Date.now() ||
    !/(Z|[+-]\d\d:\d\d)$/i.test(card.start_at) ||
    !Number.isSafeInteger(card.price) ||
    card.price < 0 ||
    ![card.department_id, card.service_id, card.doctor_id, card.slot_id].every(
      (id) => typeof id === 'string' && id.trim(),
    )
  )
    return null;
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(start);
  const query = new URLSearchParams({
    step: '2',
    departmentId: card.department_id,
    serviceId: card.service_id,
    doctorId: card.doctor_id,
    date,
    slotId: card.slot_id,
  });
  return {
    url: '/patient/appointments/new?' + query,
    state: {
      ai: {
        owner,
        doctorId: card.doctor_id,
        serviceId: card.service_id,
        departmentId: card.department_id,
        price: card.price,
        startAt: card.start_at,
        slotId: card.slot_id,
      },
    },
  };
}
