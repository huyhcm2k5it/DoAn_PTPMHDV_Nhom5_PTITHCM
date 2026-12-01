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
	if err = t.tx.QueryRow(ctx, `SELECT count(*) FROM visits WHERE patient_id=$1 AND state='SIGNED'`, patientID).Scan(&out.Total); err != nil {
		return
	}
	rows, err := t.tx.Query(ctx, `SELECT `+visitColumns+` FROM visits WHERE patient_id=$1 AND state='SIGNED' ORDER BY signed_at DESC,id LIMIT $2 OFFSET $3`, patientID, limit, (page-1)*limit)
	if err != nil {
		return out, err
	}
	var visits []domain.Visit
	for rows.Next() {
		v, e := scanVisit(rows)
		if e != nil {
			rows.Close()
			return out, e
		}
		visits = append(visits, v)
	}
	err = rows.Err()
	rows.Close()
	if err != nil {
		return out, err
	}
	// Send this page's child reads together to avoid one network round trip
	// per note, prescription and medicine on remote PostgreSQL.
	batch := &pgx.Batch{}
	for _, visit := range visits {
		batch.Queue(`SELECT id::text,visit_id::text,revision,symptoms,findings,assessment,diagnosis,author_user_id::text,saved_at FROM visit_notes WHERE visit_id=$1 AND saved_at<=$2 ORDER BY revision DESC LIMIT 1`, visit.ID, visit.SignedAt)
		batch.Queue(`SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'id',p.id,'visitId',p.visit_id,'patientId',$2::text,'state',p.state,
            'version',p.version,'revision',p.revision,'finalizedAt',p.finalized_at,
            'lines',COALESCE((SELECT jsonb_agg(jsonb_build_object(
                'medicineCode',i.medicine_code_snapshot,'nameSnapshot',i.name_snapshot,
                'doseText',i.dose_text,'quantity',i.quantity,'instruction',i.instruction)
                ORDER BY i.position,i.id) FROM prescription_items i WHERE i.prescription_id=p.id),'[]'::jsonb)
        ) ORDER BY p.revision,p.id),'[]'::jsonb) FROM prescriptions p WHERE p.visit_id=$1 AND p.state='FINAL'`, visit.ID, visit.PatientID)
		batch.Queue(`SELECT COALESCE(jsonb_agg(jsonb_build_object('orderId',order_id,'revision',revision,'publishedAt',published_at) ORDER BY published_at,order_id),'[]'::jsonb) FROM lab_terminal_projection WHERE visit_id=$1 AND state='PUBLISHED'`, visit.ID)
	}
	results := t.tx.SendBatch(ctx, batch)
	defer results.Close()
	for _, visit := range visits {
		record := domain.MedicalRecord{Visit: visit}
		if err = results.QueryRow().Scan(&record.Note.ID, &record.Note.VisitID, &record.Note.Revision, &record.Note.Symptoms, &record.Note.Findings, &record.Note.Assessment, &record.Note.Diagnosis, &record.Note.AuthorUserID, &record.Note.SavedAt); err != nil {
			return out, err
		}
		var prescriptions, refs []byte
		if err = results.QueryRow().Scan(&prescriptions); err != nil {
			return out, err
		}
		if err = json.Unmarshal(prescriptions, &record.Prescriptions); err != nil {
			return out, err
		}
		if err = results.QueryRow().Scan(&refs); err != nil {
			return out, err
		}
		if err = json.Unmarshal(refs, &record.PublishedLabResults); err != nil {
			return out, err
		}
		out.Items = append(out.Items, record)
	}
	return out, results.Close()
}
