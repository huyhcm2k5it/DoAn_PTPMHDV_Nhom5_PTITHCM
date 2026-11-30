package usecase

import (
	"context"
	"encoding/json"
	"testing"
	"time"
	"umccare/diagnostic/internal/application/ports"
	"umccare/diagnostic/internal/domain"
)

type careTx struct {
	ports.Tx
	access  domain.Access
	allowed bool
	seen    string
}

func (t *careTx) Get(_ context.Context, kind, key string) (json.RawMessage, error) {
	if kind != "access" || key != t.access.UserID {
		panic("Wrong principal")
	}
	return json.Marshal(t.access)
}
func (t *careTx) HasPatientOrder(_ context.Context, patient string) (bool, error) {
	t.seen = patient
	return t.allowed, nil
}

type careStore struct{ tx *careTx }

func (s careStore) Within(c context.Context, _ string, f func(ports.Tx) error) error { return f(s.tx) }
func TestCareAccessRequiresCurrentLABCapabilityAndPatientOrder(t *testing.T) {
	p := domain.Principal{UserID: domain.NewID(), ActorType: "STAFF", TokenVersion: 1, Capabilities: []string{"LAB_REVIEW"}}
	tx := &careTx{access: domain.Access{UserID: p.UserID, ActorType: p.ActorType, Status: "ACTIVE", TokenVersion: 1, Capabilities: p.Capabilities}, allowed: true}
	app := New(careStore{tx}, time.Now)
	patient := domain.NewID()
	if ok, e := app.CareAccess(context.Background(), p, patient); e != nil || !ok || tx.seen != patient {
		t.Fatal(ok, e)
	}
	tx.allowed = false
	if ok, e := app.CareAccess(context.Background(), p, patient); e != nil || ok {
		t.Fatal("No-order access allowed", ok, e)
	}
	tx.allowed = true
	tx.access.Capabilities = nil
	if ok, e := app.CareAccess(context.Background(), p, patient); ok || domain.Code(e) != "FORBIDDEN" {
		t.Fatal("Revoked LAB permission accepted", ok, e)
	}
}
