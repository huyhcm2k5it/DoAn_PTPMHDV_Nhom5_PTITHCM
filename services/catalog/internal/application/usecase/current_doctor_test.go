package usecase

import (
	"context"
	"testing"
	"umccare/catalog/internal/application/ports"
	"umccare/catalog/internal/domain"
)

type selfReader struct {
	ports.Reader
	access   domain.Access
	lookedUp string
}

func (r *selfReader) Access(context.Context, string) (domain.Access, error) { return r.access, nil }
func (r *selfReader) CurrentDoctor(_ context.Context, id string) (*domain.Doctor, error) {
	r.lookedUp = id
	return &domain.Doctor{DisplayName: "Nguyễn Minh Đức"}, nil
}

func TestCurrentDoctorUsesVerifiedSubjectAndRejectsStaleAccess(t *testing.T) {
	p := domain.Principal{UserID: domain.NewID(), ActorType: "DOCTOR", TokenVersion: 2}
	r := &selfReader{access: domain.Access{Status: "ACTIVE", ActorType: "DOCTOR", TokenVersion: 2}}
	s := New(r, nil, nil)
	got, err := s.CurrentDoctor(context.Background(), p)
	if err != nil || got.DisplayName != "Nguyễn Minh Đức" || r.lookedUp != p.UserID {
		t.Fatalf("profile lookup failed: %v %v", got, err)
	}
	for _, tc := range []struct {
		actor, status string
		version       int
	}{
		{"PATIENT", "ACTIVE", 2}, {"STAFF", "ACTIVE", 2}, {"DOCTOR", "BLOCKED", 2}, {"DOCTOR", "ACTIVE", 3},
	} {
		p.ActorType = tc.actor
		r.access.Status, r.access.TokenVersion = tc.status, tc.version
		r.lookedUp = ""
		if _, err := s.CurrentDoctor(context.Background(), p); domain.Code(err) != "FORBIDDEN" || r.lookedUp != "" {
			t.Fatalf("unauthorized profile lookup: %+v %v", tc, err)
		}
	}
}
