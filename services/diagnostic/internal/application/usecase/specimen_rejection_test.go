package usecase

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"umccare/diagnostic/internal/application/ports"
	"umccare/diagnostic/internal/domain"
)

type specimenStore struct{ *memory }

func (s specimenStore) Within(ctx context.Context, _ string, fn func(ports.Tx) error) error {
	return fn(s)
}
func (specimenStore) Orders(context.Context) ([]domain.Order, error) {
	panic("specimen rejection must not scan or lock unrelated orders")
}

func TestSpecimenRejectionTargetsOwnerAndPreservesGuards(t *testing.T) {
	for _, tc := range []struct {
		name   string
		change func(*memory, *domain.RejectInput)
		code   string
	}{
		{name: "latest collected specimen"},
		{name: "stale version", change: func(_ *memory, in *domain.RejectInput) { in.ExpectedVersion++ }, code: "SPECIMEN_ALREADY_PROCESSED"},
		{name: "already has result", change: func(m *memory, _ *domain.RejectInput) {
			m.Put(context.Background(), "result-order", m.orders[0].ID, domain.NewID())
		}, code: "SPECIMEN_ALREADY_PROCESSED"},
		{name: "newer specimen exists", change: func(m *memory, _ *domain.RejectInput) {
			m.orders[0].Specimens = append(m.orders[0].Specimens, domain.Specimen{ID: domain.NewID(), State: "COLLECTED", Version: 1})
		}, code: "SPECIMEN_ALREADY_PROCESSED"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := context.Background()
			m := &memory{objects: map[string]json.RawMessage{}}
			p := domain.Principal{UserID: domain.NewID(), ActorType: "STAFF", TokenVersion: 1, Capabilities: []string{"LAB_TECH"}}
			m.Put(ctx, "access", p.UserID, domain.Access{UserID: p.UserID, ActorType: p.ActorType, Status: "ACTIVE", TokenVersion: 1, Capabilities: p.Capabilities})
			sp := domain.Specimen{ID: domain.NewID(), State: "COLLECTED", Version: 1}
			m.orders = []domain.Order{{ID: domain.NewID(), State: "SPECIMEN_COLLECTED", Version: 3, Specimens: []domain.Specimen{sp}}, {ID: domain.NewID(), State: "PAID", Version: 7}}
			in := domain.RejectInput{ReasonCode: "Insufficient sample volume", ExpectedVersion: 1}
			if tc.change != nil {
				tc.change(m, &in)
			}
			s := New(specimenStore{m}, time.Now)
			key := domain.NewID()
			out, err := s.Reject(ctx, p, sp.ID, key, in)
			if domain.Code(err) != tc.code {
				t.Fatalf("got %v, want %s", err, tc.code)
			}
			if m.orders[1].State != "PAID" || m.orders[1].Version != 7 {
				t.Fatal("unrelated order changed")
			}
			if tc.code == "" {
				if out.State != "REJECTED" || out.ReasonCode != in.ReasonCode || out.Version != 2 || m.orders[0].State != "SPECIMEN_REJECTED" {
					t.Fatalf("invalid rejection: %+v", out)
				}
				replayed, err := s.Reject(ctx, p, sp.ID, key, in)
				if err != nil || replayed.Version != out.Version {
					t.Fatalf("same intent replay failed: %+v %v", replayed, err)
				}
			}
		})
	}
}
