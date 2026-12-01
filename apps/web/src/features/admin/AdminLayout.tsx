import { NavLink, Outlet } from 'react-router-dom';
import type { WebSession } from '../../app/runtime';
import './admin.css';
const destinations = [
  ['/staff/summary', 'Tổng quan'],
  ['/staff/prices', 'Bảng giá'],
  ['/staff/schedules', 'Ca khám'],
  ['/staff/admin/staff', 'Nhân viên & quyền'],
  ['/staff/admin/audit', 'Nhật ký thao tác'],
  ['/staff/admin/reports', 'Báo cáo thu–hoàn'],
];
export function AdminLayout({ session }: { session?: WebSession }) {
  if (session?.actorType !== 'STAFF' || !session.capabilities.includes('ADMIN'))
    return (
      <section className="state-card" role="alert">
        <h1>Không đủ quyền quản trị</h1>
        <p>Đăng nhập bằng tài khoản được cấp quyền ADMIN để mở mục này.</p>
      </section>
    );
  return (
    <div className="admin-workspace">
      <nav className="admin-navigation" aria-label="Chức năng quản trị">
        {destinations.map(([path, title]) => (
          <NavLink
            key={path}
            to={path}
            end
            className={({ isActive }) => (isActive ? 'is-active' : '')}
          >
            {title}
          </NavLink>
        ))}
      </nav>
      <Outlet key={session.userId} />
    </div>
  );
}
