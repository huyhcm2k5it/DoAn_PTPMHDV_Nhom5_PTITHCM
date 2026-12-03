//go:build integration

package postgres

import (
	"context"
	"encoding/json"
	"os"
	"testing"
)

func TestReplacementOwnerSnapshotCompatibility(t *testing.T) {
	path := os.Getenv("PRICE_CHANGE_EVIDENCE_FILE")
	if path == "" {
		path = "../../../../../../tests/fixtures/catalog-price-replacement.json"
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var evidence struct{ Snapshot CatalogSnapshotImport }
	if err = json.Unmarshal(raw, &evidence); err != nil {
		t.Fatal(err)
	}
	db := testDB(t)
	if err = db.ImportCatalogSnapshot(context.Background(), evidence.Snapshot); err != nil {
		t.Fatal("Catalog withdrawal export no longer imports in Clinical", err)
	}
}
