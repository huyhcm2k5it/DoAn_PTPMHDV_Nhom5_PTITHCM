import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  Clock3,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';
import type { AppointmentApi } from '../appointment/types';
import type {
  BillingApi,
  Charge,
  ChargeDetail,
  Receipt,
  Refund,
} from './types';
import {
  chargeOperation,
  refundOperation,
  chargeNames,
  refundNames,
  sourceNames,
  sourceTitle,
  moneyVnd,
  validMoney,
  formatBillingDate,
} from './cashierModel';
import { useCashierOperation, type CashierPhase } from './useCashierOperation';
import { CashierError } from './CashierUI';

type PanelProps = {
  api: BillingApi;
  id: string;
  userId: string;
  onUpdated: () => void;
};

export function ChargePanel({
  api,
  appointmentApi,
  id,
  userId,
  onUpdated,
}: PanelProps & { appointmentApi?: AppointmentApi }) {
  const options = useMemo(
    () => chargeOperation(api, id, userId),
    [api, id, userId],
  );
  const operation = useCashierOperation(options);
  const [cash, setCash] = useState('');
  const [reference, setReference] = useState('');
  const [validation, setValidation] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);
  const detail = operation.data;
  const charge = detail?.charge;
  const editable =
    !operation.working && ['ready', 'failed'].includes(operation.phase);
  const lockedInput = !editable || !!operation.pendingInput;
  const cashValue = /^\d+$/.test(cash.trim()) ? Number(cash) : NaN;
  const receiptId = detail?.receiptId || detail?.latestPayment?.receiptId;
  useEffect(() => {
    if (operation.phase === 'succeeded') onUpdated();
  }, [operation.phase, onUpdated]);
  useEffect(() => {
    if (operation.pendingInput)
      setReference(operation.pendingInput.counterReference);
  }, [operation.pendingInput]);

  if (!charge)
    return (
      <div className="hc-card">
        {operation.error ? (
          <CashierError
            error={operation.error}
            onRetry={() => void operation.check()}
          />
        ) : (
          <p role="status">Đang tải chi tiết khoản thu…</p>
        )}
      </div>
    );

  if (showReceipt && receiptId)
    return (
      <ReceiptPanel
        key={receiptId}
        api={api}
        id={receiptId}
        charge={charge}
        payment={detail?.latestPayment}
        onBack={() => setShowReceipt(false)}
      />
    );
  const paid = operation.phase === 'succeeded';
  const stateLabel = paid
    ? charge.sourceType === 'APPOINTMENT'
      ? 'Phí khám đã thu'
      : 'Đã thu viện phí'
    : operation.phase === 'failed'
      ? 'Thu tại quầy thất bại'
      : operation.phase === 'polling' || operation.phase === 'submitting'
        ? 'Đang xử lý thu tại quầy'
        : operation.phase === 'reconciling'
          ? 'Đang đối soát khoản thu'
          : chargeNames[charge.state];

  return (
    <div className="hc-detail-layout">
      <article className="hc-card" aria-labelledby="hc-charge-heading">
        <div className="hc-card-header">
          <div>
            <h2 id="hc-charge-heading">{sourceNames[charge.sourceType]}</h2>
            <p className="hc-muted hc-id">Mã hồ sơ: {charge.patientId}</p>
          </div>
          <span
            className={`hc-badge ${paid ? 'is-success' : operation.phase === 'failed' ? 'is-danger' : 'is-warning'}`}
          >
            {stateLabel}
          </span>
        </div>
        <dl className="hc-resource">
          <div>
            <dt>Mã khoản thu</dt>
            <dd>{charge.id}</dd>
          </div>
          <div>
            <dt>
              {charge.sourceType === 'APPOINTMENT'
                ? 'Mã lịch khám'
                : charge.sourceType === 'LAB_ORDER'
                  ? 'Mã chỉ định'
                  : 'Mã giữ thuốc'}
            </dt>
            <dd>{charge.sourceId}</dd>
          </div>
        </dl>
        <ChargeLines charge={charge} />
        <div className="hc-total">
          <span>{paid ? 'Số tiền đã thu' : 'Tổng cần thanh toán'}</span>
          <strong>{moneyVnd(charge.amountVnd)}</strong>
        </div>
        {charge.sourceType === 'APPOINTMENT' && paid && appointmentApi && (
          <AppointmentConfirmation api={appointmentApi} id={charge.sourceId} />
        )}
        {charge.sourceType === 'APPOINTMENT' && (
          <Link
            className="hc-text-button"
            to={`/patient/appointments/${encodeURIComponent(charge.sourceId)}`}
          >
            Xem lịch khám →
          </Link>
        )}
      </article>
      <aside className="hc-card" aria-label="Thanh toán tại quầy">
        <h2>Thanh toán tại quầy</h2>
        <p className="hc-method-note">Tiền mặt · Thanh toán tại quầy</p>
        <form
          className="hc-form"
          onSubmit={(event) => {
            event.preventDefault();
            setValidation('');
            if (!editable) return;
            if (
              !operation.pendingInput &&
              (!validMoney(cashValue) || cashValue < charge.amountVnd)
            ) {
              setValidation(
                'Tiền khách đưa phải là số nguyên VND và đủ thanh toán khoản thu.',
              );
              return;
            }
            if (!reference.trim() || reference.trim().length > 100) {
              setValidation('Nhập nội dung thu từ 1 đến 100 ký tự.');
              return;
            }
            void operation.submit((fresh) => {
              if (
                !operation.pendingInput &&
                (!validMoney(cashValue) || cashValue < fresh.charge.amountVnd)
              )
                throw new Error('Tiền khách đưa chưa đủ cho số tiền mới nhất.');
              return {
                chargeId: id,
                transactionId: crypto.randomUUID(),
                counterReference: reference.trim(),
              };
            });
          }}
        >
          <label>
            Tiền khách đưa{' '}
            <input
              aria-describedby="hc-cash-hint"
              inputMode="numeric"
              autoComplete="off"
              placeholder="Nhập số tiền VND"
              value={cash}
              readOnly={lockedInput}
              onChange={(e) => setCash(e.target.value)}
            />
          </label>
          <small id="hc-cash-hint" className="hc-muted">
            Nhập số nguyên, không có dấu phân cách.
          </small>
          <label>
            Tiền thừa trả lại{' '}
            <output>
              {validMoney(cashValue) && cashValue >= charge.amountVnd
                ? moneyVnd(cashValue - charge.amountVnd)
                : '—'}
            </output>
          </label>
          <label>
            Nội dung thu{' '}
            <input
              maxLength={100}
              value={reference}
              placeholder="Mã phiếu / nội dung thu"
              readOnly={lockedInput}
              onChange={(e) => setReference(e.target.value)}
            />
          </label>
          {validation && (
            <p className="hc-field-error" role="alert">
              {validation}
            </p>
          )}
          {!paid && operation.phase !== 'blocked' && (
            <button className="hc-button" type="submit" disabled={!editable}>
              {operation.working ? (
                <>
                  <LoaderCircle
                    size={16}
                    className="hc-spinner"
                    aria-hidden="true"
                  />
                  Đang thu · Không thử lại
                </>
              ) : operation.pendingInput ? (
                'Gửi lại cùng yêu cầu thu'
              ) : operation.phase === 'failed' ? (
                'Thử lại thu tại quầy'
              ) : (
                'Xác nhận thu tại quầy'
              )}
            </button>
          )}
        </form>
        <OperationNotice phase={operation.phase} noun="thu tiền" />
        {operation.error != null && <CashierError error={operation.error} />}
        <button
          className="hc-text-button"
          disabled={operation.working}
          onClick={() => void operation.check()}
        >
          Kiểm tra trạng thái khoản thu
        </button>
        {paid &&
          (receiptId ? (
            <button className="hc-button" onClick={() => setShowReceipt(true)}>
              Xem biên nhận viện phí
            </button>
          ) : (
            <p className="hc-muted">
              Biên nhận đang đồng bộ. Kiểm tra lại trạng thái để tải biên nhận.
            </p>
          ))}
        {!paid && (
          <p className="hc-footnote">
            Biên nhận chỉ có sau khi hệ thống xác nhận thu.
          </p>
        )}
      </aside>
    </div>
  );
}

function ChargeLines({ charge }: { charge: Charge }) {
  const lines = Array.isArray(charge.priceSnapshot) ? charge.priceSnapshot : [];
  return (
    <div className="hc-table-scroll">
      <table className="hc-table hc-lines">
        <caption className="hc-sr-only">Chi tiết dịch vụ của khoản thu</caption>
        <thead>
          <tr>
            <th>Dịch vụ</th>
            <th>SL</th>
            <th>Đơn giá</th>
            <th>Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          {lines.length ? (
            lines.map((line, index) => {
              const unit = line.unitAmountVnd ?? line.unitPriceVnd;
              const quantity = line.quantity;
              const total =
                line.amountVnd ??
                (validMoney(unit) &&
                Number.isSafeInteger(quantity) &&
                quantity! > 0
                  ? unit * quantity!
                  : undefined);
              return (
                <tr
                  key={`${line.itemId || line.medicineId || line.code || line.medicineCode || 'line'}:${index}`}
                >
                  <td>
                    {line.nameSnapshot ||
                      line.name ||
                      line.itemName ||
                      line.medicineCode ||
                      line.code ||
                      line.medicineId ||
                      line.itemId ||
                      `${sourceNames[charge.sourceType]} · Mục ${index + 1}`}
                  </td>
                  <td className="hc-numeric">
                    {Number.isSafeInteger(quantity) && quantity! > 0
                      ? quantity
                      : '—'}
                  </td>
                  <td className="hc-numeric">
                    {validMoney(unit) ? moneyVnd(unit) : '—'}
                  </td>
                  <td className="hc-numeric">
                    {validMoney(total) ? moneyVnd(total) : '—'}
                  </td>
                </tr>
              );
            })
          ) : (
            <tr>
              <td>{sourceNames[charge.sourceType]}</td>
              <td>—</td>
              <td>—</td>
              <td className="hc-numeric">{moneyVnd(charge.amountVnd)}</td>
            </tr>
          )}
        </tbody>
      </table>
      {!lines.length && (
        <p className="hc-footnote">
          Hệ thống chưa trả chi tiết từng dịch vụ. Tổng tiền lấy từ khoản thu.
        </p>
      )}
    </div>
  );
}

function ReceiptPanel({
  api,
  id,
  charge,
  payment,
  onBack,
}: {
  api: BillingApi;
  id: string;
  charge: Charge;
  payment?: ChargeDetail['latestPayment'];
  onBack: () => void;
}) {
  const [receipt, setReceipt] = useState<Receipt>();
  const [error, setError] = useState<unknown>();
  const [revision, setRevision] = useState(0);
  const paymentId = payment?.id;
  useEffect(() => {
    const controller = new AbortController();
    setReceipt(undefined);
    setError(undefined);
    void api
      .getReceipt(id, controller.signal)
      .then((result) => {
        if (
          result.id !== id ||
          result.chargeId !== charge.id ||
          typeof result.receiptNo !== 'string' ||
          !result.receiptNo.trim() ||
          (paymentId != null && result.paymentId !== paymentId) ||
          !validMoney(result.amountVnd) ||
          result.amountVnd !== charge.amountVnd
        )
          throw new Error('Biên nhận không khớp khoản thu đã chọn.');
        if (!controller.signal.aborted) setReceipt(result);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setError(caught);
      });
    return () => controller.abort();
  }, [api, id, charge.id, charge.amountVnd, paymentId, revision]);
  const canPrint =
    !!receipt &&
    !error &&
    !!paymentId &&
    payment?.state === 'SUCCEEDED' &&
    payment.amountVnd === receipt.amountVnd;
  return (
    <div
      className={`hc-detail-layout${canPrint ? ' hc-receipt-printable' : ''}`}
    >
      <article className="hc-card" aria-labelledby="hc-receipt-heading">
        <div className="hc-card-header">
          <h2 id="hc-receipt-heading">
            Biên nhận viện phí{receipt ? ` · ${receipt.receiptNo}` : ''}
          </h2>
          <span className="hc-badge is-success">Khoản thu đã thanh toán</span>
        </div>
        <p className="hc-muted hc-id">Mã hồ sơ: {charge.patientId}</p>
        <ChargeLines charge={charge} />
        <div className="hc-total">
          <span>Số tiền đã thu</span>
          <strong>{receipt ? moneyVnd(receipt.amountVnd) : 'Đang tải'}</strong>
        </div>
      </article>
      <aside className="hc-card" aria-label="Biên nhận viện phí">
        <h2>Biên nhận viện phí</h2>
        <p className="hc-method-note">Biên nhận do hệ thống phát hành</p>
        {error ? (
          <CashierError
            error={error}
            onRetry={() => setRevision((v) => v + 1)}
          />
        ) : !receipt ? (
          <p role="status">Đang tải biên nhận…</p>
        ) : (
          <dl className="hc-receipt-fields">
            <div>
              <dt>Số biên nhận</dt>
              <dd>{receipt.receiptNo}</dd>
            </div>
            <div>
              <dt>Thời điểm phát hành</dt>
              <dd>{formatBillingDate(receipt.issuedAt)}</dd>
            </div>
            <div>
              <dt>Mã thanh toán</dt>
              <dd>{receipt.paymentId}</dd>
            </div>
            <div>
              <dt>Mã khoản thu</dt>
              <dd>{receipt.chargeId}</dd>
            </div>
          </dl>
        )}
        <button className="hc-button" onClick={onBack}>
          Quay lại khoản thu
        </button>
        {receipt && !canPrint && (
          <p role="status">Chưa đủ thông tin giao dịch để in biên nhận.</p>
        )}
        <button
          className="hc-button is-primary"
          type="button"
          disabled={!canPrint}
          onClick={() => {
            if (canPrint) window.print();
          }}
        >
          In biên nhận
        </button>
      </aside>
    </div>
  );
}

export function RefundPanel({ api, id, userId, onUpdated }: PanelProps) {
  const options = useMemo(
    () => refundOperation(api, id, userId),
    [api, id, userId],
  );
  const operation = useCashierOperation(options);
  const refund = operation.data;
  const [charge, setCharge] = useState<Charge>();
  const [chargeError, setChargeError] = useState<unknown>();
  const [chargeRevision, setChargeRevision] = useState(0);
  const [agreed, setAgreed] = useState(false);
  useEffect(() => {
    if (operation.phase === 'succeeded' || operation.phase === 'failed')
      onUpdated();
  }, [operation.phase, onUpdated]);
  useEffect(() => {
    if (!refund?.chargeId) return;
    const controller = new AbortController();
    setCharge(undefined);
    setChargeError(undefined);
    void api
      .getCharge(refund.chargeId, controller.signal)
      .then((detail) => {
        if (
          detail.charge.id !== refund.chargeId ||
          !validMoney(detail.charge.amountVnd) ||
          !Object.hasOwn(sourceNames, detail.charge.sourceType)
        )
          throw new Error('Không xác minh được khoản thu gốc.');
        if (!controller.signal.aborted) setCharge(detail.charge);
      })
      .catch((caught) => {
        if (!controller.signal.aborted) setChargeError(caught);
      });
    return () => controller.abort();
  }, [api, refund?.chargeId, chargeRevision]);
  if (!refund)
    return (
      <div className="hc-card">
        {operation.error ? (
          <CashierError
            error={operation.error}
            onRetry={() => void operation.check()}
          />
        ) : (
          <p role="status">Đang tải yêu cầu hoàn tiền…</p>
        )}
      </div>
    );
  const succeeded = operation.phase === 'succeeded';
  const canExecute =
    !operation.working &&
    ['ready', 'failed'].includes(operation.phase) &&
    charge?.state === 'PAID' &&
    refund.amountVnd <= charge.amountVnd;
  const label =
    operation.phase === 'submitting' || operation.phase === 'polling'
      ? 'Đang xử lý hoàn tiền'
      : operation.phase === 'reconciling'
        ? 'Đang đối soát khoản hoàn'
        : refundNames[refund.state];
  return (
    <div className="hc-detail-layout">
      <article className="hc-card" aria-labelledby="hc-refund-heading">
        <div className="hc-card-header">
          <div>
            <h2 id="hc-refund-heading">
              Hoàn{' '}
              {charge
                ? sourceNames[charge.sourceType].toLowerCase()
                : 'viện phí'}
            </h2>
            <p className="hc-muted hc-id">
              {charge
                ? `Mã hồ sơ: ${charge.patientId}`
                : 'Đang xác minh khoản thu gốc'}
            </p>
          </div>
          <span
            className={`hc-badge ${succeeded ? 'is-success' : refund.state === 'FAILED' ? 'is-danger' : 'is-warning'}`}
          >
            {label}
          </span>
        </div>
        {chargeError != null && (
          <CashierError
            error={chargeError}
            onRetry={() => setChargeRevision((v) => v + 1)}
          />
        )}
        <dl className="hc-resource">
          <div>
            <dt>Mã yêu cầu hoàn</dt>
            <dd>{refund.id}</dd>
          </div>
          <div>
            <dt>Mã khoản thu</dt>
            <dd>{refund.chargeId}</dd>
          </div>
          {charge && (
            <>
              <div>
                <dt>Nguồn khoản thu</dt>
                <dd>{sourceTitle(charge)}</dd>
              </div>
              <div>
                <dt>Đã thu</dt>
                <dd>{moneyVnd(charge.amountVnd)}</dd>
              </div>
            </>
          )}
          {refund.cancellationId && (
            <div>
              <dt>Mã yêu cầu hủy</dt>
              <dd>{refund.cancellationId}</dd>
            </div>
          )}
          <div>
            <dt>Lý do hoàn</dt>
            <dd>{reasonName(refund.reasonCode)}</dd>
          </div>
        </dl>
        <p className="hc-footnote">
          Khoản hoàn chỉ áp dụng cho khoản thu gốc này. Không gộp phí khám, xét
          nghiệm và thuốc.
        </p>
        <div className="hc-total">
          <span>{succeeded ? 'Số tiền đã hoàn' : 'Số tiền hoàn'}</span>
          <strong>{moneyVnd(refund.amountVnd)}</strong>
        </div>
        {!!refund.attempts?.length && (
          <div className="hc-refund-history">
            <h3>Lịch sử xử lý</h3>
            <ul>
              {refund.attempts.map((attempt, index) => (
                <li key={`${attempt.transactionId}:${index}`}>
                  <strong>
                    {refundNames[attempt.result] || attempt.result}
                  </strong>
                  <span>{formatBillingDate(attempt.executedAt)}</span>
                  <small className="hc-id">{attempt.transactionId}</small>
                </li>
              ))}
            </ul>
          </div>
        )}
      </article>
      <aside className="hc-card" aria-label="Xử lý hoàn tiền">
        <h2>Hoàn tiền</h2>
        <p className="hc-method-note">Thực hiện hoàn tiền mô phỏng</p>
        <dl className="hc-receipt-fields">
          <div>
            <dt>Trạng thái khoản hoàn</dt>
            <dd>{label}</dd>
          </div>
          <div>
            <dt>Cập nhật lần cuối</dt>
            <dd>{formatBillingDate(refund.updatedAt)}</dd>
          </div>
        </dl>
        <OperationNotice phase={operation.phase} noun="hoàn tiền" />
        {operation.error != null && <CashierError error={operation.error} />}
        {!succeeded && (
          <form
            className="hc-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!canExecute || !agreed) return;
              void operation.submit((fresh) => {
                if (!Number.isSafeInteger(fresh.version) || fresh.version! < 1)
                  throw new Error(
                    'Thiếu phiên bản khoản hoàn. Vui lòng tải lại.',
                  );
                return {
                  transactionId: crypto.randomUUID(),
                  scenario: 'SUCCESS',
                  expectedVersion: fresh.version!,
                };
              });
            }}
          >
            <label className="hc-confirm">
              <input
                type="checkbox"
                checked={agreed}
                disabled={!canExecute}
                onChange={(e) => setAgreed(e.target.checked)}
              />
              <span>
                Tôi đã kiểm tra khoản thu gốc và xác nhận hoàn{' '}
                {moneyVnd(refund.amountVnd)} cho yêu cầu này.
              </span>
            </label>
            <button
              className="hc-button"
              type="submit"
              disabled={!canExecute || !agreed}
            >
              {operation.working ? (
                <>
                  <LoaderCircle
                    className="hc-spinner"
                    size={16}
                    aria-hidden="true"
                  />
                  Đang hoàn · Không thử lại
                </>
              ) : operation.pendingInput ? (
                'Gửi lại cùng yêu cầu hoàn'
              ) : refund.state === 'FAILED' ? (
                'Thử lại hoàn tiền'
              ) : (
                'Xác nhận hoàn tiền'
              )}
            </button>
          </form>
        )}
        <button
          className="hc-text-button"
          disabled={operation.working}
          onClick={() => void operation.check()}
        >
          Kiểm tra trạng thái khoản hoàn
        </button>
        <p className="hc-footnote">
          {succeeded
            ? 'Hệ thống đã xác nhận hoàn tiền thành công.'
            : 'Đã yêu cầu chưa có nghĩa là đã hoàn tiền thành công.'}
        </p>
      </aside>
    </div>
  );
}

function reasonName(code: string) {
  return (
    (
      {
        APPOINTMENT_CANCELLED: 'Lịch khám đã hủy',
        LAB_CANCELLED: 'Chỉ định xét nghiệm đã hủy',
        LATE_PAYMENT: 'Tiền đến sau khi lịch hết hạn',
      } as Record<string, string>
    )[code] || code
  );
}

function OperationNotice({
  phase,
  noun,
}: {
  phase: CashierPhase;
  noun: string;
}) {
  if (phase === 'ready' || phase === 'loading' || phase === 'error')
    return null;
  const success = phase === 'succeeded';
  const failed = phase === 'failed' || phase === 'blocked';
  const Icon = success ? CheckCircle2 : failed ? TriangleAlert : Clock3;
  return (
    <div
      className={`hc-notice ${success ? 'is-success' : failed ? 'is-danger' : 'is-warning'}`}
      role={failed ? 'alert' : 'status'}
      aria-live="polite"
    >
      <Icon size={19} aria-hidden="true" />
      <div>
        <strong>
          {success
            ? `${noun === 'thu tiền' ? 'Thu tiền' : 'Hoàn tiền'} thành công`
            : failed
              ? phase === 'blocked'
                ? 'Khoản thu đã hủy'
                : `${noun === 'thu tiền' ? 'Thu tiền' : 'Hoàn tiền'} thất bại`
              : phase === 'reconciling'
                ? 'Đang đối soát'
                : 'Đang xử lý'}
        </strong>
        <p>
          {success
            ? 'Kết quả đã được hệ thống xác nhận.'
            : failed
              ? phase === 'blocked'
                ? 'Không thể tiếp tục thu khoản này.'
                : 'Kiểm tra thông tin trước khi thử lại.'
              : phase === 'reconciling'
                ? 'Chưa xác định được kết quả. Kiểm tra trạng thái trước khi thực hiện tiếp.'
                : 'Không thực hiện lại thao tác khi hệ thống đang xử lý.'}
        </p>
      </div>
    </div>
  );
}

function AppointmentConfirmation({
  api,
  id,
}: {
  api: AppointmentApi;
  id: string;
}) {
  const [message, setMessage] = useState(
    'Phí khám đã thu · Đang chờ lịch xác nhận.',
  );
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const timeout = window.setTimeout(() => {
      controller.abort();
      clearTimeout(timer);
      setMessage(
        'Phí khám đã thu · Kiểm tra chi tiết lịch để theo dõi đồng bộ.',
      );
    }, 60_000);
    async function read(attempt = 0) {
      try {
        const result = await api.getAppointment(id, controller.signal);
        if (controller.signal.aborted) return;
        const state = String(result.appointment?.state ?? result.state);
        if (state === 'CONFIRMED') {
          setMessage('Phí khám đã thu · Lịch đã xác nhận.');
          clearTimeout(timeout);
        } else if (['EXPIRED', 'CANCELLED'].includes(state)) {
          setMessage(
            'Phí khám đã thu · Lịch đã hủy hoặc hết hạn. Kiểm tra yêu cầu hoàn tiền.',
          );
          clearTimeout(timeout);
        } else
          timer = setTimeout(
            () => void read(attempt + 1),
            [1000, 2000, 5000][Math.min(attempt, 2)],
          );
      } catch {
        if (!controller.signal.aborted) {
          setMessage(
            'Phí khám đã thu · Chưa đọc được trạng thái lịch. Mở chi tiết lịch để kiểm tra.',
          );
          clearTimeout(timeout);
        }
      }
    }
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
      clearTimeout(timeout);
    };
  }, [api, id]);
  return (
    <p className="hc-appointment-status" aria-live="polite">
      {message}
    </p>
  );
}
