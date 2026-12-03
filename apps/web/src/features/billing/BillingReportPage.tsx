import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  ArrowDownLeft,
  ArrowUpRight,
  CalendarCheck2,
  CalendarDays,
  CheckCheck,
  Clock3,
  Database,
  Info,
  RefreshCw,
  Wallet,
} from 'lucide-react';
import {
  AdminPage,
  adminDate,
  nextDay,
  todayVN,
  isReportDay,
} from '../../shared/ui/AdminPage';
import { ErrorPanel } from '../../shared/ui/ErrorPanel';
import { Loading } from '../../shared/ui/Loading';
import type { AppointmentApi, AdminSummary } from '../appointment/types';
import type { AdminReportSummary, BillingApi } from './types';
import './billing-report.css';

export function BillingReportPage({
  api,
  appointmentApi,
}: {
  api: BillingApi;
  appointmentApi: AppointmentApi;
}) {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') ?? todayVN();
  const setDate = (value: string) =>
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('date', value);
      return next;
    });
  const [revision, setRevision] = useState(0);
  const [billing, setBilling] = useState<AdminReportSummary>();
  const [appointments, setAppointments] = useState<AdminSummary>();
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  const validDate = isReportDay(date);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setBilling(undefined);
    setAppointments(undefined);
    setErrors({});
    if (!validDate) return () => controller.abort();
    const fail = (source: string) => (error: unknown) => {
      if (!signal.aborted)
        setErrors((previous) => ({ ...previous, [source]: error }));
    };
    api
      .getReportSummary({ from: date, to: nextDay(date) }, signal)
      .then((value) => {
        if (signal.aborted) return;
        if (
          ![value.receivedVnd, value.refundedVnd].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          ) ||
          !Number.isFinite(Date.parse(value.asOf))
        )
          throw new Error('Số liệu viện phí không đúng định dạng.');
        setBilling(value);
      })
      .catch(fail('billing'));
    if (appointmentApi.getAdminSummary)
      appointmentApi
        .getAdminSummary(date, signal)
        .then((value) => {
          if (signal.aborted) return;
          if (
            ![value.booked, value.completed].every(
              (n) => Number.isSafeInteger(n) && n >= 0,
            ) ||
            !Number.isFinite(Date.parse(value.asOf))
          )
            throw new Error('Số liệu lịch khám không đúng định dạng.');
          setAppointments(value);
        })
        .catch(fail('appointments'));
    else fail('appointments')(new Error('Chưa có nguồn tổng hợp lịch khám.'));
    return () => controller.abort();
  }, [api, appointmentApi, date, validDate, revision]);
  const money = (value: number) => value.toLocaleString('vi-VN') + ' ₫';
  const billingPending = validDate && !billing && !errors.billing;
  const appointmentPending = validDate && !appointments && !errors.appointments;
  const loading = billingPending || appointmentPending;
  const comparisonMax = Math.max(
    1,
    billing?.receivedVnd ?? 0,
    billing?.refundedVnd ?? 0,
  );
  return (
    <div className="br-dashboard">
      <AdminPage title="Báo cáo vận hành">
        <div className="br-toolbar">
          <div className="br-date-group">
            <span className="br-icon">
              <CalendarDays aria-hidden="true" size={22} />
            </span>
            <label>
              Ngày báo cáo
              <input
                type="date"
                required
                min="0001-01-01"
                max="9999-12-30"
                aria-invalid={!validDate}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </label>
          </div>
          <div className="br-tools">
            <span className="br-timezone">
              <Clock3 aria-hidden="true" size={14} />
              Giờ Việt Nam
            </span>
            <button
              type="button"
              className="br-today"
              disabled={date === todayVN()}
              onClick={() => setDate(todayVN())}
            >
              Hôm nay
            </button>
            <button
              type="button"
              className="br-refresh"
              disabled={!validDate || loading}
              onClick={() => setRevision((n) => n + 1)}
            >
              <RefreshCw
                aria-hidden="true"
                size={16}
                className={loading ? 'br-spinning' : ''}
              />
              Tải lại báo cáo
            </button>
          </div>
        </div>
        {!validDate ? (
          <p role="alert" className="br-scope">
            Vui lòng chọn ngày báo cáo.
          </p>
        ) : (
          <>
            <div className="br-grid">
              <section
                className="br-finance br-panel"
                aria-labelledby="billing-report-heading"
                aria-busy={!!billingPending}
              >
                <div className="br-card-heading">
                  <span className="br-icon">
                    <Wallet aria-hidden="true" size={22} />
                  </span>
                  <div>
                    <p className="br-eyebrow">TÀI CHÍNH TRONG NGÀY</p>
                    <h2 id="billing-report-heading">Thu và hoàn viện phí</h2>
                  </div>
                  <span className="br-unit">VND</span>
                </div>
                {errors.billing ? (
                  <ErrorPanel
                    error={errors.billing}
                    onRetry={() => setRevision((n) => n + 1)}
                  />
                ) : !billing ? (
                  <Loading label="Đang tải báo cáo viện phí" />
                ) : (
                  <>
                    <div className="br-received">
                      <span>
                        <ArrowDownLeft aria-hidden="true" size={18} />
                        Đã thu
                      </span>
                      <strong>{money(billing.receivedVnd)}</strong>
                      <p>Tổng tiền đã thu trong ngày báo cáo</p>
                    </div>
                    <div className="br-refunded">
                      <span className="br-refund-label">
                        <ArrowUpRight aria-hidden="true" size={18} />
                        <span>
                          Đã hoàn<small>Giao dịch hoàn tiền thành công</small>
                        </span>
                      </span>
                      <strong>{money(billing.refundedVnd)}</strong>
                    </div>
                    <div className="br-comparison">
                      <div>
                        <span>So sánh thu / hoàn</span>
                        <span>Cùng thang đo</span>
                      </div>
                      <label>
                        <span>Thu</span>
                        <meter
                          min={0}
                          max={comparisonMax}
                          value={billing.receivedVnd}
                          title={money(billing.receivedVnd)}
                          aria-label="Số tiền đã thu trên cùng thang đo"
                        />
                      </label>
                      <label>
                        <span>Hoàn</span>
                        <meter
                          min={0}
                          max={comparisonMax}
                          value={billing.refundedVnd}
                          title={money(billing.refundedVnd)}
                          aria-label="Số tiền đã hoàn trên cùng thang đo"
                        />
                      </label>
                    </div>
                  </>
                )}
              </section>
              <section
                className="br-activity br-panel"
                aria-labelledby="appointment-report-heading"
                aria-busy={!!appointmentPending}
              >
                <div className="br-card-heading">
                  <span className="br-icon">
                    <Activity aria-hidden="true" size={22} />
                  </span>
                  <div>
                    <p className="br-eyebrow">CHĂM SÓC NGƯỜI BỆNH</p>
                    <h2 id="appointment-report-heading">Hoạt động khám</h2>
                  </div>
                </div>
                {errors.appointments ? (
                  <ErrorPanel
                    error={errors.appointments}
                    onRetry={() => setRevision((n) => n + 1)}
                  />
                ) : !appointments ? (
                  <Loading label="Đang tải báo cáo lịch khám" />
                ) : (
                  <>
                    <div className="br-appointment-metric">
                      <span className="br-icon">
                        <CalendarCheck2 aria-hidden="true" size={23} />
                      </span>
                      <div>
                        <span>Lịch được đặt</span>
                        <strong>{appointments.booked}</strong>
                      </div>
                      <span className="br-metric-unit">lịch</span>
                    </div>
                    <div className="br-appointment-metric br-completed">
                      <span className="br-icon">
                        <CheckCheck aria-hidden="true" size={23} />
                      </span>
                      <div>
                        <span>Khám hoàn tất</span>
                        <strong>{appointments.completed}</strong>
                      </div>
                      <span className="br-metric-unit">lượt</span>
                    </div>
                    <div className="br-sync">
                      <span className="br-status-dot" aria-hidden="true" />
                      <p role="status">
                        {appointments.syncStatus === 'PENDING'
                          ? 'Đang chờ đồng bộ'
                          : appointments.syncStatus === 'DEGRADED'
                            ? 'Đồng bộ cần kiểm tra'
                            : 'Chưa xác nhận đồng bộ đầy đủ'}
                      </p>
                    </div>
                  </>
                )}
              </section>
            </div>
            <section
              className="br-sources"
              aria-labelledby="report-sources-heading"
            >
              <div className="br-sources-title">
                <Database aria-hidden="true" size={18} />
                <div>
                  <h2 id="report-sources-heading">Mốc cập nhật dữ liệu</h2>
                  <p>Mỗi nguồn có thời điểm cập nhật riêng.</p>
                </div>
              </div>
              <div className="br-source-item">
                <span className="br-source-dot" aria-hidden="true" />
                <div>
                  <strong>Viện phí</strong>
                  <p>
                    {billing
                      ? `Nguồn: Billing · asOf ${adminDate(billing.asOf)}`
                      : errors.billing
                        ? 'Chưa tải được dữ liệu Billing'
                        : 'Đang tải dữ liệu Billing'}
                  </p>
                </div>
              </div>
              <div className="br-source-item">
                <span
                  className="br-source-dot br-source-appointment"
                  aria-hidden="true"
                />
                <div>
                  <strong>Lịch khám</strong>
                  <p>
                    {appointments
                      ? `Nguồn: Appointment · asOf ${adminDate(appointments.asOf)}`
                      : errors.appointments
                        ? 'Chưa tải được dữ liệu Appointment'
                        : 'Đang tải dữ liệu Appointment'}
                  </p>
                </div>
              </div>
            </section>
          </>
        )}
        <div className="br-scope">
          <Info aria-hidden="true" size={18} />
          <p>
            Công suất phòng khám và số ca chờ xét nghiệm chưa có nguồn tổng hợp.
            Báo cáo không bao gồm các KPI này.
          </p>
        </div>
      </AdminPage>
    </div>
  );
}
