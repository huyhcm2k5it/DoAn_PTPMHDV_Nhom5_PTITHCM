package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"umccare/clinical/internal/domain"
)

func (t clinicalTx) VisitForRead(ctx context.Context, id string) (domain.Visit, error) {
	visit, err := scanVisit(t.tx.QueryRow(ctx, `SELECT `+visitColumns+` FROM visits WHERE id=$1 FOR SHARE`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return visit, domain.Fail("NOT_FOUND", "Visit not found")
	}
	return visit, err
}

// One child-data read keeps remote latency independent of notes, revisions and
// prescription lines. The use case still applies actor-specific visibility.
func (t clinicalTx) VisitContents(ctx context.Context, visit domain.Visit) (domain.VisitDetail, error) {
	out := domain.VisitDetail{Visit: visit, Notes: []domain.VisitNote{}, Prescriptions: []any{}, LabRequests: []any{}}
	var notes, prescriptions, requests []byte
	err := t.tx.QueryRow(ctx, `SELECT
 COALESCE((SELECT jsonb_agg(jsonb_build_object(
  'id',n.id,'visitId',n.visit_id,'revision',n.revision,'symptoms',n.symptoms,
  'findings',n.findings,'assessment',n.assessment,'diagnosis',n.diagnosis,
  'authorUserId',n.author_user_id,'savedAt',n.saved_at) ORDER BY n.revision)
  FROM visit_notes n WHERE n.visit_id=$1),'[]'::jsonb),
 COALESCE((SELECT jsonb_agg(jsonb_build_object(
  'id',p.id,'visitId',p.visit_id,'patientId',$2::text,'state',p.state,
  'version',p.version,'revision',p.revision,'finalizedAt',p.finalized_at,
  'lines',COALESCE((SELECT jsonb_agg(jsonb_build_object(
    'medicineCode',i.medicine_code_snapshot,'nameSnapshot',i.name_snapshot,
    'doseText',i.dose_text,'quantity',i.quantity,'instruction',i.instruction)
    ORDER BY i.position,i.id) FROM prescription_items i WHERE i.prescription_id=p.id),'[]'::jsonb))
  ORDER BY p.revision,p.id) FROM prescriptions p WHERE p.visit_id=$1),'[]'::jsonb),
 COALESCE((SELECT jsonb_agg(jsonb_build_object(
  'requestId',l.id,'visitId',l.visit_id,'state',l.state,'orderId',COALESCE(l.order_id::text,''),
  'reasonCode',l.reason_code,'sourceVersion',l.source_version,'tests',l.test_snapshot)
  ORDER BY l.id) FROM lab_requests l WHERE l.visit_id=$1),'[]'::jsonb)`, visit.ID, visit.PatientID).Scan(&notes, &prescriptions, &requests)
	if err != nil {
		return out, err
	}
	var rx []domain.Prescription
	var labs []domain.LabRequest
	if err = json.Unmarshal(notes, &out.Notes); err != nil {
		return out, err
	}
	if err = json.Unmarshal(prescriptions, &rx); err != nil {
		return out, err
	}
	if err = json.Unmarshal(requests, &labs); err != nil {
		return out, err
	}
	for _, p := range rx {
		out.Prescriptions = append(out.Prescriptions, p)
	}
	for _, l := range labs {
		out.LabRequests = append(out.LabRequests, l)
	}
	return out, nil
}
