package postgres

import (
	"context"
	"umccare/clinical/internal/domain"
)

// Read current account, patient policy and care relationship in one statement.
// No cached permission: revocations are checked on every Patient API callback.
func (p *Probe) SummaryAccess(ctx context.Context, principal domain.Principal, patient string) (bool, error) {
	var actor, status *string
	var version *int
	var active *bool
	var allowed, missing bool
	err := p.pool.QueryRow(ctx, `SELECT u.actor_type,u.status,u.token_version,p.active,
  EXISTS(SELECT 1 FROM visits v JOIN visit_doctor_grants g ON g.visit_id=v.id
   WHERE v.patient_id=$1 AND v.doctor_user_id=$2 AND g.active)
   OR EXISTS(SELECT 1 FROM ticket_projection t WHERE t.patient_id=$1 AND t.doctor_user_id=$2 AND t.state IN ('WAITING','CALLED')),
  EXISTS(SELECT 1 FROM visits v LEFT JOIN visit_doctor_grants g ON g.visit_id=v.id
   WHERE v.patient_id=$1 AND v.doctor_user_id=$2 AND g.visit_id IS NULL)
 FROM (SELECT 1) seed
 LEFT JOIN user_access_projection u ON u.user_id=$2
 LEFT JOIN patient_access_projection p ON p.patient_id=$1`, patient, domain.ID(principal.UserID)).Scan(&actor, &status, &version, &active, &allowed, &missing)
	if err != nil {
		return false, err
	}
	if actor == nil || status == nil || version == nil {
		return false, domain.Fail("SERVICE_UNAVAILABLE", "User access projection is missing")
	}
	if *actor != principal.ActorType || *actor != "DOCTOR" || *status != "ACTIVE" || *version != principal.TokenVersion {
		return false, domain.Fail("FORBIDDEN", "Account or token is no longer authorized")
	}
	if active == nil {
		return false, domain.Fail("SERVICE_UNAVAILABLE", "Patient access projection is missing")
	}
	if !*active {
		return false, nil
	}
	if !allowed && missing {
		return false, domain.Fail("SERVICE_UNAVAILABLE", "Current visit grant is missing")
	}
	return allowed, nil
}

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
