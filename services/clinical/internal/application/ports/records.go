package ports

import (
	"context"
	"umccare/clinical/internal/domain"
)

type MedicalRecordsReader interface {
	PatientRecords(context.Context, string, int, int) (domain.MedicalRecords, error)
}

type DoctorPatientRecordsAccess interface {
	AuthorizePatientHistory(context.Context, string, string) error
}

type MedicalRecords interface {
	Records(context.Context, domain.Principal, string, int, int) (domain.MedicalRecords, error)
}

// RecordsAccessReader loads and locks both authorization projections in one
// database round trip. A nil patient is a missing projection, not an owner grant.
type RecordsAccessReader interface {
	RecordsAccess(context.Context, string, string) (domain.Access, *domain.PatientAccess, error)
}
