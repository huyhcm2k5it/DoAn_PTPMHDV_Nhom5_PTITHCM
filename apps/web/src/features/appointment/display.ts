const time = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Asia/Ho_Chi_Minh',
});
export function formatAppointmentTime(value: unknown) {
  const date = new Date(typeof value === 'string' ? value : '');
  return Number.isFinite(date.getTime())
    ? time.format(date)
    : 'Chưa có thông tin';
}
export const appointmentLabels: Record<string, string> = {
  SETTLEMENT_LOCKED: 'Đang xác nhận thanh toán',
  CONFIRMED: 'Đã xác nhận',
  PENDING_PAYMENT: 'Chờ thanh toán',
  CHECKED_IN: 'Đã tiếp nhận',
  IN_SERVICE: 'Đang khám',
  COMPLETED: 'Đã hoàn thành',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Đã hết hạn',
  NO_SHOW: 'Vắng mặt',
};

export const chargeLabels: Record<string, string> = {
  OPEN: 'Chưa thanh toán',
  VOID: 'Khoản thu đã vô hiệu',
  REJECTED: 'Khoản thu bị từ chối',
  PENDING: 'Chưa xác nhận thanh toán',
  UNPAID: 'Chưa thanh toán',
  PAYMENT_PENDING: 'Đang chờ thanh toán',
  PENDING_PAYMENT: 'Chờ thanh toán',
  PAID: 'Đã thanh toán',
  CANCELLED: 'Đã hủy khoản thu',
  REFUNDED: 'Đã hoàn tiền',
  REFUND_PENDING: 'Đang chờ hoàn tiền',
  FAILED: 'Thanh toán chưa thành công',
  UNKNOWN: 'Đang đối soát thanh toán',
};
export const chargeSyncLabels: Record<string, string> = {
  REJECTED: 'Không tạo được khoản thu',
  PENDING: 'Đang tạo khoản thu',
  CREATED: 'Đã tạo khoản thu',
  FAILED: 'Chưa đồng bộ được khoản thu',
  UNKNOWN: 'Đang kiểm tra đồng bộ',
};

export function shortAppointmentId(id: string) {
  return /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(id) ? '#' + id.slice(0, 8) : id;
}
