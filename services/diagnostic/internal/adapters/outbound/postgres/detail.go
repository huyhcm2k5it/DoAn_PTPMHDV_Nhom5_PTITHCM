package postgres

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"umccare/diagnostic/internal/domain"
)

func (t diagnosticTx) ReadProjection(ctx context.Context, kind, key string) (json.RawMessage, error) {
	var raw []byte
	err := t.tx.QueryRow(ctx, `SELECT value FROM objects WHERE kind=$1 AND key=$2 FOR SHARE`, kind, key).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, domain.Fail("NOT_FOUND", "Record not found")
	}
	return raw, err
}

// ReadDetail uses one statement snapshot for the order, specimens and result.
// Read-only polling must not lock the same rows used for collection and review.
func (t diagnosticTx) ReadDetail(ctx context.Context, id string) (out domain.Detail, err error) {
	var raw []byte
	err = t.tx.QueryRow(ctx, `SELECT jsonb_build_object(
		'order',jsonb_build_object(
			'id',o.id,'requestId',o.clinical_request_id,'visitId',o.visit_id,
			'patientId',subject.patient_id,'doctorId',COALESCE(o.doctor_id::text,''),
			'state',o.state,'version',o.version,'sourceRevision',o.source_revision,
			'chargeId',COALESCE(o.charge_id::text,''),'chargeState',o.charge_state,
			'amountVnd',o.amount_vnd,'snapshotHash',o.amount_hash,'linesSnapshot',o.price_snapshot,
			'tests',o.test_snapshot,'refundStatus',o.refund_status,'createdAt',o.created_at
		),
		'cancellationId',CASE WHEN o.state='CANCELLED' THEN COALESCE(c.value->>'cancellationId','') ELSE '' END,
		'specimens',COALESCE((
			SELECT jsonb_agg(jsonb_build_object(
				'id',s.id,'orderId',s.order_id,'state',s.state,'sequence',s.sequence,
				'barcode',s.barcode,'version',s.version,'collectedBy',s.collected_by,
				'collectedAt',s.collected_at,'reasonCode',COALESCE(s.reject_reason,'')
			) ORDER BY s.sequence,s.id) FROM specimens s WHERE s.order_id=o.id
		),'[]'::jsonb),
		'results',CASE WHEN r.id IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(jsonb_build_object(
			'id',r.id,'orderId',r.order_id,'specimenId',r.specimen_id,
			'revision',r.revision,'state',r.state,'enteredBy',r.entered_by,
			'submittedAt',r.submitted_at,'publishedAt',r.published_at,'version',r.version,
			'reworkReason',CASE WHEN r.state='REWORK' THEN COALESCE((
				SELECT reason FROM reviews WHERE result_id=r.id AND decision='REWORK'
				ORDER BY reviewed_at DESC,id DESC LIMIT 1
			),'') ELSE '' END,
			'items',COALESCE((
				SELECT jsonb_agg(jsonb_build_object(
					'id',i.id,'testCode',i.test_code,'valueText',i.value_text,'flag',COALESCE(i.flag,''),
					'testName',COALESCE(snapshot.value->>'name',''),
					'unit',COALESCE(snapshot.value->>'unit',''),
					'referenceRange',COALESCE(snapshot.value->>'referenceRange','')
				) ORDER BY i.position) FROM result_items i
				LEFT JOIN LATERAL jsonb_array_elements(o.test_snapshot) AS snapshot(value)
					ON snapshot.value->>'code'=i.test_code
				WHERE i.result_id=r.id
			),'[]'::jsonb)
		)) END
	) FROM lab_orders o
	JOIN diagnostic_visit_subjects subject ON subject.visit_id=o.visit_id
	LEFT JOIN results r ON r.order_id=o.id
	LEFT JOIN objects c ON c.kind='cancellation' AND c.key=o.id::text
	WHERE o.id=$1`, id).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return out, domain.Fail("NOT_FOUND", "Order not found")
	}
	if err != nil {
		return out, err
	}
	if err = json.Unmarshal(raw, &out); err != nil {
		return domain.Detail{}, err
	}
	if out.Order.State == "CANCELLED" && !domain.ValidID(out.CancellationID) {
		return domain.Detail{}, domain.Fail("SERVICE_UNAVAILABLE", "Cancellation evidence unavailable")
	}
	return out, nil
}
