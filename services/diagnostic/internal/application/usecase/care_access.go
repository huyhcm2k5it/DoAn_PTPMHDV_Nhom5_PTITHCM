package usecase

import (
	"context"
	"umccare/diagnostic/internal/application/ports"
	"umccare/diagnostic/internal/domain"
)

func (s *Service) CareAccess(ctx context.Context, p domain.Principal, patientID string) (allowed bool, err error) {
	if !domain.ValidID(patientID) {
		return false, domain.Fail("VALIDATION_ERROR", "UUID patientId required")
	}
	if !domain.ValidID(p.UserID) {
		return false, domain.Fail("UNAUTHENTICATED", "Authentication required")
	}
	if p.ActorType != "STAFF" {
		return false, domain.Fail("FORBIDDEN", "LAB staff required")
	}
	if reader, ok := s.store.(interface {
		SummaryAccess(context.Context, domain.Principal, string) (bool, error)
	}); ok {
		return reader.SummaryAccess(ctx, p, domain.ID(patientID))
	}
	err = s.store.Within(ctx, "", func(tx ports.Tx) error {
		if p.ActorType != "STAFF" {
			return domain.Fail("FORBIDDEN", "LAB staff required")
		}
		if e := authorize(ctx, tx, p, true); e != nil {
			return e
		}
		reader, ok := tx.(interface {
			HasPatientOrder(context.Context, string) (bool, error)
		})
		if !ok {
			return domain.Fail("SERVICE_UNAVAILABLE", "Patient LAB relationship unavailable")
		}
		var e error
		allowed, e = reader.HasPatientOrder(ctx, domain.ID(patientID))
		return e
	})
	if err != nil {
		return false, err
	}
	return allowed, nil
}
