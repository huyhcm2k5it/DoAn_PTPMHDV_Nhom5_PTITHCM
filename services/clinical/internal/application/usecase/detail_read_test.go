package usecase

import (
	"context"
	"testing"
	"time"
	"umccare/clinical/internal/application/ports"
	"umccare/clinical/internal/domain"
)

type detailReadTx struct {
	ports.ClinicalTx
	principal domain.Principal
	visit     domain.Visit
	grantErr  error
	reads     int
}

func (tx *detailReadTx) Access(context.Context, string) (domain.Access, error) {
	return domain.Access{ActorType: tx.principal.ActorType, Status: "ACTIVE", TokenVersion: 1}, nil
}
func (tx *detailReadTx) VisitForRead(context.Context, string) (domain.Visit, error) {
	return tx.visit, nil
}
func (tx *detailReadTx) PatientAccess(context.Context, string) (domain.PatientAccess, error) {
	return domain.PatientAccess{OwnerUserID: tx.principal.UserID, Active: true}, nil
}
func (tx *detailReadTx) CheckVisitGrant(context.Context, string) error { return tx.grantErr }
func (tx *detailReadTx) VisitContents(context.Context, domain.Visit) (domain.VisitDetail, error) {
	tx.reads++
	return domain.VisitDetail{Visit: tx.visit, Notes: []domain.VisitNote{{Revision: 1}, {Revision: 2}},
		Prescriptions: []any{domain.Prescription{ID: "draft", State: "DRAFT"}, domain.Prescription{ID: "final", State: "FINAL"}, domain.Prescription{ID: "deleted", State: "DELETED"}},
		LabRequests:   []any{domain.LabRequest{RequestID: "private"}}}, nil
}

type detailReadStore struct{ tx *detailReadTx }

func (s detailReadStore) Within(ctx context.Context, _ string, fn func(ports.ClinicalTx) error) error {
	return fn(s.tx)
}

func TestBatchedDetailPreservesPatientVisibility(t *testing.T) {
	p := domain.Principal{UserID: domain.NewID(), ActorType: "PATIENT", TokenVersion: 1}
	tx := &detailReadTx{principal: p, visit: domain.Visit{ID: domain.NewID(), PatientID: domain.NewID(), State: "SIGNED"}}
	out, err := New(detailReadStore{tx}, time.Now).Detail(context.Background(), p, tx.visit.ID)
	if err != nil || len(out.Notes) != 1 || out.Notes[0].Revision != 2 || len(out.Prescriptions) != 1 || len(out.LabRequests) != 0 {
		t.Fatal(out, err)
	}
	if out.Prescriptions[0].(domain.Prescription).ID != "final" {
		t.Fatal(out)
	}
	tx.visit.State = "IN_PROGRESS"
	if _, err = New(detailReadStore{tx}, time.Now).Detail(context.Background(), p, tx.visit.ID); domain.Code(err) != "NOT_FOUND" || tx.reads != 1 {
		t.Fatal(err, tx.reads)
	}
}
func TestBatchedDetailChecksDoctorGrantBeforeReadingChildren(t *testing.T) {
	p := domain.Principal{UserID: domain.NewID(), ActorType: "DOCTOR", TokenVersion: 1}
	tx := &detailReadTx{principal: p, visit: domain.Visit{ID: domain.NewID(), DoctorUserID: p.UserID}, grantErr: domain.Fail("FORBIDDEN", "revoked")}
	app := New(detailReadStore{tx}, time.Now)
	if _, err := app.Detail(context.Background(), p, tx.visit.ID); domain.Code(err) != "FORBIDDEN" || tx.reads != 0 {
		t.Fatal(err, tx.reads)
	}
	tx.grantErr = nil
	out, err := app.Detail(context.Background(), p, tx.visit.ID)
	if err != nil || len(out.Prescriptions) != 2 || len(out.LabRequests) != 1 {
		t.Fatal(out, err)
	}
}
