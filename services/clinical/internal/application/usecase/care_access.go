package usecase

import (
	"context"
	"umccare/clinical/internal/application/ports"
	"umccare/clinical/internal/domain"
)

// CareAccess authorizes only the minimal identity summary, never medical records.
func (s *Service) CareAccess(ctx context.Context, p domain.Principal, patientID string) (allowed bool, err error) {
	if !domain.ValidID(patientID) {
		return false, domain.Fail("VALIDATION_ERROR", "UUID patientId required")
	}
	if !domain.ValidID(p.UserID) {
		return false, domain.Fail("UNAUTHENTICATED", "Authentication required")
	}
	if p.ActorType != "DOCTOR" {
		return false, domain.Fail("FORBIDDEN", "Actor is not permitted")
	}
	if reader, ok := s.store.(interface {
		SummaryAccess(context.Context, domain.Principal, string) (bool, error)
	}); ok {
		return reader.SummaryAccess(ctx, p, domain.ID(patientID))
	}
	err = s.store.Within(ctx, "", func(tx ports.ClinicalTx) error {
		if e := authorize(ctx, tx, p, "DOCTOR"); e != nil {
			return e
		}
		patient, e := tx.PatientAccess(ctx, domain.ID(patientID))
		if e != nil {
			return e
		}
		if !patient.Active {
			return nil
		}
		reader, ok := tx.(interface {
			CanReadPatientSummary(context.Context, string, string) (bool, error)
		})
		if !ok {
			return domain.Fail("SERVICE_UNAVAILABLE", "Patient care relationship unavailable")
		}
		allowed, e = reader.CanReadPatientSummary(ctx, domain.ID(p.UserID), domain.ID(patientID))
		return e
	})
	if err != nil {
		return false, err
	}
	return allowed, nil
}
