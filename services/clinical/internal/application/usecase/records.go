package usecase

import (
	"context"
	"umccare/clinical/internal/application/ports"
	"umccare/clinical/internal/domain"
)

func (s *Service) Records(ctx context.Context, p domain.Principal, patientID string, page, limit int) (out domain.MedicalRecords, err error) {
	out.Items = []domain.MedicalRecord{}
	if !domain.ValidID(patientID) || page < 1 || page > 1000000 || limit < 1 || limit > 100 {
		return out, domain.Fail("VALIDATION_ERROR", "Invalid patient or pagination")
	}
	if p.LeaseAction != "CL-011" || !p.LeaseExpiresAt.After(s.now()) {
		return out, domain.Fail("AUTHZ_LEASE_EXPIRED", "Current CL-011 lease required")
	}
	err = s.store.Within(ctx, "", func(tx ports.ClinicalTx) error {
		access, e := recordsAccess(ctx, tx, p, domain.ID(patientID))
		if e != nil {
			return e
		}
		if !access.Active {
			return domain.Fail("NOT_FOUND", "Patient not found")
		}
		if p.ActorType == "DOCTOR" {
			guard, ok := tx.(ports.DoctorPatientRecordsAccess)
			if !ok {
				return domain.Fail("SERVICE_UNAVAILABLE", "Current doctor-patient grant unavailable")
			}
			if e := guard.AuthorizePatientHistory(ctx, domain.ID(p.UserID), domain.ID(patientID)); e != nil {
				return e
			}
		} else if access.OwnerUserID != domain.ID(p.UserID) {
			return domain.Fail("NOT_FOUND", "Patient not found")
		}
		reader, ok := tx.(ports.MedicalRecordsReader)
		if !ok {
			return domain.Fail("SERVICE_UNAVAILABLE", "Medical records reader unavailable")
		}
		e = s.readRecordsCached(ctx, tx, p, patientID, page, limit, &out, func() error {
			var readErr error
			out, readErr = reader.PatientRecords(ctx, domain.ID(patientID), page, limit)
			return readErr
		})
		if e != nil {
			return e
		}
		if !p.LeaseExpiresAt.After(s.now()) {
			return domain.Fail("AUTHZ_LEASE_EXPIRED", "Read lease expired while waiting for records")
		}
		return nil
	})
	if err != nil {
		return domain.MedicalRecords{Items: []domain.MedicalRecord{}}, err
	}
	return
}

func recordsAccess(ctx context.Context, tx ports.ClinicalTx, p domain.Principal, patientID string) (domain.PatientAccess, error) {
	if err := validateActor(p, "PATIENT", "DOCTOR"); err != nil {
		return domain.PatientAccess{}, err
	}
	if reader, ok := tx.(ports.RecordsAccessReader); ok {
		user, patient, err := reader.RecordsAccess(ctx, domain.ID(p.UserID), patientID)
		if err != nil {
			return domain.PatientAccess{}, err
		}
		if err = validateAccess(p, user); err != nil {
			return domain.PatientAccess{}, err
		}
		if patient == nil {
			return domain.PatientAccess{}, domain.Fail("SERVICE_UNAVAILABLE", "Patient access projection is missing")
		}
		return *patient, nil
	}
	if err := authorize(ctx, tx, p, "PATIENT", "DOCTOR"); err != nil {
		return domain.PatientAccess{}, err
	}
	return tx.PatientAccess(ctx, patientID)
}
