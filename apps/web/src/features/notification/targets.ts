import type { WebSession } from '../../app/runtime';
import type { BillingApi } from '../billing/types';
import { isUuid, type UserNotification } from './types';

export type NotificationTarget = {
  label: string;
  to?: string;
  chargeId?: string;
  note?: string;
};

// Ignore payload URLs, HTML and arbitrary route strings, including legacy payloads.
export function notificationTarget(
  item: UserNotification,
  session: WebSession,
): NotificationTarget | undefined {
  const p = item.payload;
  if (session.actorType === 'PATIENT') {
    if (
      ['APPOINTMENT', 'BILLING', 'DIAGNOSTIC'].includes(item.kind) &&
      isUuid(p.appointmentId)
    )
      return {
        label:
          item.kind === 'DIAGNOSTIC'
            ? 'Xem kết quả theo lịch khám'
            : 'Xem lịch khám',
        to: `/patient/appointments/${p.appointmentId}${item.kind === 'DIAGNOSTIC' ? '?tab=lab' : ''}`,
      };
    if (item.kind === 'BILLING' && isUuid(p.chargeId))
      return { label: 'Xem thông tin viện phí', chargeId: p.chargeId };
    if (item.kind === 'PHARMACY' && isUuid(p.prescriptionId))
      return {
        label: 'Xem trạng thái cấp thuốc',
        to: `/patient/medications?prescriptionId=${p.prescriptionId}`,
      };
    if (item.kind === 'DIAGNOSTIC' && isUuid(p.orderId))
      return {
        label: 'Xem kết quả xét nghiệm',
        to: `/patient/lab-results${isUuid(p.patientId) ? `?patientId=${p.patientId}` : ''}`,
        note: !isUuid(p.patientId)
          ? 'Chọn hồ sơ tại trang kết quả để xem thông tin đã công bố.'
          : undefined,
      };
  }
  if (
    session.actorType === 'STAFF' &&
    item.kind === 'BILLING' &&
    session.capabilities.includes('CASHIER')
  ) {
    if (isUuid(p.refundId))
      return {
        label: 'Xem khoản hoàn tiền',
        to: `/staff/cashier?tab=refunds&refundId=${p.refundId}`,
      };
    if (isUuid(p.chargeId))
      return {
        label: 'Xem khoản thu',
        to: `/staff/cashier?tab=charges&chargeId=${p.chargeId}`,
      };
  }
  if (
    session.actorType === 'STAFF' &&
    item.kind === 'DIAGNOSTIC' &&
    session.capabilities.some((c) => c === 'LAB_TECH' || c === 'LAB_REVIEW')
  )
    return { label: 'Mở phòng xét nghiệm', to: '/staff/diagnostic' };
  if (
    session.actorType === 'DOCTOR' &&
    (item.kind === 'CLINICAL' || item.kind === 'DIAGNOSTIC')
  )
    return { label: 'Mở bàn khám bác sĩ', to: '/doctor/clinical' };
  if (
    session.actorType === 'STAFF' &&
    item.kind === 'APPOINTMENT' &&
    session.capabilities.includes('RECEPTION')
  )
    return { label: 'Mở quầy tiếp nhận', to: '/staff/reception' };
  if (
    session.actorType === 'STAFF' &&
    item.kind === 'PHARMACY' &&
    session.capabilities.includes('PHARMACY')
  )
    return { label: 'Mở quầy cấp phát thuốc', to: '/staff/pharmacy' };
}

export async function resolveNotificationTarget(
  target: NotificationTarget,
  billingApi: BillingApi,
  signal: AbortSignal,
): Promise<string> {
  if (target.to) return target.to;
  if (!target.chargeId)
    throw new Error('Thông báo chưa có liên kết nghiệp vụ phù hợp.');
  const { charge } = await billingApi.getCharge(target.chargeId, signal);
  if (
    charge.id !== target.chargeId ||
    !isUuid(charge.patientId) ||
    !isUuid(charge.sourceId)
  )
    throw new Error(
      'Chưa xác minh được khoản thu liên quan. Vui lòng thử lại.',
    );
  if (charge.sourceType === 'APPOINTMENT')
    return `/patient/appointments/${charge.sourceId}`;
  if (charge.sourceType === 'LAB_ORDER' || charge.sourceType === 'MED_HOLD')
    return `/patient/billing?patientId=${charge.patientId}&chargeId=${charge.id}`;
  throw new Error('Khoản thu chưa có liên kết nghiệp vụ phù hợp.');
}
