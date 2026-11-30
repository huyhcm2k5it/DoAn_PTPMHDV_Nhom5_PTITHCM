import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { RefreshCw, Search } from 'lucide-react';
import type { WebSession } from '../../app/runtime';
import type { AppointmentApi } from '../appointment/types';
import type { BillingApi, Charge, Refund } from './types';
import {
  chargeNames,
  moneyVnd,
  refundNames,
  sourceNames,
} from './cashierModel';
import { ChargePanel, RefundPanel } from './CashierPanels';
import { CashierError } from './CashierUI';
import './cashier.css';

export function CashierPage(props: {
  api: BillingApi;
  appointmentApi?: AppointmentApi;
  session?: WebSession;
}) {
  if (
    props.session?.actorType !== 'STAFF' ||
    !props.session.capabilities.includes('CASHIER')
  ) {
    return (
      <section className="page-content hqh-cashier" role="alert">
        <h1>Không đủ quyền thu ngân</h1>
        <p>
          Cần đăng nhập bằng tài khoản nhân viên có quyền thu ngân để thu viện
          phí và hoàn tiền.
        </p>
      </section>
    );
  }
  return <CashierWorkspace {...props} userId={props.session.userId} />;
}

function CashierWorkspace({
  api,
  appointmentApi,
  userId,
}: {
  api: BillingApi;
  appointmentApi?: AppointmentApi;
  userId: string;
}) {
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'refunds' ? 'refunds' : 'charges';
  const refundTab = tab === 'refunds';
  const filter = params.get('state') ?? (refundTab ? 'REQUESTED' : 'OPEN');
  const requestedPage = Number(params.get('page'));
  const page =
    Number.isSafeInteger(requestedPage) && requestedPage > 0
      ? requestedPage
      : 1;
  const query = params.get('q') || '';
  const searchKind =
    params.get('kind') === 'patient' && !refundTab ? 'patient' : 'id';
  const selectedId = params.get(refundTab ? 'refundId' : 'chargeId') || '';
  const [searchText, setSearchText] = useState(query);
  const [kind, setKind] = useState(searchKind);
  const [items, setItems] = useState<Array<Charge | Refund>>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const [revision, setRevision] = useState(0);
  const [queueOpen, setQueueOpen] = useState(false);
  const refresh = useCallback(() => setRevision((v) => v + 1), []);
  const choose = (id: string) => {
    setQueueOpen(false);
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set(refundTab ? 'refundId' : 'chargeId', id);
      return next;
    });
  };
  const changeTab = (nextTab: string) => setParams({ tab: nextTab });
  const changeFilter = (state: string) =>
    setParams((previous) => {
      const next = new URLSearchParams(previous);
      next.set('state', state);
      next.set('page', '1');
      return next;
    });
  useEffect(() => {
    setSearchText(query);
    setKind(searchKind);
  }, [query, searchKind, tab]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setItems([]);
    setTotal(0);
    setError(undefined);
    async function load() {
      const state = filter === 'ALL' ? undefined : filter;
      let result: { items: Array<Charge | Refund>; total: number };
      if (query && searchKind === 'id') {
        const item = refundTab
          ? await api.getRefund(query, controller.signal)
          : (await api.getCharge(query, controller.signal))?.charge;
        if (!item || item.id !== query)
          throw new Error(
            'Kết quả tìm kiếm không khớp mã đã nhập. Vui lòng tải lại.',
          );
        result = { items: [item], total: 1 };
      } else if (refundTab)
        result = await api.listRefunds(
          { state, page, limit: 10 },
          controller.signal,
        );
      else if (query)
        result = await api.getPatientCharges(
          query,
          { state, page, limit: 10 },
          controller.signal,
        );
      else
        result = await api.getCharges(
          { state, page, limit: 10 },
          controller.signal,
        );
      if (controller.signal.aborted) return;
      if (
        !Array.isArray(result.items) ||
        !Number.isSafeInteger(result.total) ||
        result.total < 0
      )
        throw new Error(
          'Danh sách trả về chưa đúng định dạng. Vui lòng tải lại.',
        );
      if (!(query && searchKind === 'id') && page > 1 && !result.items.length) {
        setParams(
          (previous) => {
            const next = new URLSearchParams(previous);
            next.set(
              'page',
              String(
                Math.max(1, Math.min(page - 1, Math.ceil(result.total / 10))),
              ),
            );
            next.delete('chargeId');
            next.delete('refundId');
            return next;
          },
          { replace: true },
        );
        return;
      }
      setItems(result.items);
      setTotal(result.total);
      if (!result.items.length) setQueueOpen(true);
      if (result.items.length)
        setParams(
          (previous) => {
            const next = new URLSearchParams(previous);
            if (!next.get(refundTab ? 'refundId' : 'chargeId'))
              next.set(refundTab ? 'refundId' : 'chargeId', result.items[0].id);
            return next;
          },
          { replace: true },
        );
    }
    void load()
      .catch((caught) => {
        if (!controller.signal.aborted) {
          setError(caught);
          setQueueOpen(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [api, tab, filter, page, query, searchKind, revision]);

  return (
    <section
      className="page-content hqh-cashier"
      aria-labelledby="cashier-heading"
    >
      <header className="hc-heading">
        <span className="page-eyebrow">KHÔNG GIAN LÀM VIỆC</span>
        <h1 id="cashier-heading">Thu ngân &amp; viện phí</h1>
        <p>Theo dõi khoản thu, thu viện phí và hoàn phí.</p>
      </header>
      <div className="hc-toolbar">
        <div
          className="hc-tabs"
          role="tablist"
          aria-label="Nghiệp vụ thu ngân"
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key))
              return;
            event.preventDefault();
            const next =
              event.key === 'Home'
                ? 'charges'
                : event.key === 'End'
                  ? 'refunds'
                  : refundTab
                    ? 'charges'
                    : 'refunds';
            changeTab(next);
            event.currentTarget
              .querySelector<HTMLButtonElement>(
                next === 'charges' ? '#hc-charges-tab' : '#hc-refunds-tab',
              )
              ?.focus();
          }}
        >
          <button
            id="hc-charges-tab"
            role="tab"
            tabIndex={refundTab ? -1 : 0}
            aria-selected={!refundTab}
            aria-controls="hc-workspace"
            onClick={() => changeTab('charges')}
          >
            Thu viện phí
          </button>
          <button
            id="hc-refunds-tab"
            role="tab"
            tabIndex={refundTab ? 0 : -1}
            aria-selected={refundTab}
            aria-controls="hc-workspace"
            onClick={() => changeTab('refunds')}
          >
            Hoàn phí
          </button>
        </div>
        <form
          className="hc-search"
          onSubmit={(event) => {
            event.preventDefault();
            if (
              searchText.trim() === query &&
              kind === searchKind &&
              page === 1
            ) {
              refresh();
              return;
            }
            setParams((previous) => {
              const next = new URLSearchParams(previous);
              next.set('q', searchText.trim());
              next.set('kind', kind);
              next.set('page', '1');
              next.delete('chargeId');
              next.delete('refundId');
              return next;
            });
          }}
        >
          {!refundTab && (
            <select
              aria-label="Tìm theo"
              value={kind}
              onChange={(e) =>
                setKind(e.target.value === 'patient' ? 'patient' : 'id')
              }
            >
              <option value="id">Mã khoản thu</option>
              <option value="patient">Mã hồ sơ bệnh nhân</option>
            </select>
          )}
          <input
            aria-label={
              refundTab
                ? 'Mã yêu cầu hoàn tiền'
                : kind === 'patient'
                  ? 'Mã hồ sơ bệnh nhân'
                  : 'Mã khoản thu'
            }
            placeholder={
              refundTab
                ? 'Tìm mã yêu cầu hoàn tiền…'
                : kind === 'patient'
                  ? 'Tìm mã hồ sơ bệnh nhân…'
                  : 'Tìm mã khoản thu…'
            }
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
          />
          <button className="hc-button" type="submit">
            <Search size={15} aria-hidden="true" />
            Tìm kiếm
          </button>
        </form>
      </div>
      <div
        id="hc-workspace"
        role="tabpanel"
        aria-labelledby={refundTab ? 'hc-refunds-tab' : 'hc-charges-tab'}
      >
        <details
          className="hc-card hc-queue"
          open={queueOpen}
          onToggle={(event) => setQueueOpen(event.currentTarget.open)}
          aria-label={
            refundTab ? 'Danh sách yêu cầu hoàn tiền' : 'Danh sách khoản thu'
          }
        >
          <summary>
            {refundTab ? 'Danh sách yêu cầu hoàn tiền' : 'Danh sách khoản thu'}
            <span className="hc-queue-count">
              {loading
                ? 'Đang tải…'
                : `${total} ${refundTab ? 'yêu cầu' : 'khoản thu'}`}
            </span>
          </summary>
          <div className="hc-card-header">
            <h2>{refundTab ? 'Yêu cầu hoàn tiền' : 'Danh sách khoản thu'}</h2>
            <div className="hc-queue-tools">
              <label>
                Trạng thái{' '}
                <select
                  value={filter}
                  onChange={(e) => changeFilter(e.target.value)}
                  disabled={!!query && searchKind === 'id'}
                >
                  <option value="ALL">Tất cả</option>
                  {Object.entries(refundTab ? refundNames : chargeNames).map(
                    ([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ),
                  )}
                </select>
              </label>
              <button
                className="hc-icon-button"
                aria-label="Tải lại danh sách"
                disabled={loading}
                onClick={refresh}
              >
                <RefreshCw size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
          {loading ? (
            <p role="status">Đang tải danh sách…</p>
          ) : error ? (
            <CashierError error={error} onRetry={refresh} />
          ) : items.length === 0 ? (
            <p className="hc-empty">
              {query
                ? 'Không tìm thấy khoản phù hợp với mã đã nhập.'
                : refundTab
                  ? 'Chưa có yêu cầu hoàn tiền trong bộ lọc này.'
                  : 'Chưa có khoản thu trong bộ lọc này.'}
            </p>
          ) : (
            <>
              <div className="hc-table-scroll">
                <table className="hc-table">
                  <caption className="hc-sr-only">
                    {refundTab
                      ? 'Chọn yêu cầu hoàn tiền để xử lý'
                      : 'Chọn khoản thu để xử lý'}
                  </caption>
                  <thead>
                    <tr>
                      <th>{refundTab ? 'Mã yêu cầu hoàn' : 'Mã khoản thu'}</th>
                      <th>
                        {refundTab ? 'Mã khoản thu' : 'Hồ sơ / Loại khoản thu'}
                      </th>
                      <th>Số tiền</th>
                      <th>Trạng thái</th>
                      <th>
                        <span className="hc-sr-only">Thao tác</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr
                        key={item.id}
                        className={selectedId === item.id ? 'is-selected' : ''}
                      >
                        <td className="hc-id">{item.id}</td>
                        <td className="hc-id">
                          {'chargeId' in item ? (
                            item.chargeId
                          ) : (
                            <>
                              {item.patientId}
                              <small>{sourceNames[item.sourceType]}</small>
                            </>
                          )}
                        </td>
                        <td className="hc-numeric">
                          {moneyVnd(item.amountVnd)}
                        </td>
                        <td>
                          <span
                            className={`hc-badge ${item.state === 'PAID' || item.state === 'SUCCEEDED' ? 'is-success' : item.state === 'FAILED' || item.state === 'VOID' ? 'is-danger' : 'is-warning'}`}
                          >
                            {
                              (refundTab ? refundNames : chargeNames)[
                                item.state
                              ]
                            }
                          </span>
                        </td>
                        <td>
                          <button
                            className="hc-text-button"
                            aria-label={`Xem ${item.id}`}
                            aria-pressed={selectedId === item.id}
                            onClick={() => choose(item.id)}
                          >
                            Xem
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="hc-pagination">
                <span>
                  {total} {refundTab ? 'yêu cầu hoàn' : 'khoản thu'}
                  {query && searchKind === 'id' ? '' : ` · Trang ${page}`}
                </span>
                {!(query && searchKind === 'id') && (
                  <div>
                    <button
                      disabled={page <= 1}
                      onClick={() =>
                        setParams((p) => {
                          const n = new URLSearchParams(p);
                          n.set('page', String(page - 1));
                          return n;
                        })
                      }
                    >
                      Trang trước
                    </button>
                    <button
                      disabled={page * 10 >= total}
                      onClick={() =>
                        setParams((p) => {
                          const n = new URLSearchParams(p);
                          n.set('page', String(page + 1));
                          return n;
                        })
                      }
                    >
                      Trang sau
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </details>
        {selectedId ? (
          refundTab ? (
            <RefundPanel
              key={`refund:${selectedId}:${userId}`}
              api={api}
              id={selectedId}
              userId={userId}
              onUpdated={refresh}
            />
          ) : (
            <ChargePanel
              key={`charge:${selectedId}:${userId}`}
              api={api}
              appointmentApi={appointmentApi}
              id={selectedId}
              userId={userId}
              onUpdated={refresh}
            />
          )
        ) : (
          <div className="hc-card hc-empty">
            Chọn {refundTab ? 'yêu cầu hoàn tiền' : 'khoản thu'} trong danh sách
            để xem chi tiết và thực hiện thao tác.
          </div>
        )}
      </div>
    </section>
  );
}
