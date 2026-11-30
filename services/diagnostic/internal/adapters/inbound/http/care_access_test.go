package httpadapter

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"testing"
	"umccare/diagnostic/internal/application/ports"
	"umccare/diagnostic/internal/domain"
)

type careEndpoint struct {
	ports.Diagnostic
	allowed       bool
	err           error
	patient, user string
}

func (a *careEndpoint) CareAccess(_ context.Context, p domain.Principal, id string) (bool, error) {
	a.patient = id
	a.user = p.UserID
	return a.allowed, a.err
}

type careAuth struct{ user string }

func (a careAuth) Authenticate(_ context.Context, token string) (domain.Principal, error) {
	if token != "valid" {
		return domain.Principal{}, domain.Fail("UNAUTHENTICATED", "Invalid token")
	}
	return domain.Principal{UserID: a.user, ActorType: "DOCTOR"}, nil
}
func TestPrivateCareEndpointRequiresBearerAndReturnsOnlyDecision(t *testing.T) {
	patient, user := domain.NewID(), domain.NewID()
	app := &careEndpoint{allowed: true}
	server := New(nil, Options{App: app, Auth: careAuth{user}})
	for _, tt := range []struct {
		token   string
		status  int
		allowed bool
	}{{"", 401, false}, {"expired", 401, false}, {"valid", 200, true}} {
		req := httptest.NewRequest("GET", "/internal/patients/"+patient+"/care-access", nil)
		if tt.token != "" {
			req.Header.Set("Authorization", "Bearer "+tt.token)
		}
		w := httptest.NewRecorder()
		server.ServeHTTP(w, req)
		if w.Code != tt.status {
			t.Fatal(w.Code, w.Body.String())
		}
		if tt.status == 200 {
			var body struct {
				Data map[string]bool `json:"data"`
			}
			if json.Unmarshal(w.Body.Bytes(), &body) != nil || len(body.Data) != 1 || body.Data["allowed"] != tt.allowed || app.patient != patient || app.user != user {
				t.Fatal(w.Body.String())
			}
		}
	}
	app.allowed = false
	req := httptest.NewRequest("GET", "/internal/patients/"+patient+"/care-access", nil)
	req.Header.Set("Authorization", "Bearer valid")
	w := httptest.NewRecorder()
	server.ServeHTTP(w, req)
	if w.Code != 200 || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatal(w.Code, w.Header())
	}
	app.err = domain.Fail("SERVICE_UNAVAILABLE", "database unavailable")
	w = httptest.NewRecorder()
	server.ServeHTTP(w, req)
	if w.Code != 503 {
		t.Fatal(w.Code, w.Body.String())
	}
}
