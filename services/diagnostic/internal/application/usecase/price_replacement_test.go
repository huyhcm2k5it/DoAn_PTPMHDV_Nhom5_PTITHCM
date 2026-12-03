package usecase

import (
	"context"
	"encoding/json"
	"os"
	"testing"
	"time"
	"umccare/diagnostic/internal/domain"
)

func TestOwnerPriceReplacementEvents(t *testing.T) {
	path := os.Getenv("PRICE_CHANGE_EVIDENCE_FILE")
	if path == "" {
		path = "../../../../../tests/fixtures/catalog-price-replacement.json"
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var evidence struct {
		BeforeAt, ChangeAt time.Time
		OldPrice           PriceProjection
		Events             []domain.Envelope
	}
	if err = json.Unmarshal(raw, &evidence); err != nil {
		t.Fatal(err)
	}
	m := &memory{objects: map[string]json.RawMessage{}}
	s := New(m, time.Now)
	ctx := context.Background()
	m.Put(ctx, "LAB_PRICES", evidence.OldPrice.ItemID, []PriceProjection{evidence.OldPrice})
	for _, event := range evidence.Events {
		if err = s.project(ctx, m, event); err != nil {
			t.Fatal(err)
		}
	}
	p, err := priceAt(ctx, m, evidence.OldPrice.ItemID, evidence.BeforeAt)
	if err != nil || p.AmountVND != 95000 || p.PriceVersionID != evidence.OldPrice.PriceVersionID {
		t.Fatal("old LAB quote was withdrawn too early", p, err)
	}
	frozen, _ := json.Marshal(p)
	p, err = priceAt(ctx, m, evidence.OldPrice.ItemID, evidence.ChangeAt)
	if err != nil || p.AmountVND != 125000 || p.PriceVersionID == evidence.OldPrice.PriceVersionID {
		t.Fatal("LAB replacement boundary incorrect", p, err)
	}
	var history []PriceProjection
	if err = load(ctx, m, "LAB_PRICES", evidence.OldPrice.ItemID, &history); err != nil {
		t.Fatal(err)
	}
	if len(history) != 3 {
		t.Fatalf("successor history lost: %d", len(history))
	}
	if len(frozen) == 0 || evidence.OldPrice.AmountVND != 95000 {
		t.Fatal("immutable old price changed")
	}
}
