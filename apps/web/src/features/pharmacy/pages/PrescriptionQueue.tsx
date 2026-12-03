import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom';
import type {
  PharmacyApi,
  Prescription,
  PrescriptionDetail as Detail,
} from '../types';
import { ErrorPanel } from '../../../shared/ui/ErrorPanel';
import { Loading } from '../../../shared/ui/Loading';
import { EmptyState } from '../../../shared/ui/EmptyState';
import { PrescriptionDetail } from './PrescriptionDetail';
import type { PatientApi, PatientProfile } from '../../patient/types';
import { formatBirthDate, sexLabel } from '../../patient/display';
import '../pharmacy.css';
import '../queue-workspace.css';

const pageSize = 20;
export function PrescriptionQueue({
  api,
  patientApi,
}: {
  api: PharmacyApi;
  patientApi?: PatientApi;
}) {
  const { prescriptionId } = useParams();
  const detailPanel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (prescriptionId && window.innerWidth <= 900)
      detailPanel.current?.scrollIntoView({ block: 'start' });
  }, [prescriptionId]);
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const rawPage = Number(params.get('queuePage'));
  const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1;
  const [lookup, setLookup] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [selectedDetail, setSelectedDetail] = useState<Detail>();
  const [patients, setPatients] = useState<Record<string, PatientProfile>>({});
  const [generation, setGeneration] = useState(0);
  const [items, setItems] = useState<Prescription[]>();
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<unknown>();
  const completedId = useRef('');
  const onChanged = useCallback((data: Detail) => {
    setSelectedDetail(data);
    if (
      data.latestHoldState === 'DISPENSED' &&
      completedId.current !== data.prescriptionId
    ) {
      completedId.current = data.prescriptionId;
      setGeneration((x) => x + 1);
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    setItems(undefined);
    setError(undefined);
    api.queue(page, controller.signal).then(
      (result) => {
        if (!controller.signal.aborted) {
          const last = Math.max(1, Math.ceil(result.total / pageSize));
          if (page > last) {
            setParams(
              (current) => {
                const next = new URLSearchParams(current);
                next.set('queuePage', String(last));
                return next;
              },
              { replace: true },
            );
            return;
          }
          setItems(result.items);
          setTotal(result.total);
        }
      },
      (caught) => {
        if (!controller.signal.aborted) setError(caught);
      },
    );
    return () => controller.abort();
  }, [api, page, generation, setParams]);
  const visibleDetail =
    selectedDetail?.prescriptionId === prescriptionId
      ? selectedDetail
      : undefined;
  const patientIds = [
    ...new Set(
      [
        ...(items ?? []).map((x) => x.patientId),
        visibleDetail?.prescription?.patientId,
      ].filter((x): x is string => Boolean(x)),
    ),
  ]
    .sort()
    .join(',');
  useEffect(() => {
    if (!patientApi || !patientIds) return;
    const controller = new AbortController();
    Promise.all(
      patientIds.split(',').map(async (id) => {
        try {
          return [id, await patientApi.getById(id, controller.signal)] as const;
        } catch {
          return null;
        }
      }),
    ).then((rows) => {
      if (!controller.signal.aborted)
        setPatients(
          Object.fromEntries(
            rows.filter((x): x is NonNullable<typeof x> => x !== null),
          ),
        );
    });
    return () => controller.abort();
  }, [patientApi, patientIds]);
  function changePage(nextPage: number) {
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.set('queuePage', String(nextPage));
      return next;
    });
  }
  const queueQuery = page > 1 ? '?queuePage=' + page : '';
  return (
    <section
      className={
        'page-content pharmacy quan-workflow dispensing-page' +
        (prescriptionId ? ' has-selection' : '')
      }
    >
      <header className="page-heading">
        <div>
          <p className="eyebrow">QUẦY DƯỢC</p>
          <h1>Cấp phát thuốc</h1>
          <p>
            Chọn toa, đối chiếu người bệnh, kiểm tra thanh toán rồi bàn giao
            thuốc.
          </p>
        </div>
        <Link className="button button-secondary" to="/staff/pharmacy/stock">
          Kho thuốc
        </Link>
      </header>
      <form
        className="rx-lookup state-card"
        onSubmit={(e) => {
          e.preventDefault();
          const id = lookup.trim().toLowerCase();
          if (
            !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
              id,
            )
          ) {
            setLookupError('Nhập đầy đủ mã toa trên phiếu, gồm 36 ký tự.');
            return;
          }
          setLookupError('');
          navigate(
            '/staff/pharmacy/prescriptions/' +
              encodeURIComponent(id) +
              queueQuery +
              '#prescription-detail',
          );
        }}
      >
        <label htmlFor="rx-lookup">
          Tra cứu mã toa
          <input
            id="rx-lookup"
            value={lookup}
            onChange={(e) => {
              setLookup(e.target.value);
              setLookupError('');
            }}
            placeholder="Dán mã toa đầy đủ trên phiếu"
            aria-describedby="rx-lookup-hint"
            aria-invalid={Boolean(lookupError)}
            required
          />
        </label>
        <button className="button button-primary" type="submit">
          Mở toa
        </button>
        <p id="rx-lookup-hint" className="field-hint">
          Tra cứu cả toa đang chờ và toa đã cấp. Hàng chờ bên dưới chỉ gồm toa
          chưa cấp.
        </p>
        {lookupError && <p role="alert">{lookupError}</p>}
      </form>
      <div className="pharmacy-workspace dispensing-workspace">
        <aside
          className="state-card prescription-sidebar"
          aria-label="Hàng chờ cấp phát"
        >
          <div className="rx-queue-heading">
            <div>
              <h2>Toa chờ cấp</h2>
              <p className="field-hint">
                {items
                  ? `${total} toa · Toa ký trước ở trên`
                  : 'Đang cập nhật hàng chờ'}
              </p>
            </div>
            <button
              className="button button-secondary"
              onClick={() => setGeneration((x) => x + 1)}
              disabled={!items && !error}
            >
              Làm mới
            </button>
          </div>
          <div
            className="rx-queue-list"
            tabIndex={0}
            aria-label="Danh sách toa chờ cấp"
            aria-busy={!items && !error}
          >
            {error ? (
              <ErrorPanel
                error={error}
                onRetry={() => setGeneration((x) => x + 1)}
              />
            ) : !items ? (
              <Loading label="Đang tải hàng chờ" />
            ) : !items.length ? (
              <EmptyState title="Không có toa chờ cấp" />
            ) : (
              items.map((rx) => {
                const id = rx.prescriptionId ?? rx.id;
                const patient = patients[rx.patientId];
                return (
                  <Link
                    key={id}
                    aria-current={prescriptionId === id ? 'page' : undefined}
                    className="prescription-option"
                    to={
                      '/staff/pharmacy/prescriptions/' +
                      encodeURIComponent(id) +
                      queueQuery +
                      '#prescription-detail'
                    }
                  >
                    <small title={id}>
                      Toa #{id.slice(0, 8).toUpperCase()}
                    </small>
                    <strong>
                      {patient?.fullName ??
                        'Hồ sơ #' + rx.patientId.slice(0, 8).toUpperCase()}
                    </strong>
                    {patient && (
                      <span>
                        {sexLabel(patient.sex)} ·{' '}
                        {formatBirthDate(patient.birthDate)}
                      </span>
                    )}
                    <span>
                      {rx.itemsSnapshot.length} loại thuốc · Phiên bản{' '}
                      {rx.revision}
                    </span>
                  </Link>
                );
              })
            )}
          </div>
          <nav className="rx-pagination" aria-label="Phân trang toa thuốc">
            <span>
              {items?.length
                ? `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} / ${total}`
                : '—'}
            </span>
            <div>
              <button
                className="button button-secondary"
                disabled={page === 1 || !items}
                onClick={() => changePage(page - 1)}
                aria-label="Trang toa trước"
              >
                ←
              </button>
              <span>
                Trang {page}/{Math.max(1, Math.ceil(total / pageSize))}
              </span>
              <button
                className="button button-secondary"
                disabled={!items || page * pageSize >= total}
                onClick={() => changePage(page + 1)}
                aria-label="Trang toa sau"
              >
                →
              </button>
            </div>
          </nav>
          {total > pageSize && (
            <form
              className="rx-page-jump"
              key={page}
              onSubmit={(e) => {
                e.preventDefault();
                const value = Number(new FormData(e.currentTarget).get('page'));
                if (
                  Number.isInteger(value) &&
                  value >= 1 &&
                  value <= Math.ceil(total / pageSize)
                )
                  changePage(value);
              }}
            >
              <label>
                Đến trang
                <input
                  name="page"
                  type="number"
                  min={1}
                  max={Math.ceil(total / pageSize)}
                  defaultValue={page}
                  required
                />
              </label>
              <button className="button button-secondary" disabled={!items}>
                Đi
              </button>
            </form>
          )}
        </aside>
        <div
          className="state-card prescription-main"
          id="prescription-detail"
          ref={detailPanel}
        >
          {prescriptionId ? (
            <>
              <div className="rx-selection-note">
                <span>
                  {visibleDetail?.latestHoldState === 'DISPENSED'
                    ? 'Toa đã cấp · Chỉ đọc'
                    : 'Toa đang đối chiếu'}
                </span>
                <Link to={'/staff/pharmacy' + queueQuery}>← Hàng chờ</Link>
              </div>
              <PrescriptionDetail
                key={prescriptionId}
                api={api}
                patient={
                  visibleDetail?.prescription
                    ? patients[visibleDetail.prescription.patientId]
                    : undefined
                }
                onChanged={onChanged}
                prescriptionId={prescriptionId}
              />
            </>
          ) : (
            <div className="rx-empty-selection">
              <EmptyState title="Chọn toa cần cấp phát" />
              <p>
                Chọn người bệnh trong hàng chờ hoặc nhập mã toa trên phiếu. Kiểm
                tra họ tên và ngày sinh trước khi giữ thuốc.
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
