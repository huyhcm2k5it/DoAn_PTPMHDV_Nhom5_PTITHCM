import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, KeyRound, LogOut } from 'lucide-react';
import type { WebSession } from '../../app/runtime';
import { logoutUser } from '../../app/runtime';
import './account.css';

export function AccountMenu({
  session,
  roleCaption,
  displayName,
}: {
  session?: WebSession;
  roleCaption: string;
  displayName?: string;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const profile = (
    <span className="header-user-profile">
      <span className="header-user-name">
        {displayName ??
          (session
            ? `Người dùng #${session.userId.slice(-6)}`
            : 'Chưa đăng nhập')}
      </span>
      <span className="header-user-role">{roleCaption}</span>
    </span>
  );
  if (!session) return profile;
  return (
    <details
      className="identity-account-menu"
      ref={menu}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.currentTarget.open = false;
          event.currentTarget.querySelector('summary')?.focus();
        }
      }}
    >
      <summary aria-label="Menu tài khoản">
        {profile}
        <ChevronDown size={15} aria-hidden="true" />
      </summary>
      <div className="identity-account-dropdown">
        <Link
          to="/account/password"
          onClick={() => menu.current?.removeAttribute('open')}
        >
          <KeyRound size={16} aria-hidden="true" />
          Đổi mật khẩu
        </Link>
        <button
          type="button"
          onClick={() => {
            menu.current?.removeAttribute('open');
            void logoutUser();
          }}
        >
          <LogOut size={16} aria-hidden="true" />
          Đăng xuất
        </button>
      </div>
    </details>
  );
}
