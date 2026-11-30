package usecase

import (
	"context"
	"testing"
	"time"
	"umccare/clinical/internal/application/ports"
	"umccare/clinical/internal/domain"
)

type careTx struct {
	ports.ClinicalTx
	principal domain.Principal
	allowed   bool
	seen      string
}

func (t *careTx) Access(context.Context, string) (domain.Access, error) {
	return domain.Access{ActorType: "DOCTOR", Status: "ACTIVE", TokenVersion: t.principal.TokenVersion}, nil
}
func (t *careTx) PatientAccess(_ context.Context, id string) (domain.PatientAccess, error) {
	return domain.PatientAccess{PatientID: id, Active: true}, nil
}
func (t *careTx) CanReadPatientSummary(_ context.Context, doctor, patient string) (bool, error) {
	if doctor != t.principal.UserID {
		panic("Wrong authenticated principal")
	}
	t.seen = patient
	return t.allowed, nil
}

type careStore struct{ tx *careTx }

func (s careStore) Within(c context.Context, _ string, f func(ports.ClinicalTx) error) error {
	return f(s.tx)
}
func TestCareAccessChecksExactPatientAndRevocationEveryRead(t *testing.T) {
	p := domain.Principal{UserID: domain.NewID(), ActorType: "DOCTOR", TokenVersion: 1}
	tx := &careTx{principal: p, allowed: true}
	app := New(careStore{tx}, time.Now)
	patient := domain.NewID()
	ok, e := app.CareAccess(context.Background(), p, patient)
	if e != nil || !ok || tx.seen != patient {
		t.Fatal(ok, e, tx.seen)
	}
	tx.allowed = false
	ok, e = app.CareAccess(context.Background(), p, patient)
	if e != nil || ok {
		t.Fatal("Revoked care access reused", ok, e)
	}
	p.TokenVersion = 2
	if ok, e = app.CareAccess(context.Background(), p, patient); ok || domain.Code(e) != "FORBIDDEN" {
		t.Fatal("Revoked token accepted", ok, e)
	}
	p.ActorType = "PATIENT"
	if ok, e = app.CareAccess(context.Background(), p, patient); ok || domain.Code(e) != "FORBIDDEN" {
		t.Fatal("Patient used doctor evidence", ok, e)
	}
}
