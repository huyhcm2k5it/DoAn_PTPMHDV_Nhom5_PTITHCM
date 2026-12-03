import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import './admin.css';

export function AdminPage({
  title,
  description = 'Theo dõi hoạt động và hiệu quả vận hành trong ngày.',
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="page-content quan-workflow hqh-admin">
      <header className="page-heading">
        <div>
          <p className="eyebrow">KHÔNG GIAN LÀM VIỆC</p>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
      </header>
      {children}
    </section>
  );
}

export function AdminNav() {
  return (
    <nav className="ha-navigation" aria-label="Quản trị">
      <div>
        {[
          ['/staff/summary', 'Tổng quan'],
          ['/staff/prices', 'Phiên bản giá'],
          ['/staff/schedules', 'Lịch ca'],
          ['/staff/permissions', 'Phân quyền'],
          ['/staff/audit', 'Nhật ký'],
          ['/staff/reports', 'Báo cáo'],
        ].map(([to, label]) => (
          <NavLink key={to} to={to}>
            {label}
          </NavLink>
        ))}
      </div>
    </nav>
  );
}

export function AdminPagination({
  page,
  total,
  busy,
  onChange,
}: {
  page: number;
  total: number;
  busy: boolean;
  onChange: (page: number) => void;
}) {
  return (
    <nav className="ha-pagination" aria-label="Phân trang">
      <span>
        {total} bản ghi · Trang {page}
      </span>
      <button
        type="button"
        disabled={busy || page <= 1}
        onClick={() => onChange(page - 1)}
      >
        Trang trước
      </button>
      <button
        type="button"
        disabled={busy || page * 20 >= total}
        onClick={() => onChange(page + 1)}
      >
        Trang sau
      </button>
    </nav>
  );
}

export function adminDate(value: string) {
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
}

export const todayVN = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
    new Date(),
  );
export const nextDay = (day: string) =>
  new Date(Date.parse(day + 'T00:00:00Z') + 86400000)
    .toISOString()
    .slice(0, 10);

export const isReportDay = (day: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(day) &&
  Number.isFinite(Date.parse(day + 'T00:00:00Z')) &&
  new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day &&
  day >= '0001-01-01' &&
  day < '9999-12-31';
