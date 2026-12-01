//go:build integration

package postgres

import (
	"context"
	"testing"
	"umccare/diagnostic/internal/application/ports"
	"umccare/diagnostic/internal/domain"
)

func TestSummaryAccessChecksCurrentLABCapabilityAndRelationship(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	app, in, actor := setup(t, db)
	createOrder(t, db, app, in)
	if ok, err := app.CareAccess(ctx, actor, in.PatientID); err != nil || !ok {
		t.Fatal(ok, err)
	}
	if ok, err := app.CareAccess(ctx, actor, domain.NewID()); err != nil || ok {
		t.Fatal(ok, err)
	}
	actor.TokenVersion++
	if ok, err := app.CareAccess(ctx, actor, in.PatientID); ok || domain.Code(err) != "FORBIDDEN" {
		t.Fatal(ok, err)
	}
	actor.TokenVersion--
	err := db.Within(ctx, "", func(tx ports.Tx) error {
		return tx.Put(ctx, "access", actor.UserID, domain.Access{UserID: actor.UserID, ActorType: "STAFF", Status: "ACTIVE", TokenVersion: 1})
	})
	if err != nil {
		t.Fatal(err)
	}
	if ok, err := app.CareAccess(ctx, actor, in.PatientID); ok || domain.Code(err) != "FORBIDDEN" {
		t.Fatal(ok, err)
	}
	actor.UserID = domain.NewID()
	if ok, err := app.CareAccess(ctx, actor, in.PatientID); ok || domain.Code(err) != "SERVICE_UNAVAILABLE" {
		t.Fatal(ok, err)
	}
}
