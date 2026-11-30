import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import type { NotificationApi } from './types';
import './notification.css';

type NotificationContextValue = {
  api: NotificationApi;
  userId?: string;
  unreadCount?: number;
  refreshUnread: () => Promise<void>;
  readKey: (id: string) => string;
};
const NotificationContext = createContext<NotificationContextValue | null>(
  null,
);

export function NotificationProvider({
  api,
  userId,
  children,
}: {
  api: NotificationApi;
  userId?: string;
  children: ReactNode;
}) {
  const [unreadCount, setUnreadCount] = useState<number>();
  const current = useRef<AbortController | null>(null);
  const keys = useRef(new Map<string, string>());
  const refreshUnread = useCallback(async () => {
    current.current?.abort();
    if (!userId) {
      setUnreadCount(undefined);
      return;
    }
    const controller = new AbortController();
    current.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 15_000);
    try {
      const result = await api.list(
        { unreadOnly: true, page: 1, limit: 1 },
        controller.signal,
      );
      if (!controller.signal.aborted) setUnreadCount(result.total);
    } catch {
      if (!controller.signal.aborted) setUnreadCount(undefined);
    } finally {
      clearTimeout(timeout);
    }
  }, [api, userId]);
  useEffect(() => {
    setUnreadCount(undefined);
    void refreshUnread();
    const onFocus = () => {
      void refreshUnread();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      current.current?.abort();
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshUnread]);
  useEffect(() => {
    keys.current.clear();
  }, [userId]);
  const readKey = (id: string) => {
    let key = keys.current.get(id);
    if (!key) {
      key = crypto.randomUUID();
      keys.current.set(id, key);
    }
    return key;
  };
  return (
    <NotificationContext.Provider
      value={{ api, userId, unreadCount, refreshUnread, readKey }}
    >
      {children}
    </NotificationContext.Provider>
  );
}

export function useNotificationContext() {
  const context = useContext(NotificationContext);
  if (!context) throw new Error('NotificationProvider is required.');
  return context;
}

export function NotificationBell() {
  const { userId, unreadCount } = useNotificationContext();
  return (
    <Link
      className="header-bell-btn hn-bell"
      to={userId ? '/notifications' : '/login'}
      aria-label="Thông báo"
      title={
        unreadCount == null ? 'Thông báo' : `${unreadCount} thông báo chưa đọc`
      }
    >
      <Bell size={20} aria-hidden="true" />
      {unreadCount != null && unreadCount > 0 && (
        <span className="hn-bell-count" aria-hidden="true">
          {unreadCount > 99 ? '99+' : unreadCount}
        </span>
      )}
    </Link>
  );
}
