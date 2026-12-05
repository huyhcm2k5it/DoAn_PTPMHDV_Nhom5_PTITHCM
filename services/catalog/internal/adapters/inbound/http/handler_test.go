package httpadapter

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"umccare/catalog/internal/application/ports"
	"umccare/catalog/internal/domain"
)

type fakeCatalog struct{ ports.Catalog }

func (fakeCatalog) Departments(context.Context) ([]domain.Department, error) {
	return []domain.Department{}, nil
}
func (fakeCatalog) Doctors(context.Context, ports.DoctorQuery) (ports.Doctors, error) {
	return ports.Doctors{}, domain.Fail("VALIDATION_ERROR", "bad filter")
}
func (fakeCatalog) CreatePrice(context.Context, domain.Principal, string, domain.PriceInput, ports.Meta) (domain.PriceResult, error) {
	panic("invalid request reached usecase")
}
func TestPublicHealthAndErrors(t *testing.T) {
	server := New(Config{Name: "catalog", Ready: func(context.Context) error { return errors.New("secret connection string") }}, fakeCatalog{}, nil)
	for _, tc := range []struct {
		path   string
		status int
		code   string
	}{{"/health/live", 200, ""}, {"/health/ready", 503, "SERVICE_UNAVAILABLE"}, {"/api/v1/departments", 200, ""}, {"/api/v1/doctors?page=bad", 400, "VALIDATION_ERROR"}, {"/api/v1/doctors?page=0", 400, "VALIDATION_ERROR"}, {"/api/v1/prices", 401, "UNAUTHENTICATED"}, {"/unknown", 404, "NOT_FOUND"}} {
		t.Run(tc.path, func(t *testing.T) {
			w := httptest.NewRecorder()
			req := httptest.NewRequest(http.MethodGet, tc.path, nil)
			req.Header.Set("X-Correlation-ID", "invalid value with spaces")
			server.ServeHTTP(w, req)
			if w.Code != tc.status {
				t.Fatalf("status=%d %s", w.Code, w.Body.String())
			}
			if strings.Contains(w.Body.String(), "secret") {
				t.Fatal("dependency error leaked")
			}
			var data map[string]any
			if e := json.Unmarshal(w.Body.Bytes(), &data); e != nil {
				t.Fatal(e)
			}
			if tc.code != "" && data["error"].(map[string]any)["code"] != tc.code {
				t.Fatal(data)
			}
			if w.Header().Get("X-Correlation-ID") == "invalid value with spaces" {
				t.Fatal("unsafe correlation ID echoed")
			}
		})
	}
}
func TestProtectedRoutesFailClosed(t *testing.T) {
	e := New(Config{Name: "catalog", Ready: func(context.Context) error { return nil }}, fakeCatalog{}, nil)
	for _, path := range []string{"/api/v1/catalog/medicines", "/api/v1/catalog/lab-tests", "/api/v1/catalog/me"} {
		w := httptest.NewRecorder()
		e.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
		if w.Code != 401 {
			t.Fatalf("%s status %d", path, w.Code)
		}
	}
	w := httptest.NewRecorder()
	req := httptest.NewRequest("POST", "/api/v1/prices", strings.NewReader(`{"amountVnd":1}`))
	req.Header.Set("Content-Type", "application/json")
	e.ServeHTTP(w, req)
	if w.Code != 401 {
		t.Fatal(w.Code)
	}
}

type authFixture struct{}

type replacementCapture struct {
	ports.Catalog
	input domain.PriceInput
}

func (c *replacementCapture) CreatePrice(_ context.Context, _ domain.Principal, _ string, input domain.PriceInput, _ ports.Meta) (domain.PriceResult, error) {
	c.input = input
	return domain.PriceResult{PriceVersionID: domain.NewID(), Revision: 2, EffectiveFrom: input.EffectiveFrom}, nil
}
func TestReplacementHTTPContract(t *testing.T) {
	source := domain.NewID()
	base := `{"itemType":"LAB","itemId":"` + domain.NewID() + `","amountVnd":125000,"effectiveFrom":"2030-01-01T00:00:00Z","replacesPriceVersionId":`
	for _, tc := range []struct {
		tail   string
		status int
	}{{`"` + source + `"}`, 201}, {`null}`, 400}, {`""}`, 400}, {`"` + source + `","effectiveTo":null}`, 400}} {
		capture := &replacementCapture{}
		server := New(Config{Name: "catalog"}, capture, authFixture{})
		request := httptest.NewRequest("POST", "/api/v1/prices", strings.NewReader(base+tc.tail))
		request.Header.Set("Content-Type", "application/json")
		request.Header.Set("Authorization", "Bearer fixture")
		response := httptest.NewRecorder()
		server.ServeHTTP(response, request)
		if response.Code != tc.status {
			t.Fatalf("%s: status=%d body=%s", tc.tail, response.Code, response.Body.String())
		}
		if tc.status == 201 && (capture.input.ReplacesPriceVersionID != source || capture.input.EffectiveTo != nil) {
			t.Fatal("replacement request lost intent")
		}
	}
}

func (authFixture) Authenticate(_ context.Context, _, _ string, _ bool) (domain.Principal, error) {
	return domain.Principal{UserID: "test"}, nil
}
func TestStrictJSONRejectsUnknownAndFractionalAmount(t *testing.T) {
	e := New(Config{Name: "catalog"}, fakeCatalog{}, authFixture{})
	for _, body := range []string{`{"amountVnd":1.5}`, `{"amountVnd":1,"actorType":"STAFF"}`, `{} {}`} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("POST", "/api/v1/prices", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Authorization", "Bearer fixture")
		e.ServeHTTP(w, r)
		if w.Code != 400 {
			t.Fatalf("body=%s status=%d %s", body, w.Code, w.Body.String())
		}
	}
}

type selfCatalog struct{ ports.Catalog }

func (selfCatalog) CurrentDoctor(_ context.Context, p domain.Principal) (*domain.Doctor, error) {
	if p.UserID != "test" {
		panic("unverified profile subject")
	}
	return &domain.Doctor{ID: "catalog-doctor", DisplayName: "Nguyễn Minh Đức", Status: "ACTIVE"}, nil
}
func TestCurrentDoctorEndpointUsesBearerSubject(t *testing.T) {
	server := New(Config{Name: "catalog"}, selfCatalog{}, authFixture{})
	req := httptest.NewRequest("GET", "/api/v1/catalog/me?userId=another-account", nil)
	req.Header.Set("Authorization", "Bearer fixture")
	w := httptest.NewRecorder()
	server.ServeHTTP(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "Nguyễn Minh Đức") || strings.Contains(w.Body.String(), "identityUserId") || w.Header().Get("Cache-Control") != "no-store" {
		t.Fatalf("invalid self response: %d %s", w.Code, w.Body.String())
	}
}
