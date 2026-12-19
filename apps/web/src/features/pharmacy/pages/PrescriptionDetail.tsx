import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PharmacyApi, PrescriptionDetail as Detail } from '../types';
import { statusLabel } from '../status';
import { useMedicationPolling } from '../hooks/useMedicationPolling';
import { ErrorPanel } from '../../../shared/ui/ErrorPanel';
import { Loading } from '../../../shared/ui/Loading';
import '../pharmacy.css';
import type { PatientApi, PatientProfile } from '../../patient/types';
import { formatBirthDate, sexLabel } from '../../patient/display';
export function PrescriptionDetail({
  api,
  prescriptionId,
  onChanged,
  patientApi,
}: {
  api: PharmacyApi;
  prescriptionId: string;
  onChanged?: (data: Detail) => void;
  patientApi?: Pick<PatientApi, 'getById'>;
}) {
  const { data, error, reload } = useMedicationPolling(api, prescriptionId);
  useEffect(() => {
    if (data) onChanged?.(data);
  }, [data, onChanged]);
  const [busy, setBusy] = useState(false),
    [actionError, setActionError] = useState<unknown>();
  const patientId = data?.prescription?.patientId;
  const hold = data?.holds?.[0];
  const ready =
    hold?.status === 'COMMITTED' && data?.latestHoldState === 'COMMITTED';
  // A list entry is not proof of current access to the selected prescription.
  const [attempt, retry] = useState(0);
  const scope = JSON.stringify([
    prescriptionId,
    data?.revision,
    patientId,
    ready,
    hold?.id,
    hold?.version,
    attempt,
  ]);
  const [verification, setVerification] = useState<{
    scope: string;
    api: typeof patientApi;
    patient?: PatientProfile;
  }>();
  const current =
    verification?.scope === scope && verification.api === patientApi
      ? verification
      : undefined;
  const patient = current?.patient;
  const [confirming, setConfirming] = useState(false);
  useEffect(() => {
    setConfirming(false);
    setVerification(undefined);
    if (!patientId || !patientApi) return;
    const controller = new AbortController();
    function finish(profile?: PatientProfile) {
      if (controller.signal.aborted) return;
      const valid =
        profile &&
        profile.id === patientId &&
        profile.fullName?.trim() &&
        profile.birthDate?.trim();
      setVerification({
        scope,
        api: patientApi,
        patient: valid ? profile : undefined,
      });
    }
    patientApi
      .getById(patientId, controller.signal)
      .then(finish, () => finish());
    return () => controller.abort();
  }, [scope, patientApi, patientId]);
  const canDispense =
    ready &&
    !!patient &&
    data.prescriptionId === prescriptionId &&
    hold.prescriptionId === prescriptionId &&
    hold.revision === data.revision;

  const intention = useRef<{ signature: string; key: string } | undefined>(
    undefined,
  );
  const expiry =
    data?.latestHoldState === 'HELD'
      ? Date.parse(data.holds?.[0]?.expiresAt ?? '')
      : NaN;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!Number.isFinite(expiry)) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiry]);
  const remaining = Math.max(0, Math.ceil((expiry - now) / 1000));
  if (error) return <ErrorPanel error={error} onRetry={reload} />;
  if (!data) return <Loading label="Đang tải chi tiết toa thuốc" />;
  const matchedStock = (code: string) =>
    data.stock?.find((item) => item.medicineCode === code);
  const shortage =
    data.prescription?.itemsSnapshot.filter((item) => {
      const stock = matchedStock(item.medicineCode);
      return !stock || stock.available < item.quantity;
    }) ?? [];
  async function act(action: 'hold' | 'release' | 'reconcile' | 'dispense') {
    if (
      busy ||
      !data ||
      (action === 'dispense' && (!canDispense || !confirming))
    )
      return;
    const signature = JSON.stringify([
      prescriptionId,
      action,
      data.revision,
      hold?.id,
      hold?.version,
      hold?.attemptNo,
    ]);
    if (intention.current?.signature !== signature)
      intention.current = { signature, key: crypto.randomUUID() };
    setBusy(true);
    setActionError(undefined);
    try {
      const key = intention.current!.key;
      if (action === 'hold') await api.hold(prescriptionId, data.revision, key);
      else if (hold && action === 'release')
        await api.release(hold.id, hold.version, key);
      else if (hold && action === 'reconcile')
        await api.reconcile(hold.id, hold.attemptNo, key);
      else if (hold && action === 'dispense')
        await api.dispense(hold.id, hold.version, key);
      intention.current = undefined;
      setConfirming(false);
      reload();
    } catch (caught) {
      setActionError(caught);
      if ((caught as { status?: number }).status === 409) reload();
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="page-content pharmacy quan-workflow">
      <Link className="back-link" to="/staff/pharmacy">
        ← Toa chờ cấp
      </Link>
      <header className="page-heading">
        <div>
          <p className="eyebrow">CẤP PHÁT TOÀN TOA</p>
          <h1>
            {data.latestHoldState === 'DISPENSED'
              ? 'Toa đã cấp phát · Chỉ đọc'
              : confirming && hold?.status === 'COMMITTED'
                ? 'Xác nhận cấp phát'
                : data.latestHoldState === 'HELD'
                  ? 'Phiếu giữ thuốc đang hiệu lực'
                  : 'Kiểm tra khả dụng và giữ thuốc'}
          </h1>
          <p className="pharmacy-id">{prescriptionId}</p>
          {patient && (
            <p>
              <strong>{patient.fullName}</strong> · {sexLabel(patient.sex)} ·{' '}
              {formatBirthDate(patient.birthDate)}
            </p>
          )}
        </div>
        <span className="status-pill" role="status">
          {statusLabel[data.latestHoldState]}
        </span>
      </header>
      {data.view === 'PHARMACY' && data.prescription && (
        <>
          <div className="state-card">
            <h2>Toa đã chốt · phiên bản {data.revision}</h2>
            <div className="pharmacy-table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Thuốc</th>
                    <th>Số lượng</th>
                    <th>Khả dụng</th>
                  </tr>
                </thead>
                <tbody>
                  {data.prescription.itemsSnapshot.map((item) => (
                    <tr key={item.medicineCode}>
                      <th scope="row">
                        {item.nameSnapshot || item.medicineCode}
                        {item.doseText && <small>{item.doseText}</small>}
                      </th>
                      <td>{item.quantity}</td>
                      <td>
                        {data.stock?.find(
                          (stock) => stock.medicineCode === item.medicineCode,
                        )?.available ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          {hold && (
            <dl className="detail-grid">
              <div>
                <dt>Lần giữ</dt>
                <dd>{hold.attemptNo}</dd>
              </div>
              <div>
                <dt>Tiền thuốc</dt>
                <dd>
                  {typeof hold.amountVnd === 'number'
                    ? hold.amountVnd.toLocaleString('vi-VN') + ' ₫'
                    : 'Chưa có dữ liệu'}
                </dd>
              </div>
              <div>
                <dt>Hạn giữ theo máy chủ</dt>
                <dd>{new Date(hold.expiresAt).toLocaleString('vi-VN')}</dd>
              </div>
              <div>
                <dt>Khoản thu</dt>
                <dd>{hold.chargeId || 'Đang đồng bộ'}</dd>
              </div>
            </dl>
          )}
          {['HELD', 'SETTLEMENT_LOCKED'].includes(data.latestHoldState) && (
            <p className="state-card" role="status">
              Đang chờ xác nhận thanh toán từ quầy thu ngân. Thuốc chỉ được cấp
              khi máy chủ xác nhận sẵn sàng.
            </p>
          )}
          {Number.isFinite(expiry) && (
            <p className="state-card">
              {remaining > 0 ? (
                <>
                  Còn giữ thuốc{' '}
                  <strong>
                    {Math.floor(remaining / 60)}:
                    {String(remaining % 60).padStart(2, '0')}
                  </strong>
                </>
              ) : (
                'Đã đến hạn giữ thuốc. Đang chờ máy chủ cập nhật trạng thái.'
              )}
            </p>
          )}
          {data.latestHoldState === 'EXPIRED' && (
            <p className="state-card" role="status">
              Hệ thống đã xác nhận hết hạn giữ thuốc. Có thể kiểm tra tồn và giữ
              lại toàn toa.
            </p>
          )}
          {hold?.settlementState === 'UNKNOWN' && (
            <p role="status" className="state-card">
              Thanh toán đang đối soát. Không nhả thuốc hoặc giữ lại cho đến khi
              máy chủ xác nhận.
            </p>
          )}
          {ready &&
            !canDispense &&
            (patientApi && patientId && !current ? (
              <p role="status">Đang đối chiếu hồ sơ người bệnh…</p>
            ) : (
              <div className="state-card" role="alert">
                <p>
                  Chưa xác minh được hồ sơ người bệnh. Vui lòng kiểm tra lại
                  trước khi bàn giao thuốc.
                </p>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => retry((value) => value + 1)}
                >
                  Thử lại hồ sơ
                </button>
              </div>
            ))}
          <div className="pharmacy-actions" aria-busy={busy}>
            {['NOT_HELD', 'RELEASED', 'EXPIRED'].includes(
              data.latestHoldState,
            ) && (
              <button
                className="button button-primary"
                disabled={busy || shortage.length > 0}
                onClick={() => act('hold')}
              >
                Giữ toàn toa
              </button>
            )}
            {hold?.status === 'HELD' && hold.settlementState !== 'UNKNOWN' && (
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={() => act('release')}
              >
                Nhả thuốc đang giữ
              </button>
            )}
            {hold && ['HELD', 'SETTLEMENT_LOCKED'].includes(hold.status) && (
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={() => act('reconcile')}
              >
                Kiểm tra thanh toán
              </button>
            )}
            {confirming && hold?.status === 'COMMITTED' && (
              <button
                className="button button-secondary"
                disabled={busy}
                onClick={() => setConfirming(false)}
              >
                Quay lại
              </button>
            )}
            {ready && (
              <button
                className="button button-primary"
                disabled={busy || !canDispense}
                onClick={() =>
                  confirming ? void act('dispense') : setConfirming(true)
                }
              >
                {confirming
                  ? 'Xác nhận đã bàn giao thuốc'
                  : 'Kiểm tra trước khi cấp phát'}
              </button>
            )}
            <button
              className="button button-secondary"
              disabled={busy}
              onClick={reload}
            >
              Tải lại trạng thái
            </button>
          </div>
        </>
      )}
      {shortage.length > 0 &&
        ['NOT_HELD', 'RELEASED', 'EXPIRED'].includes(data.latestHoldState) && (
          <aside className="state-card quan-shortage" role="alert">
            <h2>Chưa đủ tồn kho xác nhận để giữ toàn toa</h2>
            <ul>
              {shortage.map((item) => (
                <li key={item.medicineCode}>
                  {item.nameSnapshot ?? item.medicineCode} · Cần {item.quantity}
                  , khả dụng{' '}
                  {matchedStock(item.medicineCode)?.available ??
                    'chưa xác nhận'}
                </li>
              ))}
            </ul>
            <Link to="/staff/pharmacy/stock">Kiểm tra tồn kho →</Link>
          </aside>
        )}
      {data.dispensedAt && (
        <p role="status">
          Đã cấp thuốc lúc {new Date(data.dispensedAt).toLocaleString('vi-VN')}.
        </p>
      )}
      {(actionError as { code?: string } | undefined)?.code ===
      'INSUFFICIENT_STOCK' ? (
        <aside className="state-card quan-shortage" role="alert">
          <h2>Chưa đủ tồn kho xác nhận để giữ toàn toa</h2>
          <p>Kiểm tra các thuốc còn thiếu rồi thử giữ toa lại.</p>
          <Link to="/staff/pharmacy/stock" className="button button-secondary">
            Xem tồn kho
          </Link>
        </aside>
      ) : (
        actionError != null && <ErrorPanel error={actionError} />
      )}
    </section>
  );
}
