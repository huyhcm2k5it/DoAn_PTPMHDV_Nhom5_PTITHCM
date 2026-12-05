package postgres

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/jackc/pgx/v5"
	"umccare/clinical/internal/domain"
)

// A current, unrevoked care relationship permits signed history reads. A
// historical signed visit alone never grants access to the whole patient file.
func (t clinicalTx) AuthorizePatientHistory(ctx context.Context, doctor, patient string) error {
	var visit string
	err := t.tx.QueryRow(ctx, `SELECT v.id::text FROM visits v
		JOIN visit_doctor_grants g ON g.visit_id=v.id
		WHERE v.patient_id=$1 AND v.doctor_user_id=$2 AND v.state<>'SIGNED' AND g.active
		ORDER BY v.id LIMIT 1 FOR SHARE OF v,g`, patient, doctor).Scan(&visit)
	if err == nil {
		return nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	var missing bool
	err = t.tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM visits v
		LEFT JOIN visit_doctor_grants g ON g.visit_id=v.id
		WHERE v.patient_id=$1 AND v.doctor_user_id=$2 AND v.state<>'SIGNED' AND g.visit_id IS NULL)`, patient, doctor).Scan(&missing)
	if err != nil {
		return err
	}
	if missing {
		return domain.Fail("SERVICE_UNAVAILABLE", "Current visit grant is missing")
	}
	return domain.Fail("NOT_FOUND", "Patient records not found")
}

func (t clinicalTx) PatientRecords(ctx context.Context, patientID string, page, limit int) (out domain.MedicalRecords, err error) {
	out.Items = []domain.MedicalRecord{}
	// Count, page and children share one snapshot and one remote round trip.
	var raw []byte
	err = t.tx.QueryRow(ctx, `WITH eligible AS MATERIALIZED (
		SELECT * FROM visits WHERE patient_id=$1 AND state='SIGNED'
	), page AS (
		SELECT * FROM eligible ORDER BY signed_at DESC,id LIMIT $2 OFFSET $3
	)
	SELECT jsonb_build_object('total',(SELECT count(*) FROM eligible),'items',COALESCE((
		SELECT jsonb_agg(jsonb_build_object(
			'visit',jsonb_build_object(
				'id',v.id,'appointmentId',v.appointment_id,'patientId',v.patient_id,
				'doctorUserId',v.doctor_user_id,'departmentId',v.department_id,'claimId',v.claim_id,
				'state',v.state,'version',v.version,'returnRound',v.return_round,
				'startedAt',v.started_at,'signedAt',v.signed_at
			),
			'note',(SELECT jsonb_build_object(
				'id',n.id,'visitId',n.visit_id,'revision',n.revision,'symptoms',n.symptoms,
				'findings',n.findings,'assessment',n.assessment,'diagnosis',n.diagnosis,
				'authorUserId',n.author_user_id,'savedAt',n.saved_at
			) FROM visit_notes n WHERE n.visit_id=v.id AND n.saved_at<=v.signed_at
			ORDER BY n.revision DESC LIMIT 1),
			'prescriptions',COALESCE((SELECT jsonb_agg(jsonb_build_object(
				'id',p.id,'visitId',p.visit_id,'patientId',v.patient_id,'state',p.state,
				'version',p.version,'revision',p.revision,'finalizedAt',p.finalized_at,
				'lines',COALESCE((SELECT jsonb_agg(jsonb_build_object(
					'medicineCode',i.medicine_code_snapshot,'nameSnapshot',i.name_snapshot,
					'doseText',i.dose_text,'quantity',i.quantity,'instruction',i.instruction)
					ORDER BY i.position,i.id) FROM prescription_items i WHERE i.prescription_id=p.id),'[]'::jsonb)
			) ORDER BY p.revision,p.id) FROM prescriptions p WHERE p.visit_id=v.id AND p.state='FINAL'),'[]'::jsonb),
			'publishedLabResults',COALESCE((SELECT jsonb_agg(jsonb_build_object(
				'orderId',order_id,'revision',revision,'publishedAt',published_at
			) ORDER BY published_at,order_id) FROM lab_terminal_projection WHERE visit_id=v.id AND state='PUBLISHED'),'[]'::jsonb)
		) ORDER BY v.signed_at DESC,v.id) FROM page v),'[]'::jsonb))`, patientID, limit, (page-1)*limit).Scan(&raw)
	if err != nil {
		return out, err
	}
	if err = json.Unmarshal(raw, &out); err != nil {
		return domain.MedicalRecords{Items: []domain.MedicalRecord{}}, err
	}
	for _, record := range out.Items {
		if record.Note.ID == "" {
			return domain.MedicalRecords{Items: []domain.MedicalRecord{}}, domain.Fail("SERVICE_UNAVAILABLE", "Signed visit note unavailable")
		}
	}
	return out, nil
}

// Keep the same FOR SHARE locks as Access/PatientAccess while avoiding two
// sequential network waits to the online database. Missing rows stay explicit.
func (t clinicalTx) RecordsAccess(ctx context.Context, userID, patientID string) (user domain.Access, patient *domain.PatientAccess, err error) {
	var userRaw, patientRaw []byte
	err = t.tx.QueryRow(ctx, `WITH a AS MATERIALIZED (
        SELECT user_id::text AS "UserID",actor_type AS "ActorType",status AS "Status",token_version AS "TokenVersion"
        FROM user_access_projection WHERE user_id=$1 FOR SHARE
    ), p AS MATERIALIZED (
        SELECT patient_id::text AS "PatientID",owner_user_id::text AS "OwnerUserID",active AS "Active",policy_version AS "PolicyVersion"
        FROM patient_access_projection WHERE patient_id=$2 FOR SHARE
    ) SELECT (SELECT row_to_json(a) FROM a),(SELECT row_to_json(p) FROM p)`, userID, patientID).Scan(&userRaw, &patientRaw)
	if err != nil {
		return
	}
	if len(userRaw) == 0 {
		err = domain.Fail("SERVICE_UNAVAILABLE", "User access projection is missing")
		return
	}
	if err = json.Unmarshal(userRaw, &user); err != nil {
		return
	}
	if len(patientRaw) > 0 {
		patient = &domain.PatientAccess{}
		err = json.Unmarshal(patientRaw, patient)
	}
	return
}
