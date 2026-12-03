//go:build integration

package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"testing"
	"time"
	"umccare/diagnostic/internal/application/ports"
)

func TestReplacementOwnerSnapshotRecovery(t *testing.T) {
	path := os.Getenv("PRICE_CHANGE_EVIDENCE_FILE")
	if path == "" {
		path = "../../../../../../tests/fixtures/catalog-price-replacement.json"
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var evidence struct {
		Snapshot CatalogSnapshotImport
		OldPrice catalogPriceSnapshot
		ChangeAt time.Time
	}
	if err = json.Unmarshal(raw, &evidence); err != nil {
		t.Fatal(err)
	}
	db := testDB(t)
	ctx := context.Background()
	if err = db.ImportCatalogSnapshot(ctx, evidence.Snapshot); err != nil {
		t.Fatal(err)
	}
	if err = db.ImportCatalogSnapshot(ctx, evidence.Snapshot); err != nil {
		t.Fatal("recovery is not idempotent", err)
	}
	// Both the original immutable price and its withdrawal must survive bootstrap.
	if err = db.Within(ctx, "diagnostic:business", func(tx ports.Tx) error {
		raw, e := tx.Get(ctx, "LAB_PRICES", evidence.OldPrice.ItemID)
		if e != nil {
			return e
		}
		var history []catalogPriceSnapshot
		if e = json.Unmarshal(raw, &history); e != nil {
			return e
		}
		found := false
		for _, p := range history {
			if p.PriceVersionID == evidence.OldPrice.PriceVersionID {
				found = p.AmountVND == 95000 && p.EffectiveTo == nil
			}
		}
		if !found {
			return fmt.Errorf("original LAB price was lost or rewritten")
		}
		raw, e = tx.Get(ctx, "price_withdrawals", evidence.OldPrice.PriceVersionID)
		if e != nil {
			return e
		}
		var at time.Time
		if e = json.Unmarshal(raw, &at); e != nil {
			return e
		}
		if !at.Equal(evidence.ChangeAt) {
			return fmt.Errorf("withdrawal boundary lost during recovery")
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}
