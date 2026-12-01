package usecase

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"umccare/diagnostic/internal/application/ports"
	"umccare/diagnostic/internal/domain"
)

type detailReadStore struct{ tx *detailReadTx }

func (s detailReadStore) Within(ctx context.Context, _ string, fn func(ports.Tx) error) error {
	return fn(s.tx)
}

type detailReadTx struct {
	*memory
	detail     domain.Detail
	reads      int
	grantError error
}

func (tx *detailReadTx) ReadProjection(ctx context.Context, kind, key string) (json.RawMessage, error) {
	return tx.memory.Get(ctx, kind, key)
}

func (tx *detailReadTx) ReadDetail(context.Context, string) (domain.Detail, error) {
	tx.reads++
	return tx.detail, nil
}

func (tx *detailReadTx) VerifyVisitGrant(context.Context, string, string, string, bool, time.Time) error {
	return tx.grantError
}

func TestSnapshotDetailStillChecksIdentityGrantAndResultVisibility(t *testing.T) {
	for _, actor := range []string{"DOCTOR", "STAFF"} {
		t.Run(actor, func(t *testing.T) {
			ctx := context.Background()
			user, id := domain.NewID(), domain.NewID()
			tx := &detailReadTx{memory: &memory{objects: map[string]json.RawMessage{}}, detail: domain.Detail{
				Order:   domain.Order{ID: id, VisitID: domain.NewID(), PatientID: domain.NewID()},
				Results: []domain.Result{{ID: domain.NewID(), State: "DRAFT"}, {ID: domain.NewID(), State: "PUBLISHED"}},
			}}
			caps := []string{"LAB_REVIEW"}
			access := domain.Access{UserID: user, ActorType: actor, Status: "ACTIVE", TokenVersion: 1, Capabilities: caps}
			if err := tx.Put(ctx, "access", user, access); err != nil {
				t.Fatal(err)
			}
			p := domain.Principal{UserID: user, ActorType: actor, TokenVersion: 1, Capabilities: caps}
			s := New(detailReadStore{tx}, time.Now)
			out, err := s.Detail(ctx, p, id)
			if err != nil || out.Order.ID != id || tx.reads != 1 {
				t.Fatalf("snapshot read failed: %+v %v", out, err)
			}
			if actor == "DOCTOR" {
				if len(out.Results) != 1 || out.Results[0].State != "PUBLISHED" {
					t.Fatal("doctor received unpublished results")
				}
				tx.grantError = domain.Fail("NOT_FOUND", "Revoked visit grant")
				if out, err = s.Detail(ctx, p, id); domain.Code(err) != "NOT_FOUND" || out.Order.ID != "" || len(out.Results) != 0 {
					t.Fatal("revoked grant exposed snapshot", out, err)
				}
			} else if len(out.Results) != 2 {
				t.Fatal("reviewer lost editable result")
			}
			reads := tx.reads
			access.Status = "BLOCKED"
			if err := tx.Put(ctx, "access", user, access); err != nil {
				t.Fatal(err)
			}
			if out, err = s.Detail(ctx, p, id); domain.Code(err) != "FORBIDDEN" || tx.reads != reads || out.Order.ID != "" {
				t.Fatal("revoked Identity read LAB data", out, err)
			}
		})
	}
}
