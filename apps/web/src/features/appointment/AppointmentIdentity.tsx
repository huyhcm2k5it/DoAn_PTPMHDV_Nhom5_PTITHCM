import { useEffect, useState } from 'react';
import type { PatientApi, PatientProfile } from '../patient/types';
import { formatBirthDate, sexLabel } from '../patient/display';
import type { useAppointmentCatalog } from './useAppointmentCatalog';
import { ErrorPanel } from '../../shared/ui/ErrorPanel';

export function AppointmentIdentity({
  appointment,
  labels,
  patientApi,
  detailsId,
}: {
  appointment?: Record<string, unknown>;
  labels: ReturnType<typeof useAppointmentCatalog>;
  patientApi?: PatientApi;
  detailsId?: string;
}) {
  const patientId =
    typeof appointment?.patientId === 'string' ? appointment.patientId : '';
  const [retry, setRetry] = useState(0);
  const [state, setState] = useState<{
    id: string;
    patient?: PatientProfile;
    error?: unknown;
  }>();
  useEffect(() => {
    if (!patientApi || !patientId) return;
    const c = new AbortController();
    setState({ id: patientId });
    patientApi.getById(patientId, c.signal).then(
      (patient) => {
        if (!c.signal.aborted) setState({ id: patientId, patient });
      },
      (error) => {
        if (!c.signal.aborted) setState({ id: patientId, error });
      },
    );
    return () => c.abort();
  }, [patientApi, patientId, retry]);
  const current = state?.id === patientId ? state : undefined;
  const doctor = labels.doctors.find((x) => x.id === appointment?.doctorId);
  const service = labels.services.find((x) => x.id === appointment?.serviceId);
  const department = labels.departments.find(
    (x) => x.id === (doctor?.departmentId ?? service?.departmentId),
  );
  return (
    <section
      className="state-card appointment-identity"
      aria-label="Thông tin người khám và phòng khám"
    >
      <h2>
        {current?.patient?.fullName ??
          (patientApi && patientId && !current?.error
            ? 'Đang tải người khám…'
            : 'Thông tin người khám chưa có')}
      </h2>
      {current?.patient && (
        <p>
          {formatBirthDate(current.patient.birthDate)} ·{' '}
          {sexLabel(current.patient.sex)}
          {current.patient.relation === 'SELF'
            ? ' · Bản thân'
            : current.patient.relation === 'OTHER'
              ? ' · Người thân'
              : ''}
        </p>
      )}
      {current?.error != null && (
        <ErrorPanel
          error={current.error}
          onRetry={() => setRetry((x) => x + 1)}
        />
      )}
      <dl className="detail-grid" id={detailsId}>
        <div>
          <dt>Bác sĩ phụ trách</dt>
          <dd>{doctor?.displayName ?? 'Chưa tải được tên bác sĩ'}</dd>
        </div>
        <div>
          <dt>Dịch vụ khám</dt>
          <dd>{service?.name ?? 'Chưa tải được tên dịch vụ'}</dd>
        </div>
        <div>
          <dt>Chuyên khoa</dt>
          <dd>{department?.name ?? 'Chưa có thông tin'}</dd>
        </div>
        <div>
          <dt>Phòng khám</dt>
          <dd>
            {typeof appointment?.room === 'string' && appointment.room
              ? appointment.room
              : 'Chưa được phân phòng'}
          </dd>
        </div>
      </dl>
      {labels.error != null && (
        <p className="field-hint" role="status">
          Chưa tải được đầy đủ danh mục bác sĩ và dịch vụ. Bạn có thể tải lại
          trang để cập nhật.
        </p>
      )}
    </section>
  );
}
