package ports

import (
	"context"
	"time"
	"umccare/catalog/internal/domain"
)

type DoctorQuery struct {
	DepartmentID string
	Page         int
	Limit        int
}
type ServiceQuery struct {
	DepartmentID string
	At           time.Time
}
type SearchQuery struct {
	Q      string
	Status string
}
type PriceQuery struct {
	ItemType string
	ItemID   string
	Page     int
	Limit    int
}
type PriceVersions struct {
	Items []domain.PriceVersion `json:"items"`
	Total int                   `json:"total"`
}
type PriceHistoryReader interface {
	PriceHistory(context.Context, PriceQuery) (PriceVersions, error)
}
type Doctors struct {
	Items []domain.Doctor `json:"items"`
	Total int             `json:"total"`
}
type Meta struct {
	CorrelationID string
	RequestID     string
}
type Changed struct {
	MessageID     string
	CorrelationID string
	RequestID     string
	OccurredAt    time.Time
	Price         domain.Price
	Sequence      int64
	Mode          string
	EffectiveAt   time.Time
	EntityVersion int
}
type Outgoing struct {
	MessageID  string
	Exchange   string
	RoutingKey string
	Body       []byte
}
type PublisherStore interface {
	PublishPending(context.Context, func(context.Context, Outgoing) error) (bool, error)
}
type Reader interface {
	CurrentDoctor(context.Context, string) (*domain.Doctor, error)
	Departments(context.Context) ([]domain.Department, error)
	Doctors(context.Context, DoctorQuery) (Doctors, error)
	MedicalServices(context.Context, ServiceQuery) ([]domain.MedicalService, error)
	Medicines(context.Context, SearchQuery, time.Time) ([]domain.Medicine, error)
	LabTests(context.Context, SearchQuery, time.Time) ([]domain.LabTest, error)
	Access(context.Context, string) (domain.Access, error)
}

// ReadCache is deliberately payload-agnostic so the application layer owns
// cache keys, authorization order and response serialization.
type ReadCache interface {
	Generation(context.Context) (string, error)
	Get(context.Context, string) ([]byte, bool, error)
	Set(context.Context, string, []byte, time.Time) error
	BumpGeneration(context.Context) error
}

// PriceBoundaryReader lets cache TTLs stop before a price becomes active or
// expires. Readers without this optional capability still use the short TTL.
type PriceBoundaryReader interface {
	NextPriceBoundary(context.Context, time.Time) (*time.Time, error)
}
type PriceTx interface {
	AccessForShare(context.Context, string) (domain.Access, error)
	Replay(context.Context, string, string) (domain.PriceResult, string, bool, error)
	LockItem(context.Context, string, string) (bool, error)
	Overlap(context.Context, domain.PriceInput) (bool, error)
	NextRevision(context.Context, string, string) (int, error)
	InsertPrice(context.Context, domain.Price) error
	WithdrawPrice(context.Context, domain.PriceInput, string) (domain.Price, error)
	SaveReplay(context.Context, string, string, string, domain.PriceResult) error
	NextSequence(context.Context) (int64, error)
	AppendChanged(context.Context, Changed) error
}
type PriceTransactions interface {
	Within(context.Context, string, string, func(PriceTx) error) error
}
type Clock interface{ Now() time.Time }
type RealClock struct{}

func (RealClock) Now() time.Time { return time.Now().UTC() }

type Catalog interface {
	CurrentDoctor(context.Context, domain.Principal) (*domain.Doctor, error)
	PriceHistory(context.Context, domain.Principal, PriceQuery) (PriceVersions, error)
	Departments(context.Context) ([]domain.Department, error)
	Doctors(context.Context, DoctorQuery) (Doctors, error)
	MedicalServices(context.Context, ServiceQuery) ([]domain.MedicalService, error)
	Medicines(context.Context, domain.Principal, SearchQuery) ([]domain.Medicine, error)
	LabTests(context.Context, domain.Principal, SearchQuery) ([]domain.LabTest, error)
	CreatePrice(context.Context, domain.Principal, string, domain.PriceInput, Meta) (domain.PriceResult, error)
}
