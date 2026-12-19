import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { GatewayTransport } from '../../../app/runtime';
import type { CatalogApi, MedicalService } from '../../catalog/types';
import type { AdminSummary as Summary, AppointmentApi } from '../types';
import { createBillingApi } from '../../billing/api';
import { ErrorPanel } from '../../../shared/ui/ErrorPanel';
import { Loading } from '../../../shared/ui/Loading';
import { formatAppointmentTime } from '../display';
import { AdminPage, isReportDay, todayVN } from '../../../shared/ui/AdminPage';
import './admin-summary.css';

type Revenue = { receivedVnd: number; refundedVnd: number; asOf: string };
type WeekDay = { day: string; data?: Summary; error?: unknown };
const addDays = (day: string, n: number) =>
  new Date(Date.parse(day + 'T00:00:00Z') + n * 86400000)
    .toISOString()
    .slice(0, 10);
const syncLabels: Record<Summary['syncStatus'], string> = {
  PENDING: 'Đang chờ đồng bộ',
  DEGRADED: 'Đồng bộ cần kiểm tra',
  UNKNOWN: 'Chưa xác nhận đồng bộ đầy đủ',
};
const money = (n: number) => n.toLocaleString('vi-VN') + ' ₫';
export function AdminSummary({
  api,
  catalog,
  transport,
}: {
  api: AppointmentApi;
  catalog: CatalogApi;
  transport: GatewayTransport;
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
  const [week, setWeek] = useState<WeekDay[]>();
  const [revenue, setRevenue] = useState<Revenue>();
  const [prices, setPrices] = useState<MedicalService[]>();
  const [errors, setErrors] = useState<Record<string, unknown>>({});
  const validDate = isReportDay(date);
  const weekStart = validDate
    ? addDays(date, -((new Date(date + 'T12:00:00Z').getUTCDay() + 6) % 7))
    : undefined;
  const [revenueError, setRevenueError] = useState<unknown>();
  // BI-010 follows the selected date. The AP-019 chart stays valid for the week
  // until the user refreshes, changes week or changes session.
  useEffect(() => {
    const c = new AbortController();
    const { signal } = c;
    setRevenue(undefined);
    setRevenueError(undefined);
    if (!validDate) return;
    createBillingApi(transport)
      .getReportSummary({ from: date, to: addDays(date, 1) }, signal)
      .then((data) => {
        if (!signal.aborted) setRevenue(data);
      })
      .catch((error) => {
        if (!signal.aborted) setRevenueError(error);
      });
    return () => c.abort();
  }, [transport, date, validDate, revision]);
  useEffect(() => {
    const c = new AbortController();
    const { signal } = c;
    setWeek(undefined);
    setPrices(undefined);
    setErrors({});
    if (!weekStart) return;
    const fail = (key: string) => (error: unknown) => {
      if (!signal.aborted) setErrors((x) => ({ ...x, [key]: error }));
    };
    const days = Array.from({ length: 7 }, (_, i) => ({
      day: addDays(weekStart, i),
    })).filter(({ day }) => isReportDay(day));
    setWeek(days);
    if (api.getAdminSummary) {
      for (const { day } of days) {
        const update = (value: Omit<WeekDay, 'day'>) => {
          if (!signal.aborted)
            setWeek((previous) =>
              previous?.map((item) =>
                item.day === day ? { day, ...value } : item,
              ),
            );
        };
        void api.getAdminSummary(day, signal).then(
          (data) => update({ data }),
          (error) => update({ error }),
        );
      }
    } else fail('appointments')(new Error('Chưa có nguồn tổng hợp lịch khám.'));
    catalog
      .services('', signal)
      .then((x) => {
        if (signal.aborted) return;
        if (
          !Array.isArray(x) ||
          x.some(
            (item) =>
              !item ||
              typeof item.id !== 'string' ||
              typeof item.name !== 'string' ||
              typeof item.code !== 'string' ||
              (item.price != null &&
                (!Number.isSafeInteger(item.price.amountVnd) ||
                  item.price.amountVnd < 0)),
          )
        )
          throw new Error('Danh mục dịch vụ không đúng định dạng.');
        setPrices(x);
      })
      .catch(fail('catalog'));
    return () => c.abort();
  }, [api, catalog, weekStart, revision]);
  const selectedDay = week?.find((x) => x.day === date);
  const selected = selectedDay?.data;
  const max = Math.max(1, ...(week ?? []).map((x) => x.data?.completed ?? 0));
  const loading =
    validDate &&
    ((!revenue && !revenueError) ||
      (!prices && !errors.catalog) ||
      (!errors.appointments &&
        (!week || week.some((x) => !x.data && !x.error))));
  const retry = () => setRevision((x) => x + 1);
  return (
    <div className="hqh-overview">
      <AdminPage
        title="Tổng quan bệnh viện"
        description="Hoạt động khám và viện phí theo ngày Việt Nam."
      >
        <div className="overview-toolbar">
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
          <button
            type="button"
            disabled={date === todayVN()}
            onClick={() => setDate(todayVN())}
          >
            Hôm nay
          </button>
          <button
            type="button"
            disabled={!validDate || loading}
            onClick={retry}
          >
            {loading ? 'Đang cập nhật…' : 'Tải lại tổng quan'}
          </button>
          <span className="field-hint">
            Giờ Việt Nam · Số liệu từng nguồn có mốc cập nhật riêng
          </span>
        </div>
        {!validDate ? (
          <p role="alert">Chọn ngày hợp lệ để xem tổng quan.</p>
        ) : (
          <>
            {errors.appointments != null ? (
              <ErrorPanel error={errors.appointments} onRetry={retry} />
            ) : !selected && !selectedDay?.error ? (
              <Loading label="Đang tải tổng quan lịch khám" />
            ) : null}
            {selectedDay?.error != null && (
              <ErrorPanel error={selectedDay.error} onRetry={retry} />
            )}
            {revenueError != null && (
              <ErrorPanel error={revenueError} onRetry={retry} />
            )}
            <div className="overview-cards">
              {[
                ['Lịch được đặt', selected?.booked],
                ['Đã check-in', selected?.checkedIn],
                ['Khám hoàn tất', selected?.completed],
                ['Lịch đã hủy', selected?.cancelled],
              ].map(([label, value]) => (
                <article className="state-card" key={label}>
                  <span>{label}</span>
                  <strong>{value ?? '—'}</strong>
                  <small>Nguồn: Appointment · AP-019</small>
                </article>
              ))}
            </div>
            <div className="overview-panels">
              <section className="state-card">
                <h2>Lượt khám hoàn tất trong tuần</h2>
                <p className="field-hint">
                  Mỗi ngày là một số liệu độc lập từ Appointment · AP-019.
                </p>
                {week?.some((x) => x.error) && (
                  <p className="field-hint">
                    Một số ngày chưa tải được. Dấu — biểu thị thiếu dữ liệu,
                    không phải 0 lượt khám.
                  </p>
                )}
                <div className="overview-chart">
                  {week?.map((x) => (
                    <div key={x.day}>
                      <strong>{x.data?.completed ?? '—'}</strong>
                      {x.data ? (
                        <meter
                          min={0}
                          max={max}
                          value={x.data.completed}
                          aria-label={`Lượt khám hoàn tất ngày ${x.day}`}
                          title={`Đọc lúc ${formatAppointmentTime(x.data.asOf)}`}
                        />
                      ) : (
                        <span
                          className="overview-missing"
                          aria-label={`${x.error ? 'Chưa tải được' : 'Đang tải'} ngày ${x.day}`}
                        />
                      )}
                      <time dateTime={x.day}>
                        {new Intl.DateTimeFormat('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                        }).format(new Date(x.day + 'T12:00:00Z'))}
                      </time>
                    </div>
                  ))}
                </div>
                {week?.some((x) => x.error) && (
                  <button type="button" disabled={loading} onClick={retry}>
                    Tải lại số liệu tuần
                  </button>
                )}
                {selected && (
                  <p className="field-hint">
                    Báo cáo được đọc lúc {formatAppointmentTime(selected.asOf)}
                    <br />
                    <span role="status">
                      {syncLabels[selected.syncStatus] ?? syncLabels.UNKNOWN}
                    </span>
                    {
                      ' · Tình trạng đồng bộ chung của Appointment, không riêng ngày đang chọn.'
                    }
                  </p>
                )}
              </section>
              <section className="state-card">
                <div className="page-heading">
                  <h2>Viện phí trong ngày</h2>
                  <Link to="/staff/admin/reports">Xem báo cáo theo kỳ →</Link>
                </div>
                {!revenue && !revenueError && (
                  <Loading label="Đang tải viện phí trong ngày" />
                )}
                <dl className="detail-grid">
                  <div>
                    <dt>Đã thu</dt>
                    <dd>{revenue ? money(revenue.receivedVnd) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Đã hoàn</dt>
                    <dd>{revenue ? money(revenue.refundedVnd) : '—'}</dd>
                  </div>
                </dl>
                <p className="field-hint">
                  Nguồn: Billing · BI-010
                  {revenue ? ' · ' + formatAppointmentTime(revenue.asOf) : ''}
                </p>
                <Link to={'/staff/reports?' + new URLSearchParams({ date })}>
                  Xem báo cáo trong ngày →
                </Link>
                <p className="field-hint">
                  Công suất phòng khám và số ca chờ LAB chưa có nguồn tổng hợp.
                </p>
              </section>
            </div>
            <section className="state-card">
              <div className="page-heading">
                <div>
                  <h2>Bảng giá dịch vụ</h2>
                  <p>Giá tham khảo hiện có trong Catalog.</p>
                </div>
                <Link to="/staff/prices">Xem phiên bản giá →</Link>
              </div>
              {errors.catalog != null ? (
                <ErrorPanel error={errors.catalog} onRetry={retry} />
              ) : !prices ? (
                <Loading label="Đang tải danh mục" />
              ) : !prices.length ? (
                <p>Chưa có dịch vụ trong danh mục.</p>
              ) : (
                <div className="pharmacy-table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Dịch vụ</th>
                        <th scope="col">Mã</th>
                        <th scope="col">Giá hiện tại</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prices.map((x) => (
                        <tr key={x.id}>
                          <th scope="row">{x.name}</th>
                          <td>{x.code}</td>
                          <td>
                            {x.price
                              ? money(x.price.amountVnd)
                              : 'Chưa có giá hiệu lực'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </AdminPage>
    </div>
  );
}
