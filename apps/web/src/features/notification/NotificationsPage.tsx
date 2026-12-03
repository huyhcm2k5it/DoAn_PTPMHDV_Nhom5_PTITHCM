import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Bell, Check, CircleAlert, LoaderCircle } from 'lucide-react';
import type { WebSession } from '../../app/runtime';
import type { BillingApi } from '../billing/types';
import type { NotificationList, UserNotification } from './types';
import { useNotificationContext } from './NotificationProvider';
import { notificationTarget, resolveNotificationTarget } from './targets';

export function NotificationsPage({
  session,
  billingApi,
  homePath,
}: {
  session?: WebSession;
  billingApi: BillingApi;
  homePath: string;
}) {
  if (!session)
    return (
      <section className="page-content hqh-notifications">
        <h1>Thông báo</h1>
        <p>Đăng nhập để xem thông báo dành cho tài khoản của bạn.</p>
        <Link className="hn-button" to="/login">
          Đăng nhập
        </Link>
      </section>
    );
  return (
    <NotificationListPage
      key={session.userId}
      session={session}
      billingApi={billingApi}
      homePath={homePath}
    />
  );
}

function NotificationListPage({
  session,
  billingApi,
  homePath,
}: {
  session: WebSession;
  billingApi: BillingApi;
  homePath: string;
}) {
  const { api, readKey, refreshUnread, unreadCount } = useNotificationContext();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const unreadOnly = params.get('filter') === 'unread';
  const requestedPage = Number(params.get('page'));
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const [data, setData] = useState<NotificationList>({ items: [], total: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const [actionError, setActionError] = useState<unknown>();
  const [revision, setRevision] = useState(0);
  const [selectedId, setSelectedId] = useState('');
  const [busyId, setBusyId] = useState('');
  const [message, setMessage] = useState('');
  const listRequest = useRef<AbortController | null>(null);
  const mutation = useRef<AbortController | null>(null);
  const locked = useRef(false);
  const selected =
    data.items.find((item) => item.id === selectedId) ??
    data.items.find((item) => !item.readAt) ??
    data.items[0];

  useEffect(() => {
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setError(undefined);
    const timeout = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      setLoading(false);
      setError(
        new Error('Kết nối phản hồi chậm. Vui lòng thử tải lại thông báo.'),
      );
    }, 15_000);
    void api
      .list({ page, limit: 20, unreadOnly }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (
          page > 1 &&
          result.items.length === 0 &&
          result.total <= (page - 1) * 20
        ) {
          setParams(
            {
              filter: unreadOnly ? 'unread' : 'all',
              page: String(Math.max(1, Math.ceil(result.total / 20))),
            },
            { replace: true },
          );
          return;
        }
        setData(result);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(caught);
      })
      .finally(() => {
        clearTimeout(timeout);
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [api, session.userId, page, unreadOnly, revision]);
  useEffect(
    () => () => {
      mutation.current?.abort();
    },
    [],
  );

  function reload() {
    if (locked.current) return;
    setRevision((v) => v + 1);
    void refreshUnread();
  }
  function filter(value: 'all' | 'unread') {
    if (!locked.current) setParams({ filter: value });
  }
  async function actOn(item: UserNotification, open: boolean) {
    if (locked.current || loading) return;
    locked.current = true;
    setBusyId(item.id);
    setSelectedId(item.id);
    setActionError(undefined);
    setMessage('');
    listRequest.current?.abort();
    setLoading(false);
    const controller = new AbortController();
    mutation.current = controller;
    const { signal } = controller;
    const timeout = window.setTimeout(() => {
      if (signal.aborted) return;
      controller.abort();
      locked.current = false;
      setBusyId('');
      setActionError(
        new Error(
          'Chưa xác nhận được kết quả. Tải lại hoặc thử lại; trạng thái đọc sẽ lấy từ hệ thống.',
        ),
      );
    }, 15_000);
    try {
      const target = open ? notificationTarget(item, session) : undefined;
      const destination = target
        ? await resolveNotificationTarget(target, billingApi, signal)
        : undefined;
      if (signal.aborted) return;
      if (open && !destination)
        throw new Error('Thông báo này chưa có liên kết nghiệp vụ phù hợp.');
      if (!item.readAt) {
        const result = await api.markRead(item.id, readKey(item.id), signal);
        if (signal.aborted) return;
        setData((previous) => ({
          total: unreadOnly ? Math.max(0, previous.total - 1) : previous.total,
          items: unreadOnly
            ? previous.items.filter((row) => row.id !== item.id)
            : previous.items.map((row) =>
                row.id === item.id ? { ...row, readAt: result.readAt } : row,
              ),
        }));
        setMessage('Đã đánh dấu thông báo đã đọc.');
        void refreshUnread();
        if (unreadOnly) {
          // Refill the page from the server after removing a row from the filtered list.
          setRevision((v) => v + 1);
        }
      }
      if (destination) navigate(destination);
    } catch (caught) {
      if (!signal.aborted) setActionError(caught);
    } finally {
      clearTimeout(timeout);
      if (!signal.aborted) {
        locked.current = false;
        setBusyId('');
      }
    }
  }

  return (
    <section
      className="page-content hqh-notifications"
      aria-labelledby="notifications-heading"
    >
      <header className="hn-heading">
        <span className="page-eyebrow">
          {session.actorType === 'PATIENT'
            ? 'CHĂM SÓC SỨC KHỎE'
            : 'KHÔNG GIAN LÀM VIỆC'}
        </span>
        <h1 id="notifications-heading">Thông báo</h1>
        <p>
          Cập nhật dành cho tài khoản của bạn ·{' '}
          {session.actorType === 'PATIENT'
            ? 'Tài khoản bệnh nhân'
            : session.actorType === 'DOCTOR'
              ? 'Tài khoản bác sĩ'
              : 'Tài khoản nhân viên'}
        </p>
      </header>
      <div className="hn-toolbar">
        <div role="group" aria-label="Lọc thông báo" className="hn-filters">
          <button
            type="button"
            aria-pressed={!unreadOnly}
            disabled={!!busyId}
            onClick={() => filter('all')}
          >
            Tất cả
          </button>
          <button
            type="button"
            aria-pressed={unreadOnly}
            disabled={!!busyId}
            onClick={() => filter('unread')}
          >
            Chưa đọc
          </button>
        </div>
        <button
          className="hn-mark"
          type="button"
          disabled={loading || !!busyId || !selected || !!selected.readAt}
          aria-describedby={selected ? 'hn-selection' : undefined}
          onClick={() => selected && void actOn(selected, false)}
        >
          {busyId ? (
            <LoaderCircle size={15} className="hn-spinner" aria-hidden="true" />
          ) : (
            <Check size={15} aria-hidden="true" />
          )}
          Đánh dấu thông báo này đã đọc
        </button>
      </div>
      {selected && (
        <p id="hn-selection" className="hn-sr-only">
          Thông báo đang chọn: {selected.title}
        </p>
      )}
      {message && (
        <p className="hn-feedback" role="status">
          {message}
        </p>
      )}
      {actionError != null && <NotificationError error={actionError} />}
      {error != null && <NotificationError error={error} retry={reload} />}
      {loading && (
        <div
          className="hn-loading"
          role="status"
          aria-label="Đang tải thông báo"
        >
          <div className="hn-loading-title">
            <LoaderCircle className="hn-spinner" size={19} aria-hidden="true" />
            Đang tải thông báo…
          </div>
          <p>Vui lòng chờ trong giây lát.</p>
          <div className="hn-skeleton" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
        </div>
      )}
      {!loading && error == null && data.items.length === 0 && (
        <div className="hn-empty">
          {unreadOnly ? (
            <Check size={22} aria-hidden="true" />
          ) : (
            <Bell size={22} aria-hidden="true" />
          )}
          <h2>
            {unreadOnly ? 'Bạn đã đọc hết thông báo' : 'Bạn chưa có thông báo'}
          </h2>
          <p>
            {unreadOnly
              ? 'Không có thông báo chưa đọc. Bạn có thể xem lại trong mục Tất cả.'
              : 'Các cập nhật về lịch khám và thanh toán sẽ xuất hiện tại đây.'}
          </p>
          {unreadOnly ? (
            <button
              type="button"
              className="hn-button"
              onClick={() => filter('all')}
            >
              Xem tất cả thông báo
            </button>
          ) : (
            <Link className="hn-button" to={homePath}>
              Về trang chủ
            </Link>
          )}
        </div>
      )}
      {data.items.length > 0 && (
        <ul
          className="hn-list"
          aria-label="Danh sách thông báo"
          aria-busy={loading}
        >
          {data.items.map((item) => {
            const target = notificationTarget(item, session);
            const isSelected = selected?.id === item.id;
            return (
              <li
                key={item.id}
                className={`hn-item ${!item.readAt ? 'is-unread' : ''} ${isSelected ? 'is-selected' : ''}`}
              >
                <div className="hn-item-top">
                  <h2>
                    <button
                      type="button"
                      className="hn-title"
                      aria-pressed={isSelected}
                      disabled={loading || !!busyId}
                      aria-label={`Chọn thông báo: ${item.title}`}
                      onClick={() => {
                        setSelectedId(item.id);
                        setActionError(undefined);
                        setMessage('');
                      }}
                    >
                      {item.title || 'Thông báo hệ thống'}
                    </button>
                  </h2>
                  <time dateTime={item.createdAt}>
                    {timeLabel(item.createdAt)}
                  </time>
                </div>
                <p className="hn-body">{item.body}</p>
                <div className="hn-item-bottom">
                  <span
                    className={`hn-read-state ${item.readAt ? 'is-read' : ''}`}
                  >
                    {item.readAt ? (
                      <Check size={12} aria-hidden="true" />
                    ) : (
                      <span className="hn-unread-dot" aria-hidden="true" />
                    )}
                    {item.readAt ? 'Đã đọc' : 'Chưa đọc'}
                  </span>
                  {isSelected && target && (
                    <button
                      className="hn-open"
                      type="button"
                      disabled={loading || !!busyId}
                      onClick={() => void actOn(item, true)}
                    >
                      {target.label} →
                    </button>
                  )}
                </div>
                {isSelected && target?.note && (
                  <p className="hn-target-note">{target.note}</p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!loading &&
        !unreadOnly &&
        data.items.length > 0 &&
        unreadCount === 0 && (
          <p className="hn-feedback" role="status">
            Tất cả thông báo đã được đọc.
          </p>
        )}
      {!loading && data.total > 20 && (
        <nav className="hn-pagination" aria-label="Phân trang thông báo">
          <span>
            Trang {page} / {Math.ceil(data.total / 20)} · {data.total} thông báo
          </span>
          <div>
            <button
              type="button"
              disabled={page <= 1 || !!busyId}
              onClick={() =>
                setParams({
                  filter: unreadOnly ? 'unread' : 'all',
                  page: String(page - 1),
                })
              }
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={page * 20 >= data.total || !!busyId}
              onClick={() =>
                setParams({
                  filter: unreadOnly ? 'unread' : 'all',
                  page: String(page + 1),
                })
              }
            >
              Trang sau
            </button>
          </div>
        </nav>
      )}
      <footer className="hn-footer">
        <Link to={homePath}>← Về trang chủ</Link>
        <button type="button" disabled={loading || !!busyId} onClick={reload}>
          Tải lại
        </button>
      </footer>
    </section>
  );
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Asia/Bangkok',
  }).format(new Date(value));
}
function NotificationError({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  const failure = error as {
    status?: number;
    message?: string;
    correlationId?: string;
  };
  return (
    <div className="hn-error" role="alert">
      <CircleAlert size={20} aria-hidden="true" />
      <div>
        <h2>
          {failure?.status === 403
            ? 'Không có quyền xem thông báo'
            : failure?.status === 401
              ? 'Phiên đăng nhập đã hết hạn'
              : 'Không thể tải thông báo'}
        </h2>
        <p>
          {failure?.message ||
            'Vui lòng kiểm tra kết nối và thử lại. Trạng thái đã xác nhận được giữ nguyên.'}
        </p>
        {failure?.correlationId && (
          <small>Mã tra cứu: {failure.correlationId}</small>
        )}
        {retry && (
          <button type="button" className="hn-button" onClick={retry}>
            Thử lại
          </button>
        )}
      </div>
    </div>
  );
}
