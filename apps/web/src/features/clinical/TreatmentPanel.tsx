import { useEffect, useId, useState } from 'react';
import { FileCheck2, Plus, Search, Send, Trash2 } from 'lucide-react';
import { errorMessage } from './api';
import type {
  ClinicalTreatmentApi,
  VisitDetail,
  PrescriptionLine,
  TreatmentCatalogMedicine,
  TreatmentCatalogTest,
  LabRequest,
  Prescription,
  PatientSummary,
} from './types';
import type { DiagnosticApi } from '../diagnostic/types';
import { useMutation } from './useMutation';
import { ConfirmDialog, Empty, Loading, Notice, shortId } from './ClinicalUI';
import { CancelLabDialog } from '../diagnostic/CancelLabDialog';
import { LeaveGuard } from './LeaveGuard';
import { SignedPrescription } from './MedicalHistory';
import { pollWhileVisible } from './polling';

const labLabels: Record<string, string> = {
  PENDING: 'Đang tạo chỉ định',
  CREATED: 'Đã tạo chỉ định',
  REJECTED: 'Chỉ định bị từ chối',
  PUBLISHED: 'Đã công bố',
  CANCELLED: 'Đã hủy',
  SUPERSEDED: 'Đã thay thế',
};
const terminal = (state: string) =>
  ['PUBLISHED', 'CANCELLED', 'SUPERSEDED'].includes(state);

function LabOrderProgress({ api, id }: { api: DiagnosticApi; id: string }) {
  const [state, setState] = useState('');
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      let done = false;
      try {
        const { order } = await api.detail(id, controller.signal);
        if (controller.signal.aborted) return;
        setState(order.state);
        done = ['PUBLISHED', 'CANCELLED'].includes(order.state);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        done = status === 401 || status === 403 || status === 404;
        if (!controller.signal.aborted) setState('');
        if (!done && !controller.signal.aborted) throw error;
      }
      return !controller.signal.aborted && !done;
    }
    const stop = pollWhileVisible(load, 15000);
    return () => {
      stop();
      controller.abort();
    };
  }, [api, id]);
  const labels: Record<string, string> = {
    PENDING_PAYMENT: 'Chờ thanh toán',
    SETTLEMENT_LOCKED: 'Đang đối soát thanh toán',
    PAID: 'Đã thanh toán · Chờ lấy mẫu',
    SPECIMEN_COLLECTED: 'Đã lấy mẫu · Chờ kết quả',
    SPECIMEN_REJECTED: 'Cần lấy lại mẫu',
    PUBLISHED: 'Đã công bố',
    CANCELLED: 'Đã hủy',
  };
  return (
    <small>{labels[state] ?? 'Chưa xác nhận được tiến độ xét nghiệm'}</small>
  );
}

export function TreatmentPanel({
  api,
  diagnosticApi,
  detail,
  patient,
  onChanged,
  onDirty,
}: {
  api: ClinicalTreatmentApi;
  diagnosticApi?: DiagnosticApi;
  detail: VisitDetail;
  patient?: PatientSummary;
  onChanged: (change?: 'prescription') => void;
  onDirty?: (dirty: boolean) => void;
}) {
  const [medicines, setMedicines] = useState<TreatmentCatalogMedicine[]>([]);
  const [tests, setTests] = useState<TreatmentCatalogTest[]>([]);
  const [medicineLoading, setMedicineLoading] = useState(true);
  const [labLoading, setLabLoading] = useState(true);
  const [catalogErrors, setCatalogErrors] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [medicineSearch, setMedicineSearch] = useState('');
  const [labSearch, setLabSearch] = useState('');
  const [selectedTests, setSelectedTests] = useState<string[]>([]);
  const initial = detail.prescriptions
    .filter((p) => p.state !== 'DELETED')
    .at(-1);
  const [rxId, setRxId] = useState(initial?.id ?? '');
  const remoteRx = detail.prescriptions.find((p) => p.id === rxId);
  const [acknowledgedRx, setAcknowledgedRx] = useState<Prescription>();
  const rx =
    acknowledgedRx?.id === rxId &&
    (!remoteRx || acknowledgedRx.version > remoteRx.version)
      ? acknowledgedRx
      : remoteRx;
  const [lines, setLines] = useState<PrescriptionLine[]>(
    initial?.lines.map((line) => ({ ...line })) ?? [],
  );
  const [dirty, setDirty] = useState(false);
  const [queuedRequest, setQueuedRequest] = useState('');
  const [replacement, setReplacement] = useState<LabRequest | null>(null);
  const [cancelOrder, setCancelOrder] = useState('');
  const [confirmation, setConfirmation] = useState<{
    kind: 'complete' | 'finalize' | 'delete';
    visitVersion: number;
    rxId: string;
    rxVersion: number;
  } | null>(null);
  const mutation = useMutation();
  const signingHelpId = useId();
  const prescriptionHelpId = useId();
  const saveHelpId = useId();
  const lineHelpId = useId();
  const [acknowledgedSigned, setAcknowledgedSigned] = useState(false);
  const unfinished =
    dirty || selectedTests.length > 0 || mutation.busy || mutation.uncertain;
  useEffect(() => {
    onDirty?.(unfinished);
  }, [unfinished, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const signed = detail.visit.state === 'SIGNED' || acknowledgedSigned;
  const labAllowed =
    !signed &&
    ['IN_PROGRESS', 'LAB_REQUEST_PENDING', 'WAITING_LAB'].includes(
      detail.visit.state,
    );
  const returning = ['RETURN_READY', 'WAITING_RETURN'].includes(
    detail.visit.state,
  );
  const anotherFinal = detail.prescriptions.some(
    (p) => p.state === 'FINAL' && p.id !== rxId,
  );
  const finalized = rx?.state === 'FINAL';
  const readOnly = signed && finalized;
  const waitingForRegistry =
    !!queuedRequest &&
    !detail.labRequests.some((r) => r.requestId === queuedRequest);
  const unresolved =
    waitingForRegistry || detail.labRequests.some((r) => !terminal(r.state));
  const canSign =
    !signed &&
    !unresolved &&
    !selectedTests.length &&
    !dirty &&
    !!detail.notes.at(-1)?.diagnosis.trim() &&
    detail.visit.state === 'IN_PROGRESS';
  const invalidLines = lines.some(
    (line) =>
      !line.doseText.trim() ||
      !Number.isInteger(line.quantity) ||
      line.quantity < 1 ||
      line.quantity > 2147483647,
  );
  useEffect(() => {
    if (signed) {
      setMedicineLoading(false);
      setLabLoading(false);
      setCatalogErrors([]);
      return;
    }
    const abort = new AbortController();
    let active = true;
    setMedicineLoading(true);
    setLabLoading(true);
    setMedicines([]);
    setTests([]);
    setCatalogErrors([]);
    // Each catalog becomes usable as soon as its own request completes.
    // A slow LAB response must not block medicine selection or saving a draft.
    void api.medicines(abort.signal).then(
      (items) => {
        if (!active) return;
        setMedicines(items.filter((item) => item.status === 'ACTIVE'));
        setMedicineLoading(false);
      },
      () => {
        if (!active) return;
        setCatalogErrors((current) => [...current, 'thuốc']);
        setMedicineLoading(false);
      },
    );
    void api.labTests(abort.signal).then(
      (items) => {
        if (!active) return;
        setTests(items.filter((item) => item.status === 'ACTIVE'));
        setLabLoading(false);
      },
      () => {
        if (!active) return;
        setCatalogErrors((current) => [...current, 'xét nghiệm']);
        setLabLoading(false);
      },
    );
    return () => {
      active = false;
      abort.abort();
    };
  }, [api, reload, signed]);
  useEffect(() => {
    if (!dirty && rx) setLines(rx.lines.map((line) => ({ ...line })));
  }, [rx?.id, rx?.version, dirty]);
  const availableMedicines = medicines.filter(
    (m) =>
      (m.name + ' ' + m.code)
        .toLocaleLowerCase('vi-VN')
        .includes(medicineSearch.toLocaleLowerCase('vi-VN')) &&
      !lines.some((l) => l.medicineCode === m.code),
  );
  function updateLine(index: number, patch: Partial<PrescriptionLine>) {
    setLines((current) =>
      current.map((line, i) => (i === index ? { ...line, ...patch } : line)),
    );
    setDirty(true);
  }
  function savePrescription() {
    if (mutation.locked || medicineLoading || !lines.length || invalidLines)
      return;
    const body = { lines: lines.map((line) => ({ ...line })) };
    const saved = (result: { prescription: Prescription }) => {
      setRxId(result.prescription.id);
      setAcknowledgedRx(result.prescription);
      setLines(result.prescription.lines);
      setDirty(false);
      onChanged('prescription');
    };
    if (rx)
      mutation.perform(
        (key) =>
          api.updatePrescription(
            rx.id,
            { ...body, expectedVersion: rx.version },
            key,
          ),
        saved,
        'Đã lưu thay đổi toa nháp.',
      );
    else
      mutation.perform(
        (key) => api.createPrescription(detail.visit.id, body, key),
        saved,
        'Đã lưu toa nháp.',
      );
  }
  function requestLab() {
    const body = {
      tests: tests
        .filter((t) => selectedTests.includes(t.id))
        .map((t) => ({ testId: t.id, revision: t.revision })),
      ...(replacement
        ? {
            replacesRequestId: replacement.requestId,
            expectedSourceVersion: replacement.sourceVersion,
          }
        : {}),
    };
    mutation.perform(
      (key) => api.requestLab(detail.visit.id, body, key),
      (result) => {
        setQueuedRequest(result.requestId);
        setSelectedTests([]);
        setReplacement(null);
        onChanged();
      },
      'Đã tiếp nhận yêu cầu chỉ định. Theo dõi tiến độ trong danh sách chỉ định đã gửi.',
    );
  }
  function confirm() {
    const action = confirmation;
    if (!action) return;
    setConfirmation(null);
    if (action.kind === 'complete')
      mutation.perform(
        (key) =>
          api.complete(
            detail.visit.id,
            { expectedVersion: action.visitVersion },
            key,
          ),
        () => {
          setAcknowledgedSigned(true);
          onChanged();
        },
        'Đã ký kết luận khám.',
      );
    if (action.kind === 'finalize')
      mutation.perform(
        (key) =>
          api.finalizePrescription(
            action.rxId,
            { expectedVersion: action.rxVersion },
            key,
          ),
        (result) => {
          setAcknowledgedRx(result.prescription);
          setDirty(false);
          onChanged('prescription');
        },
        'Đã ký toa thuốc.',
      );
    if (action.kind === 'delete')
      mutation.perform(
        (key) => api.deletePrescription(action.rxId, action.rxVersion, key),
        () => {
          setRxId('');
          setLines([]);
          setDirty(false);
          onChanged('prescription');
        },
        'Đã xóa toa nháp.',
      );
  }
  function ask(kind: 'complete' | 'finalize' | 'delete') {
    setConfirmation({
      kind,
      visitVersion: detail.visit.version,
      rxId: rx?.id ?? '',
      rxVersion: rx?.version ?? 0,
    });
  }
  const signingMessage = signed
    ? 'Kết luận khám đã ký'
    : returning
      ? 'Cần nhận vé khám quay lại từ tiếp nhận trước khi ký kết luận'
      : selectedTests.length
        ? mutation.uncertain
          ? 'Chờ xác nhận chỉ định đã gửi'
          : 'Có chỉ định chưa gửi'
        : unresolved
          ? 'Chờ kết quả xét nghiệm'
          : dirty
            ? 'Toa có thay đổi chưa lưu'
            : canSign
              ? 'Đủ điều kiện ký kết luận'
              : 'Cần hoàn thiện bệnh án trước khi ký';
  const requestBlocker = mutation.busy
    ? 'Đang xử lý yêu cầu. Vui lòng chờ xác nhận.'
    : mutation.uncertain
      ? 'Chưa xác nhận được kết quả thao tác. Chọn “Thử lại cùng yêu cầu” ở trên.'
      : mutation.conflict
        ? 'Dữ liệu đã thay đổi. Tải lại phiên bản mới trước khi ký.'
        : '';
  const conclusionHelp =
    requestBlocker ||
    (signed
      ? 'Kết luận khám đã ký và đang ở chế độ chỉ đọc.'
      : returning
        ? 'Nhận lại vé khám sau xét nghiệm ở bàn khám, rồi kiểm tra kết quả và ký kết luận.'
        : selectedTests.length
          ? 'Gửi các xét nghiệm đã chọn hoặc bỏ chọn trước khi ký kết luận.'
          : unresolved
            ? 'Chờ tất cả xét nghiệm được công bố hoặc hủy hợp lệ; sau đó nhận lại lượt khám.'
            : dirty
              ? 'Lưu toa nháp đang soạn trước khi ký kết luận.'
              : !detail.notes.at(-1)?.diagnosis.trim()
                ? 'Về Bàn khám bác sĩ, nhập chẩn đoán và lưu bệnh án trước khi ký kết luận.'
                : detail.visit.state !== 'IN_PROGRESS'
                  ? 'Lượt khám phải ở trạng thái đang khám trước khi ký kết luận.'
                  : 'Bệnh án đã có chẩn đoán. Có thể ký kết luận khám.');
  const prescriptionHelp =
    requestBlocker ||
    (finalized
      ? 'Toa thuốc này đã ký và đang ở chế độ chỉ đọc. Theo dõi tiếp nhận tại nhà thuốc.'
      : anotherFinal
        ? 'Lượt khám đã có một toa khác được ký. Chọn toa đã ký để xem.'
        : !lines.length
          ? signed
            ? 'Lượt khám đã ký kết luận và không có toa thuốc để ký.'
            : 'Thêm thuốc, nhập liều dùng và số lượng, rồi lưu toa nháp.'
          : dirty || !rx
            ? 'Lưu toa nháp trước. Thông tin thuốc chưa lưu sẽ không được ký.'
            : !signed
              ? 'Toa nháp đã lưu. Ký kết luận khám trước, rồi ký toa thuốc.'
              : 'Toa nháp đã lưu và kết luận đã ký. Có thể ký toa thuốc.');
  const saveHelp =
    requestBlocker ||
    (medicineLoading
      ? 'Đang tải danh mục thuốc. Vui lòng chờ trước khi lưu.'
      : !lines.length
        ? 'Chưa có thuốc trong toa. Nếu không kê thuốc, bạn vẫn có thể ký kết luận khi đủ điều kiện.'
        : invalidLines
          ? 'Chưa thể lưu toa: nhập liều dùng và số lượng nguyên hợp lệ cho từng thuốc.'
          : dirty || !rx
            ? 'Toa đã đủ thông tin. Lưu toa nháp trước khi ký kết luận.'
            : 'Toa nháp đã lưu.');
  return (
    <div className="huy-treatment">
      <LeaveGuard
        active={unfinished}
        pending={mutation.busy || mutation.uncertain}
      />
      <div className="huy-treatment-feedback">
        {mutation.notice && <Notice tone="success">{mutation.notice}</Notice>}
        {mutation.error !== undefined && (
          <Notice tone="error">
            {errorMessage(mutation.error)}
            {mutation.uncertain && (
              <button
                type="button"
                disabled={mutation.busy}
                onClick={() => void mutation.retry()}
              >
                Thử lại cùng yêu cầu
              </button>
            )}
            {mutation.conflict && (
              <button
                type="button"
                onClick={() => {
                  mutation.resolveConflict();
                  onChanged();
                }}
              >
                Tải lại phiên bản mới, giữ nội dung đang soạn
              </button>
            )}
          </Notice>
        )}
        {catalogErrors.length > 0 && (
          <Notice tone="error">
            Không tải được danh mục {catalogErrors.join(' và ')}.
            <button type="button" onClick={() => setReload((n) => n + 1)}>
              Tải lại danh mục
            </button>
          </Notice>
        )}
      </div>
      <section className="huy-paper huy-lab-prescribe">
        <h2>Chỉ định cận lâm sàng</h2>
        {!signed && (
          <>
            <label>
              Tìm dịch vụ
              <div className="huy-search-field">
                <Search size={18} aria-hidden="true" />
                <input
                  value={labSearch}
                  disabled={mutation.locked || signed}
                  onChange={(e) => setLabSearch(e.target.value)}
                  placeholder="Tìm tên / mã xét nghiệm…"
                />
              </div>
            </label>
            {replacement && (
              <Notice tone="warning">
                Đang tạo lại chỉ định {shortId(replacement.requestId)}.
                <button
                  type="button"
                  disabled={mutation.locked}
                  onClick={() => {
                    setReplacement(null);
                    setSelectedTests([]);
                  }}
                >
                  Bỏ tạo lại
                </button>
              </Notice>
            )}
            {labLoading ? (
              <Loading>Đang tải xét nghiệm…</Loading>
            ) : (
              <>
                <p className="huy-muted">
                  Đã chọn {selectedTests.length} dịch vụ
                </p>
                <fieldset
                  className="huy-lab-options"
                  disabled={
                    mutation.locked || !labAllowed || waitingForRegistry
                  }
                >
                  <legend className="huy-sr-only">Danh mục xét nghiệm</legend>
                  {tests
                    .filter((t) =>
                      (t.name + ' ' + (t.code ?? ''))
                        .toLocaleLowerCase('vi-VN')
                        .includes(labSearch.toLocaleLowerCase('vi-VN')),
                    )
                    .map((test) => (
                      <label className="huy-test-choice" key={test.id}>
                        <input
                          type="checkbox"
                          checked={selectedTests.includes(test.id)}
                          onChange={(e) =>
                            setSelectedTests((current) =>
                              e.target.checked
                                ? [...current, test.id]
                                : current.filter((id) => id !== test.id),
                            )
                          }
                        />
                        <span>
                          <strong>{test.name}</strong>
                          <small>{test.code || shortId(test.id)}</small>
                        </span>
                      </label>
                    ))}
                  {!tests.length && <Empty>Chưa có xét nghiệm khả dụng.</Empty>}
                </fieldset>
              </>
            )}
          </>
        )}
        {signed && !detail.labRequests.length && (
          <Empty>Lượt khám không có chỉ định xét nghiệm.</Empty>
        )}
        {detail.labRequests.length > 0 && (
          <div className="huy-lab-registry">
            <h3>Chỉ định đã gửi</h3>
            {detail.labRequests.map((request) => (
              <div key={request.requestId} className="huy-lab-request">
                <span
                  className={
                    'huy-badge ' +
                    (terminal(request.state)
                      ? 'success'
                      : request.state === 'REJECTED'
                        ? 'danger'
                        : 'warning')
                  }
                >
                  {labLabels[request.state] ?? request.state}
                </span>
                <small>#{shortId(request.requestId)}</small>
                {request.state === 'CREATED' &&
                  request.orderId &&
                  diagnosticApi && (
                    <LabOrderProgress
                      key={request.orderId}
                      id={request.orderId}
                      api={diagnosticApi}
                    />
                  )}
                {request.reasonCode && <p>{request.reasonCode}</p>}
                {request.state === 'REJECTED' &&
                  !!request.sourceVersion &&
                  !signed && (
                    <button
                      type="button"
                      disabled={mutation.locked}
                      className="huy-link"
                      onClick={() => {
                        setReplacement(request);
                        setSelectedTests(
                          (request.tests ?? []).map((t) => t.testId),
                        );
                      }}
                    >
                      Tạo lại chỉ định
                    </button>
                  )}
                {request.orderId &&
                  request.state === 'CREATED' &&
                  !signed &&
                  diagnosticApi?.cancel && (
                    <button
                      type="button"
                      disabled={mutation.locked}
                      className="huy-link"
                      onClick={() => setCancelOrder(request.orderId!)}
                    >
                      Kiểm tra điều kiện hủy
                    </button>
                  )}
              </div>
            ))}
          </div>
        )}
        {!signed && (
          <div className="huy-lab-bottom">
            <p className="huy-muted">
              {signed
                ? 'Kết luận đã ký.'
                : unresolved
                  ? 'Chờ công bố kết quả hoặc hủy hợp lệ trước khi ký kết luận.'
                  : selectedTests.length
                    ? mutation.uncertain
                      ? 'Chưa xác nhận được kết quả gửi chỉ định. Dùng “Thử lại cùng yêu cầu” để kiểm tra an toàn.'
                      : 'Chưa gửi chỉ định · Khóa ký kết luận'
                    : 'Không còn chỉ định đang chờ.'}
            </p>
            <button
              className="huy-button"
              type="button"
              disabled={
                !labAllowed ||
                mutation.locked ||
                labLoading ||
                catalogErrors.includes('xét nghiệm') ||
                waitingForRegistry ||
                !selectedTests.length
              }
              onClick={requestLab}
            >
              <Send size={16} aria-hidden="true" />
              Gửi chỉ định xét nghiệm
            </button>
          </div>
        )}
      </section>
      <section className="huy-paper huy-prescription">
        {finalized && rx ? (
          <SignedPrescription
            prescription={rx}
            patient={patient}
            doctorUserId={detail.visit.doctorUserId}
          />
        ) : (
          <>
            <div className="huy-section-title">
              <h2>Kê đơn thuốc & xác nhận</h2>
              <span
                className={
                  'huy-badge ' +
                  (signed
                    ? 'success'
                    : unresolved || selectedTests.length
                      ? 'warning'
                      : 'info')
                }
              >
                {finalized
                  ? 'Toa đã ký'
                  : signed
                    ? 'Kết luận đã ký'
                    : unresolved
                      ? 'Chờ kết quả'
                      : 'Toa nháp'}
              </span>
            </div>
            <p className="huy-muted">{signingMessage}</p>
            {!signed && (
              <Notice tone="warning">
                Kiểm tra thuốc đang dùng và thông tin dị ứng trước khi ký đơn.
              </Notice>
            )}
            {detail.prescriptions.filter((p) => p.state !== 'DELETED').length >
              1 && (
              <label>
                Toa thuốc
                <select
                  value={rxId}
                  disabled={mutation.locked || dirty}
                  onChange={(e) => {
                    setRxId(e.target.value);
                    setDirty(false);
                  }}
                >
                  {detail.prescriptions
                    .filter((p) => p.state !== 'DELETED')
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        Toa #{shortId(p.id)} ·{' '}
                        {p.state === 'FINAL' ? 'Đã ký' : 'Nháp'} · bản{' '}
                        {p.revision}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {!signed && !finalized && (
              <div className="huy-medicine-picker">
                <label>
                  Danh mục thuốc
                  <div className="huy-search-field">
                    <Search size={18} aria-hidden="true" />
                    <input
                      value={medicineSearch}
                      disabled={mutation.locked}
                      onChange={(e) => setMedicineSearch(e.target.value)}
                      placeholder="Nhập tên hoặc mã thuốc để thêm vào đơn…"
                    />
                  </div>
                </label>
                {medicineSearch && medicineLoading && (
                  <p className="huy-muted" role="status">
                    Đang tải danh mục thuốc…
                  </p>
                )}
                {medicineSearch &&
                  !medicineLoading &&
                  !catalogErrors.includes('thuốc') && (
                    <ul className="huy-medicine-options">
                      {availableMedicines.slice(0, 12).map((m) => (
                        <li key={m.code}>
                          <button
                            type="button"
                            disabled={mutation.locked || lines.length >= 100}
                            onClick={() => {
                              setLines((current) => [
                                ...current,
                                {
                                  medicineCode: m.code,
                                  nameSnapshot: m.name,
                                  doseText: '',
                                  quantity: 1,
                                  instruction: '',
                                },
                              ]);
                              setDirty(true);
                              setMedicineSearch('');
                            }}
                          >
                            <span>
                              <strong>{m.name}</strong>
                              <small>
                                {m.code}
                                {m.unit ? ' · ' + m.unit : ''}
                              </small>
                            </span>
                            <Plus size={18} aria-hidden="true" />
                          </button>
                        </li>
                      ))}
                      {!availableMedicines.length && (
                        <li>
                          Không có thuốc phù hợp hoặc thuốc đã có trong đơn.
                        </li>
                      )}
                    </ul>
                  )}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                savePrescription();
              }}
            >
              <div
                className="huy-table-scroll huy-prescription-lines"
                role="region"
                aria-label="Các thuốc trong toa"
                tabIndex={0}
              >
                <table className="huy-table huy-prescription-table">
                  <thead>
                    <tr>
                      <th>Danh mục thuốc</th>
                      <th>Liều dùng</th>
                      <th>Số lượng</th>
                      {!signed && !finalized && (
                        <th>
                          <span className="huy-sr-only">Thao tác</span>
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((line, index) => (
                      <tr key={line.medicineCode}>
                        <td>
                          <strong>
                            {line.nameSnapshot || line.medicineCode}
                          </strong>
                          <small>{line.medicineCode}</small>
                          <label className="huy-line-instruction">
                            <span>Lời dặn</span>
                            <input
                              value={line.instruction ?? ''}
                              maxLength={2000}
                              disabled={signed || finalized || mutation.locked}
                              onChange={(e) =>
                                updateLine(index, {
                                  instruction: e.target.value,
                                })
                              }
                              placeholder="Hướng dẫn dùng thuốc"
                            />
                          </label>
                        </td>
                        <td>
                          <label>
                            <span className="huy-sr-only">
                              Liều dùng {line.nameSnapshot || line.medicineCode}
                            </span>
                            <input
                              required
                              aria-label={
                                'Liều dùng ' +
                                (line.nameSnapshot || line.medicineCode)
                              }
                              aria-invalid={!line.doseText.trim() || undefined}
                              aria-describedby={
                                !line.doseText.trim()
                                  ? `${lineHelpId}-dose-${index}`
                                  : undefined
                              }
                              maxLength={1000}
                              value={line.doseText}
                              disabled={signed || finalized || mutation.locked}
                              onChange={(e) =>
                                updateLine(index, { doseText: e.target.value })
                              }
                              placeholder="Nhập liều dùng"
                            />
                            {!signed && !line.doseText.trim() && (
                              <small
                                className="huy-field-error"
                                id={`${lineHelpId}-dose-${index}`}
                              >
                                Cần nhập liều dùng.
                              </small>
                            )}
                          </label>
                        </td>
                        <td>
                          <label>
                            <span className="huy-sr-only">
                              Số lượng {line.nameSnapshot || line.medicineCode}
                            </span>
                            <input
                              type="number"
                              aria-label={
                                'Số lượng ' +
                                (line.nameSnapshot || line.medicineCode)
                              }
                              aria-invalid={
                                !Number.isInteger(line.quantity) ||
                                line.quantity < 1 ||
                                line.quantity > 2147483647 ||
                                undefined
                              }
                              aria-describedby={
                                !Number.isInteger(line.quantity) ||
                                line.quantity < 1 ||
                                line.quantity > 2147483647
                                  ? `${lineHelpId}-quantity-${index}`
                                  : undefined
                              }
                              required
                              min={1}
                              max={2147483647}
                              step={1}
                              value={
                                Number.isNaN(line.quantity) ? '' : line.quantity
                              }
                              disabled={signed || finalized || mutation.locked}
                              onChange={(e) =>
                                updateLine(index, {
                                  quantity: e.target.valueAsNumber,
                                })
                              }
                            />
                            {!signed &&
                              (!Number.isInteger(line.quantity) ||
                                line.quantity < 1 ||
                                line.quantity > 2147483647) && (
                                <small
                                  className="huy-field-error"
                                  id={`${lineHelpId}-quantity-${index}`}
                                >
                                  Nhập số nguyên từ 1 đến 2.147.483.647.
                                </small>
                              )}
                          </label>
                        </td>
                        {!signed && !finalized && (
                          <td>
                            <button
                              className="huy-icon-button danger"
                              type="button"
                              disabled={mutation.locked}
                              aria-label={
                                'Bỏ thuốc ' +
                                (line.nameSnapshot || line.medicineCode)
                              }
                              onClick={() => {
                                setLines((current) =>
                                  current.filter((_, i) => i !== index),
                                );
                                setDirty(true);
                              }}
                            >
                              <Trash2 size={16} />
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!lines.length && (
                <Empty>
                  {signed
                    ? 'Lượt khám chưa có toa thuốc.'
                    : 'Tìm thuốc trong danh mục để bắt đầu soạn toa.'}
                </Empty>
              )}
              <div className="huy-prescription-workflow">
                <p className="huy-workflow-steps">
                  1. Lưu toa nháp <span aria-hidden="true">→</span> 2. Ký kết
                  luận <span aria-hidden="true">→</span> 3. Ký toa thuốc
                </p>
                <p id={saveHelpId} className="huy-muted" aria-live="polite">
                  {signed
                    ? prescriptionHelp
                    : dirty || !lines.length
                      ? saveHelp
                      : conclusionHelp}
                </p>
                <div className="huy-prescription-actions">
                  {!signed && !finalized && (
                    <button
                      className="huy-button secondary"
                      type="submit"
                      disabled={
                        mutation.locked ||
                        medicineLoading ||
                        !lines.length ||
                        invalidLines
                      }
                      aria-describedby={saveHelpId}
                    >
                      Lưu toa nháp
                    </button>
                  )}
                  <button
                    className="huy-button teal"
                    type="button"
                    disabled={mutation.locked || !canSign}
                    aria-describedby={signingHelpId}
                    onClick={() => ask('complete')}
                  >
                    <FileCheck2 size={16} aria-hidden="true" />
                    {signed ? 'Kết luận đã ký' : 'Ký kết luận khám'}
                  </button>
                  <button
                    className="huy-button"
                    type="button"
                    disabled={
                      mutation.locked ||
                      !signed ||
                      finalized ||
                      !rx ||
                      anotherFinal ||
                      !lines.length ||
                      dirty
                    }
                    aria-describedby={prescriptionHelpId}
                    onClick={() => ask('finalize')}
                  >
                    {finalized ? 'Toa đã ký' : 'Ký toa thuốc'}
                  </button>
                </div>
              </div>
              <div className="huy-signing-help">
                <p id={signingHelpId} className="huy-muted">
                  <strong>Ký kết luận:</strong> {conclusionHelp}
                </p>
                <p id={prescriptionHelpId} className="huy-muted">
                  <strong>Ký toa thuốc:</strong> {prescriptionHelp}
                </p>
              </div>
              {rx?.state === 'DRAFT' && !signed && (
                <button
                  className="huy-link danger"
                  type="button"
                  disabled={mutation.locked}
                  onClick={() => ask('delete')}
                >
                  Xóa toa nháp này
                </button>
              )}
            </form>
          </>
        )}
      </section>
      {confirmation && (
        <ConfirmDialog
          title={
            confirmation.kind === 'complete'
              ? 'Ký kết luận khám?'
              : confirmation.kind === 'finalize'
                ? 'Ký toa thuốc?'
                : 'Xóa toa nháp?'
          }
          confirmLabel={
            confirmation.kind === 'delete' ? 'Xóa toa nháp' : 'Xác nhận ký'
          }
          onClose={() => setConfirmation(null)}
          onConfirm={confirm}
        >
          <p>
            {confirmation.kind === 'complete'
              ? 'Kết luận đã ký sẽ chuyển sang chế độ chỉ đọc. Toa đã chuẩn bị được ký ở bước tiếp theo.'
              : confirmation.kind === 'finalize'
                ? 'Toa đã ký sẽ chuyển tới nhà thuốc và giữ nguyên nội dung.'
                : 'Toa nháp này sẽ bị xóa khỏi lượt khám.'}
          </p>
        </ConfirmDialog>
      )}
      {cancelOrder && diagnosticApi && (
        <CancelLabDialog
          api={diagnosticApi}
          orderId={cancelOrder}
          onClose={() => setCancelOrder('')}
          onCancelled={() => {
            setCancelOrder('');
            onChanged();
          }}
        />
      )}
    </div>
  );
}
