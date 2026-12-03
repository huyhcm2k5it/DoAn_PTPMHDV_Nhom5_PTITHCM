import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, Clock3, Check } from 'lucide-react';
import type { AvailableSlot } from '../types';
import { formatAppointmentTime } from '../display';
import { ErrorPanel } from '../../../shared/ui/ErrorPanel';
import './reschedule.css';

const clock = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
const today = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(),
  );

const appointmentStamp = (value: unknown) => {
  const date = new Date(typeof value === 'string' ? value : '');
  if (!Number.isFinite(date.getTime())) return formatAppointmentTime(value);
  return (
    clock(date.toISOString()) +
    ' · ' +
    new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(date)
  );
};

export function RescheduleAppointment({
  currentTime,
  identity,
  paymentLabel,
  date,
  slots,
  selectedId,
  searching,
  busy,
  error,
  back,
  onDate,
  onSelect,
  onSearch,
  onConfirm,
}: {
  currentTime: unknown;
  identity: ReactNode;
  paymentLabel: string;
  date: string;
  slots?: AvailableSlot[];
  selectedId: string;
  searching: boolean;
  busy: boolean;
  error?: unknown;
  back: string;
  onDate: (value: string) => void;
  onSelect: (id: string) => void;
  onSearch: (event: FormEvent) => void;
  onConfirm: () => void;
}) {
  const [summaryExpanded, setSummaryExpanded] = useState(false);
  const selected = slots?.find((slot) => slot.slotId === selectedId);
  return (
    <div className="reschedule-layout">
      <section
        className="state-card reschedule-picker"
        aria-label="Chọn lịch khám mới"
      >
        <header className="reschedule-section-heading">
          <span className="reschedule-icon">
            <CalendarDays size={22} aria-hidden="true" />
          </span>
          <div>
            <h2>Chọn lịch khám mới</h2>
            <p>Chọn ngày và giờ phù hợp với bạn.</p>
          </div>
        </header>
        <form className="reschedule-date-form" onSubmit={onSearch}>
          <label htmlFor="reschedule-date">
            Ngày khám mới
            <input
              id="reschedule-date"
              type="date"
              min={today()}
              required
              value={date}
              onChange={(e) => onDate(e.target.value)}
              disabled={busy || searching}
            />
          </label>
          <button
            type="submit"
            className="button button-primary"
            disabled={busy || searching || !date}
          >
            {searching ? 'Đang tìm giờ trống…' : 'Tìm khung giờ'}
          </button>
        </form>
        <section
          className="reschedule-availability"
          aria-label="Giờ khám còn trống"
          aria-busy={searching}
        >
          <div className="reschedule-slots-heading">
            <h3>Giờ khám còn trống</h3>
            {slots && !searching && <span>{slots.length} khung giờ</span>}
          </div>
          {searching ? (
            <div className="reschedule-placeholder" role="status">
              <Clock3 size={28} aria-hidden="true" />
              <p>Đang kiểm tra lịch của bác sĩ…</p>
            </div>
          ) : slots === undefined ? (
            <div className="reschedule-placeholder">
              <CalendarDays size={32} aria-hidden="true" />
              <strong>Tìm giờ khám theo ngày bạn chọn</strong>
              <p>Bấm “Tìm khung giờ” để xem các giờ còn chỗ.</p>
            </div>
          ) : !slots.length ? (
            <div className="reschedule-placeholder" role="status">
              <CalendarDays size={32} aria-hidden="true" />
              <strong>Chưa có giờ trống phù hợp</strong>
              <p>
                Chọn ngày khác để tiếp tục. Giờ hiện tại không nằm trong danh
                sách đổi lịch.
              </p>
            </div>
          ) : (
            <div className="reschedule-slot-grid">
              {slots.map((slot) => (
                <button
                  type="button"
                  key={slot.slotId}
                  className={
                    'reschedule-slot' +
                    (selectedId === slot.slotId ? ' is-selected' : '')
                  }
                  aria-pressed={selectedId === slot.slotId}
                  disabled={busy}
                  onClick={() => onSelect(slot.slotId)}
                >
                  <span>
                    <Clock3 size={15} aria-hidden="true" />
                    {clock(slot.startAt)}
                    {selectedId === slot.slotId && (
                      <Check size={16} aria-hidden="true" />
                    )}
                  </span>
                  <small>Còn {slot.remainingCapacity} chỗ</small>
                </button>
              ))}
            </div>
          )}
        </section>
        {error != null && <ErrorPanel error={error} />}
        <div
          className={
            'reschedule-selection' + (selected ? ' has-selection' : '')
          }
          aria-live="polite"
        >
          {selected ? (
            <>
              <span>Lịch mới đã chọn</span>
              <strong>{appointmentStamp(selected.startAt)}</strong>
            </>
          ) : (
            <p>Chọn một khung giờ để xác nhận thay đổi.</p>
          )}
        </div>
        <footer className="reschedule-actions">
          <Link className="button button-secondary" to={back}>
            Giữ lịch hiện tại
          </Link>
          <button
            type="button"
            className="button button-primary"
            disabled={!selected || busy || searching}
            onClick={onConfirm}
          >
            {busy ? 'Đang đổi lịch…' : 'Xác nhận đổi lịch'}
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </footer>
      </section>
      <aside
        className="reschedule-summary"
        aria-label="Lịch khám hiện tại"
        data-expanded={summaryExpanded}
      >
        <section className="state-card reschedule-current">
          <p className="eyebrow">LỊCH HIỆN TẠI</p>
          <div className="reschedule-current-time">
            <span className="reschedule-icon">
              <CalendarDays size={22} aria-hidden="true" />
            </span>
            <div>
              <strong>{appointmentStamp(currentTime)}</strong>
              <span>Lịch khám đã xác nhận</span>
            </div>
          </div>
          {identity}
          <button
            type="button"
            className="reschedule-summary-toggle"
            aria-expanded={summaryExpanded}
            aria-controls="reschedule-summary-fields"
            onClick={() => setSummaryExpanded((value) => !value)}
          >
            {summaryExpanded ? 'Thu gọn thông tin' : 'Chi tiết người khám'}
          </button>
          <div
            className={
              'reschedule-payment' +
              (paymentLabel === 'Đã thanh toán' ? ' is-paid' : '')
            }
          >
            {paymentLabel === 'Đã thanh toán' ? (
              <Check size={16} aria-hidden="true" />
            ) : (
              <Clock3 size={16} aria-hidden="true" />
            )}
            <span>{paymentLabel}</span>
          </div>
        </section>
        <div className="reschedule-note">
          <h3>Thông tin khi đổi lịch</h3>
          <p>Bạn tiếp tục khám với cùng bác sĩ và dịch vụ.</p>
          <p>
            Lịch hiện tại được giữ nguyên cho đến khi hệ thống xác nhận đổi lịch
            thành công.
          </p>
        </div>
      </aside>
    </div>
  );
}
