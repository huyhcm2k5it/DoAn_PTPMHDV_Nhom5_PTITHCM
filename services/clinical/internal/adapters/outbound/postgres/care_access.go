package postgres

import (
	"context"
	"umccare/clinical/internal/domain"
)

func (t clinicalTx) CanReadPatientSummary(ctx context.Context, doctor, patient string) (bool, error) {
	var allowed, missing bool
	err := t.tx.QueryRow(ctx, `SELECT
  EXISTS(SELECT 1 FROM visits v JOIN visit_doctor_grants g ON g.visit_id=v.id
   WHERE v.patient_id=$1 AND v.doctor_user_id=$2 AND g.active)
   OR EXISTS(SELECT 1 FROM ticket_projection t WHERE t.patient_id=$1 AND t.doctor_user_id=$2 AND t.state IN ('WAITING','CALLED')),
  EXISTS(SELECT 1 FROM visits v LEFT JOIN visit_doctor_grants g ON g.visit_id=v.id
   WHERE v.patient_id=$1 AND v.doctor_user_id=$2 AND g.visit_id IS NULL)`, patient, doctor).Scan(&allowed, &missing)
	if err != nil {
		return false, err
	}
	if !allowed && missing {
		return false, domain.Fail("SERVICE_UNAVAILABLE", "Current visit grant is missing")
	}
	return allowed, nil
}
