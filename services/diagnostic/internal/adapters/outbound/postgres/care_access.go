package postgres

import (
	"context"
	"encoding/json"
	"umccare/diagnostic/internal/domain"
)

// Keep authorization current while avoiding a transaction and several remote
// round trips for every name in the staff queue.
func (p *Probe) SummaryAccess(ctx context.Context, principal domain.Principal, patient string) (bool, error) {
	var raw []byte
	var allowed bool
	err := p.pool.QueryRow(ctx, `SELECT a.value,EXISTS(SELECT 1 FROM lab_orders o
 JOIN diagnostic_visit_subjects s ON s.visit_id=o.visit_id WHERE s.patient_id=$1)
 FROM (SELECT 1) seed LEFT JOIN objects a ON a.kind='access' AND a.key=$2`, patient, domain.ID(principal.UserID)).Scan(&raw, &allowed)
	if err != nil {
		return false, err
	}
	var access domain.Access
	if len(raw) == 0 || json.Unmarshal(raw, &access) != nil {
		return false, domain.Fail("SERVICE_UNAVAILABLE", "Identity projection unavailable")
	}
	if access.Status != "ACTIVE" || access.ActorType != principal.ActorType || access.TokenVersion != principal.TokenVersion {
		return false, domain.Fail("FORBIDDEN", "Access revoked")
	}
	if principal.ActorType != "STAFF" || !((domain.Has(access.Capabilities, "LAB_TECH") && domain.Has(principal.Capabilities, "LAB_TECH")) || (domain.Has(access.Capabilities, "LAB_REVIEW") && domain.Has(principal.Capabilities, "LAB_REVIEW"))) {
		return false, domain.Fail("FORBIDDEN", "LAB capability required")
	}
	return allowed, nil
}

func (t diagnosticTx) HasPatientOrder(ctx context.Context, patient string) (bool, error) {
	var allowed bool
	err := t.tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM lab_orders o
  JOIN diagnostic_visit_subjects s ON s.visit_id=o.visit_id WHERE s.patient_id=$1)`, patient).Scan(&allowed)
	return allowed, err
}
