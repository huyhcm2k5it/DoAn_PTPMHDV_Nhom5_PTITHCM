//go:build integration

package postgres

import (
	"context"
	"testing"
	"time"
	"umccare/clinical/internal/application/usecase"
	"umccare/clinical/internal/domain"
)

func TestSummaryAccessChecksCurrentPolicyInSingleRead(t *testing.T) {
	db := testDB(t)
	ctx := context.Background()
	seedAccess(t, db)
	ticket := seedTicket(t, db, "FIRST", "")
	// Other integration scenarios share their fixture patient. Give this policy
	// test its own subject so another scenario's grant cannot satisfy the read.
	ticket.PatientID = domain.NewID()
	if _, err := db.pool.Exec(ctx, `INSERT INTO patient_access_projection(patient_id,owner_user_id,active,policy_version) VALUES($1,$2,true,1)`, ticket.PatientID, patientUser); err != nil {
		t.Fatal(err)
	}
	if _, err := db.pool.Exec(ctx, `UPDATE ticket_projection SET patient_id=$1 WHERE ticket_id=$2`, ticket.PatientID, ticket.ID); err != nil {
		t.Fatal(err)
	}
	app := usecase.New(db, time.Now)
	actor := domain.Principal{UserID: doctorUser, ActorType: "DOCTOR", TokenVersion: 1}
	if ok, err := app.CareAccess(ctx, actor, ticket.PatientID); err != nil || !ok {
		t.Fatal(ok, err)
	}
	actor.UserID = otherDoctor
	if ok, err := app.CareAccess(ctx, actor, ticket.PatientID); err != nil || ok {
		t.Fatal(ok, err)
	}
	actor.UserID = doctorUser
	actor.TokenVersion = 2
	if ok, err := app.CareAccess(ctx, actor, ticket.PatientID); ok || domain.Code(err) != "FORBIDDEN" {
		t.Fatal(ok, err)
	}
	actor.TokenVersion = 1
	if _, err := db.pool.Exec(ctx, `UPDATE patient_access_projection SET active=false WHERE patient_id=$1`, ticket.PatientID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		db.pool.Exec(ctx, `UPDATE patient_access_projection SET active=true WHERE patient_id=$1`, ticket.PatientID)
	})
	if ok, err := app.CareAccess(ctx, actor, ticket.PatientID); err != nil || ok {
		t.Fatal(ok, err)
	}
	if ok, err := app.CareAccess(ctx, actor, domain.NewID()); ok || domain.Code(err) != "SERVICE_UNAVAILABLE" {
		t.Fatal(ok, err)
	}
}
