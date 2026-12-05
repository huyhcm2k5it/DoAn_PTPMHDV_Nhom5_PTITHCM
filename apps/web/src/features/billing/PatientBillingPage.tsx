import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  FlaskConical,
  Pill,
  Printer,
  ReceiptText,
  RefreshCw,
  Stethoscope,
  UserRound,
} from 'lucide-react';
import type { WebSession } from '../../app/runtime';
import type { PatientApi, PatientProfile } from '../patient/types';
import { chargeNames, moneyVnd, sourceNames, validMoney } from './cashierModel';
import type {
  BillingApi,
  Charge,
  ChargeDetail,
  ChargeSourceType,
  Receipt,
} from './types';
import './patient-billing.css';

const PAGE_LIMIT = 20;

const paymentNames: Record<string, string> = {
  PENDING: 'Đang xử lý',
  SUCCEEDED: 'Đã thu',
  FAILED: 'Thanh toán thất bại',
  IN_DOUBT: 'Đang đối soát (IN_DOUBT)',
};

const refundStateNames: Record<string, string> = {
  REQUESTED: 'Đang chờ hoàn tiền',
  SUCCEEDED: 'Đã hoàn tiền',
  FAILED: 'Hoàn tiền thất bại',
};

type FilterType = 'ALL' | ChargeSourceType;

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  const parsed = Date.parse(value);
  if (Number.isNaN(parsed)) return value;
  return new Date(parsed).toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function errorMessage(error: unknown, fallback: string) {
  return error instanceof Error && error.message ? error.message : fallback;
}

function shortId(id: string) {
  return id.length > 14 ? `#${id.slice(0, 8)}` : id;
}

function chargeBadgeClass(state: string) {
  if (state === 'PAID') return 'pb-badge is-paid';
  if (state === 'OPEN') return 'pb-badge is-open';
  return 'pb-badge is-void';
}

function paymentBadgeClass(state: string) {
  if (state === 'SUCCEEDED') return 'pb-badge is-paid';
  if (state === 'FAILED') return 'pb-badge is-danger';
  return 'pb-badge is-open';
}

function SourceIcon({ sourceType }: { sourceType: ChargeSourceType }) {
  if (sourceType === 'LAB_ORDER') {
    return (
      <span className="pb-icon-box is-lab" aria-hidden="true">
        <FlaskConical size={18} />
      </span>
    );
  }
  if (sourceType === 'MED_HOLD') {
    return (
      <span className="pb-icon-box is-med" aria-hidden="true">
        <Pill size={18} />
      </span>
    );
  }
  return (
    <span className="pb-icon-box" aria-hidden="true">
      <Stethoscope size={18} />
    </span>
  );
}

export function PatientBillingPage({
  billingApi,
  patientApi,
  session,
}: {
  billingApi: BillingApi;
  patientApi: PatientApi;
  session?: WebSession;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialPatientId = searchParams.get('patientId') ?? '';
  const initialChargeId = searchParams.get('chargeId') ?? '';

  const [profiles, setProfiles] = useState<PatientProfile[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profilesError, setProfilesError] = useState('');
  const [selectedPatientId, setSelectedPatientId] = useState(initialPatientId);

  const [sourceFilter, setSourceFilter] = useState<FilterType>('ALL');
  const [page, setPage] = useState(1);
  const [charges, setCharges] = useState<Charge[]>([]);
  const [total, setTotal] = useState(0);
  const [chargesLoading, setChargesLoading] = useState(false);
  const [chargesError, setChargesError] = useState('');
  const [reloadTick, setReloadTick] = useState(0);

  const [selectedChargeId, setSelectedChargeId] = useState(initialChargeId);
  const [detail, setDetail] = useState<ChargeDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [receiptError, setReceiptError] = useState('');

  const isPatient = session?.actorType === 'PATIENT';

  useEffect(() => {
    if (!isPatient) return;
    const controller = new AbortController();
    setProfilesLoading(true);
    setProfilesError('');
    patientApi
      .list(1, 50, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setProfiles(res.items);
        setSelectedPatientId((prev) => {
          if (prev && res.items.some((p) => p.id === prev)) return prev;
          const selfProfile = res.items.find((p) => p.relation === 'SELF');
          return selfProfile?.id ?? res.items[0]?.id ?? '';
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setProfilesError(errorMessage(err, 'Không tải được danh sách hồ sơ.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setProfilesLoading(false);
      });
    return () => controller.abort();
  }, [isPatient, patientApi]);

  useEffect(() => {
    if (!isPatient || !selectedPatientId) {
      setCharges([]);
      setTotal(0);
      return;
    }
    const controller = new AbortController();
    setChargesLoading(true);
    setChargesError('');
    billingApi
      .getPatientCharges(
        selectedPatientId,
        { page, limit: PAGE_LIMIT },
        controller.signal,
      )
      .then((res) => {
        if (controller.signal.aborted) return;
        setCharges(res.items);
        setTotal(res.total);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setChargesError(
          errorMessage(err, 'Không tải được danh sách khoản viện phí.'),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setChargesLoading(false);
      });
    return () => controller.abort();
  }, [billingApi, isPatient, page, reloadTick, selectedPatientId]);

  useEffect(() => {
    if (!isPatient || !selectedChargeId) {
      setDetail(null);
      setDetailError('');
      setReceipt(null);
      setReceiptError('');
      return;
    }
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError('');
    setReceipt(null);
    setReceiptError('');
    billingApi
      .getCharge(selectedChargeId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        setDetail(res);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setDetailError(errorMessage(err, 'Không tải được chi tiết khoản thu.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [billingApi, isPatient, selectedChargeId]);

  const handleLoadReceipt = useCallback(async () => {
    const payment = detail?.latestPayment;
    const receiptId = payment?.receiptId || detail?.receiptId;
    if (!detail || !receiptId || payment?.state !== 'SUCCEEDED') return;
    const controller = new AbortController();
    setReceiptLoading(true);
    setReceiptError('');
    try {
      const loaded = await billingApi.getReceipt(receiptId, controller.signal);
      if (
        loaded.id !== receiptId ||
        loaded.chargeId !== detail.charge.id ||
        loaded.paymentId !== payment.id ||
        loaded.amountVnd !== detail.charge.amountVnd ||
        !loaded.receiptNo
      ) {
        setReceipt(null);
        setReceiptError(
          'Biên nhận từ máy chủ không khớp khoản thu hoặc giao dịch đã thanh toán.',
        );
        return;
      }
      setReceipt(loaded);
    } catch (err) {
      setReceipt(null);
      setReceiptError(errorMessage(err, 'Không tải được biên nhận viện phí.'));
    } finally {
      setReceiptLoading(false);
    }
  }, [billingApi, detail]);

  const filteredCharges = useMemo(() => {
    if (sourceFilter === 'ALL') return charges;
    return charges.filter((c) => c.sourceType === sourceFilter);
  }, [charges, sourceFilter]);

  const summary = useMemo(() => {
    let paidVnd = 0;
    let openVnd = 0;
    for (const item of charges) {
      if (item.state === 'PAID') paidVnd += item.amountVnd;
      else if (item.state === 'OPEN') openVnd += item.amountVnd;
    }
    return { paidVnd, openVnd };
  }, [charges]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  if (!session) {
    return (
      <section className="page-content hqh-patient-billing">
        <div className="pb-gate-card">
          <p className="pb-eyebrow">HỒ SƠ SỨC KHỎE</p>
          <h1>Viện phí &amp; biên nhận</h1>
          <p className="pb-subtitle">
            Đăng nhập bằng tài khoản bệnh nhân để xem các khoản phí và biên
            nhận.
          </p>
          <Link className="pb-btn-primary" to="/login">
            Đăng nhập
          </Link>
        </div>
      </section>
    );
  }

  if (!isPatient) {
    return (
      <section className="page-content hqh-patient-billing" role="alert">
        <div className="pb-gate-card">
          <p className="pb-eyebrow">QUYỀN TRUY CẬP</p>
          <h1>Không đúng vai trò</h1>
          <p className="pb-subtitle">
            Trang viện phí bệnh nhân chỉ dành cho tài khoản bệnh nhân.
          </p>
        </div>
      </section>
    );
  }

  const canViewReceipt =
    detail?.charge.state === 'PAID' &&
    detail.latestPayment?.state === 'SUCCEEDED' &&
    Boolean(detail.latestPayment.receiptId || detail.receiptId);

  return (
    <section className="page-content hqh-patient-billing">
      <header className="pb-header">
        <p className="pb-eyebrow">HỒ SƠ SỨC KHỎE</p>
        <h1>Viện phí &amp; biên nhận</h1>
        <p className="pb-subtitle">
          Theo dõi phí khám, xét nghiệm, thuốc, trạng thái hoàn tiền và biên
          nhận của từng hồ sơ.
        </p>
      </header>

      <div className="pb-toolbar">
        <label className="pb-profile-field">
          <span className="pb-profile-label">
            <UserRound size={16} aria-hidden="true" />
            <span>Hồ sơ người khám</span>
          </span>
          <select
            className="pb-select"
            aria-label="Hồ sơ người khám"
            value={selectedPatientId}
            disabled={profilesLoading || profiles.length === 0}
            onChange={(event) => {
              const nextId = event.target.value;
              setSelectedPatientId(nextId);
              setSelectedChargeId('');
              setDetail(null);
              setReceipt(null);
              setPage(1);
              setSearchParams(nextId ? { patientId: nextId } : {});
            }}
          >
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.fullName} (
                {p.relation === 'SELF' ? 'Bản thân' : 'Người thân'})
              </option>
            ))}
          </select>
        </label>

        <div className="pb-tabs" role="tablist" aria-label="Lọc loại viện phí">
          {(
            [
              ['ALL', 'Tất cả'],
              ['APPOINTMENT', 'Phí khám'],
              ['LAB_ORDER', 'Xét nghiệm'],
              ['MED_HOLD', 'Thuốc'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={sourceFilter === key}
              className={`pb-tab ${sourceFilter === key ? 'is-active' : ''}`}
              onClick={() => setSourceFilter(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {!chargesLoading && charges.length > 0 && (
        <div className="pb-summary" aria-label="Tổng quan viện phí">
          <div className="pb-stat">
            <span className="pb-stat-label">Tổng số khoản thu</span>
            <span className="pb-stat-value">
              {total || charges.length} khoản
            </span>
          </div>
          <div className="pb-stat">
            <span className="pb-stat-label">Đã thanh toán</span>
            <span className="pb-stat-value is-paid">
              {moneyVnd(summary.paidVnd)}
            </span>
          </div>
          <div className="pb-stat">
            <span className="pb-stat-label">Chưa thanh toán</span>
            <span className="pb-stat-value is-open">
              {moneyVnd(summary.openVnd)}
            </span>
          </div>
        </div>
      )}

      {profilesError && (
        <div className="pb-alert" role="alert">
          <div className="pb-alert-content">
            <AlertCircle size={18} aria-hidden="true" />
            <p>{profilesError}</p>
          </div>
        </div>
      )}

      {chargesError && (
        <div className="pb-alert" role="alert">
          <div className="pb-alert-content">
            <AlertCircle size={18} aria-hidden="true" />
            <p>{chargesError}</p>
          </div>
          <button
            type="button"
            className="pb-btn-secondary"
            onClick={() => setReloadTick((t) => t + 1)}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Thử lại</span>
          </button>
        </div>
      )}

      <div className="pb-grid">
        <div className="pb-card">
          <div className="pb-card-head">
            <h2>Danh sách khoản viện phí</h2>
            <span className="pb-count-pill">{filteredCharges.length} mục</span>
          </div>

          {chargesLoading ? (
            <div className="pb-empty">
              <p>Đang tải danh sách viện phí...</p>
            </div>
          ) : filteredCharges.length === 0 ? (
            <div className="pb-empty">
              <span className="pb-empty-icon" aria-hidden="true">
                <ReceiptText size={22} />
              </span>
              <p>Chưa có khoản viện phí nào cho hồ sơ này.</p>
            </div>
          ) : (
            <ul className="pb-list">
              {filteredCharges.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-label={`${sourceNames[item.sourceType] ?? item.sourceType} ${item.id}`}
                    title={item.id}
                    className={`pb-list-item ${selectedChargeId === item.id ? 'is-selected' : ''}`}
                    onClick={() => {
                      setSelectedChargeId(item.id);
                      setSearchParams({
                        patientId: selectedPatientId,
                        chargeId: item.id,
                      });
                    }}
                  >
                    <div className="pb-item-left">
                      <SourceIcon sourceType={item.sourceType} />
                      <div className="pb-item-info">
                        <div className="pb-item-title">
                          <strong>
                            {sourceNames[item.sourceType] ?? item.sourceType}
                          </strong>
                          <span className="pb-item-code">
                            {shortId(item.id)}
                          </span>
                        </div>
                        <div className="pb-item-time">
                          {formatDateTime(item.createdAt)}
                        </div>
                      </div>
                    </div>

                    <div className="pb-item-right">
                      <span className="pb-amount">
                        {moneyVnd(item.amountVnd)}
                      </span>
                      <span className={chargeBadgeClass(item.state)}>
                        {chargeNames[item.state] ?? item.state}
                      </span>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {totalPages > 1 && (
            <div className="pb-pagination">
              <span>
                Trang {page} / {totalPages}
              </span>
              <div className="pb-pagination-actions">
                <button
                  type="button"
                  className="pb-btn-secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  className="pb-btn-secondary"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Trang sau
                </button>
              </div>
            </div>
          )}
        </div>

        <aside className="pb-card" aria-label="Chi tiết khoản thu">
          <div className="pb-card-head">
            <h2>Chi tiết khoản thu</h2>
            {detail && (
              <span className={chargeBadgeClass(detail.charge.state)}>
                {chargeNames[detail.charge.state] ?? detail.charge.state}
              </span>
            )}
          </div>

          <div className="pb-detail-body">
            {!selectedChargeId ? (
              <div className="pb-empty">
                <span className="pb-empty-icon" aria-hidden="true">
                  <ReceiptText size={22} />
                </span>
                <p>
                  Chọn một khoản viện phí bên trái để xem chi tiết dịch vụ, biên
                  nhận hoặc trạng thái hoàn tiền.
                </p>
              </div>
            ) : detailLoading ? (
              <div className="pb-empty">
                <p>Đang tải chi tiết khoản thu...</p>
              </div>
            ) : detailError ? (
              <div className="pb-alert" role="alert">
                <div className="pb-alert-content">
                  <AlertCircle size={18} aria-hidden="true" />
                  <p>{detailError}</p>
                </div>
              </div>
            ) : detail ? (
              <>
                <dl className="pb-meta">
                  <div>
                    <dt>Mã khoản thu</dt>
                    <dd className="pb-item-code">{detail.charge.id}</dd>
                  </div>
                  <div>
                    <dt>Loại khoản thu</dt>
                    <dd>
                      {sourceNames[detail.charge.sourceType] ??
                        detail.charge.sourceType}
                    </dd>
                  </div>
                  <div>
                    <dt>Ngày tạo</dt>
                    <dd>{formatDateTime(detail.charge.createdAt)}</dd>
                  </div>
                  {detail.latestPayment && (
                    <div>
                      <dt>Thanh toán gần nhất</dt>
                      <dd>
                        <span
                          className={paymentBadgeClass(
                            detail.latestPayment.state,
                          )}
                        >
                          {paymentNames[detail.latestPayment.state] ??
                            detail.latestPayment.state}
                        </span>
                      </dd>
                    </div>
                  )}
                  {detail.refundState && (
                    <div>
                      <dt>Trạng thái hoàn tiền</dt>
                      <dd>
                        <span
                          className={
                            detail.refundState === 'SUCCEEDED'
                              ? 'pb-badge is-paid'
                              : detail.refundState === 'FAILED'
                                ? 'pb-badge is-danger'
                                : 'pb-badge is-open'
                          }
                        >
                          {refundStateNames[detail.refundState] ??
                            detail.refundState}
                        </span>
                      </dd>
                    </div>
                  )}
                </dl>

                {detail.charge.priceSnapshot &&
                  detail.charge.priceSnapshot.length > 0 && (
                    <div className="pb-table-scroll">
                      <table className="pb-table">
                        <thead>
                          <tr>
                            <th>Dịch vụ / Thuốc</th>
                            <th className="pb-numeric">SL</th>
                            <th className="pb-numeric">Đơn giá</th>
                            <th className="pb-numeric">Thành tiền</th>
                          </tr>
                        </thead>
                        <tbody>
                          {detail.charge.priceSnapshot.map((line, index) => {
                            const unit =
                              line.unitAmountVnd ?? line.unitPriceVnd;
                            const qty = line.quantity;
                            const lineTotal =
                              line.amountVnd ??
                              (validMoney(unit) &&
                              Number.isSafeInteger(qty) &&
                              qty! > 0
                                ? unit * qty!
                                : undefined);
                            return (
                              <tr
                                key={`${line.itemId || line.medicineId || index}`}
                              >
                                <td>
                                  {line.nameSnapshot ||
                                    line.name ||
                                    line.itemName ||
                                    line.medicineCode ||
                                    line.code ||
                                    `${sourceNames[detail.charge.sourceType]} · Mục ${index + 1}`}
                                </td>
                                <td className="pb-numeric">{qty ?? '—'}</td>
                                <td className="pb-numeric">
                                  {validMoney(unit) ? moneyVnd(unit) : '—'}
                                </td>
                                <td className="pb-numeric">
                                  {validMoney(lineTotal)
                                    ? moneyVnd(lineTotal)
                                    : '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                <div className="pb-total">
                  <span>Tổng khoản thu</span>
                  <strong>{moneyVnd(detail.charge.amountVnd)}</strong>
                </div>

                {canViewReceipt && (
                  <button
                    type="button"
                    className="pb-btn-primary"
                    disabled={receiptLoading}
                    onClick={() => void handleLoadReceipt()}
                  >
                    <ReceiptText size={16} aria-hidden="true" />
                    <span>
                      {receiptLoading
                        ? 'Đang tải biên nhận...'
                        : 'Xem biên nhận'}
                    </span>
                  </button>
                )}

                {receiptError && (
                  <div
                    className="pb-alert"
                    role="alert"
                    style={{ marginTop: 14 }}
                  >
                    <div className="pb-alert-content">
                      <AlertCircle size={18} aria-hidden="true" />
                      <p>{receiptError}</p>
                    </div>
                  </div>
                )}

                {receipt && (
                  <div className="pb-receipt">
                    <div className="pb-receipt-head">
                      <h3>
                        <CheckCircle2
                          size={16}
                          color="#087f73"
                          aria-hidden="true"
                        />
                        <span>Biên nhận viện phí</span>
                      </h3>
                      <button
                        type="button"
                        className="pb-btn-secondary"
                        onClick={() => window.print()}
                      >
                        <Printer size={14} aria-hidden="true" />
                        <span>In biên nhận</span>
                      </button>
                    </div>
                    <dl className="pb-meta" style={{ marginBottom: 0 }}>
                      <div>
                        <dt>Số biên nhận</dt>
                        <dd>{receipt.receiptNo}</dd>
                      </div>
                      <div>
                        <dt>Số tiền đã thu</dt>
                        <dd>{moneyVnd(receipt.amountVnd)}</dd>
                      </div>
                      <div>
                        <dt>Thời gian cấp</dt>
                        <dd>{formatDateTime(receipt.issuedAt)}</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </>
            ) : null}
          </div>
        </aside>
      </div>
    </section>
  );
}
