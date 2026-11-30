package postgres

import "context"

func (t diagnosticTx) HasPatientOrder(ctx context.Context, patient string) (bool, error) {
	var allowed bool
	err := t.tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM lab_orders o
  JOIN diagnostic_visit_subjects s ON s.visit_id=o.visit_id WHERE s.patient_id=$1)`, patient).Scan(&allowed)
	return allowed, err
}
