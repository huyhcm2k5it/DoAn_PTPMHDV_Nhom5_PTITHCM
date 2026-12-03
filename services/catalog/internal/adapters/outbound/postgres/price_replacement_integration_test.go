//go:build integration

package postgres

import (
	"context"
	"encoding/json"
	"github.com/jackc/pgx/v5"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
	"umccare/catalog/internal/application/ports"
	"umccare/catalog/internal/application/usecase"
	"umccare/catalog/internal/domain"
)

func TestPriceReplacementAtomicHistoryAndRace(t *testing.T) {
	ctx := context.Background()
	dsn, err := url.Parse(os.Getenv("TEST_DATABASE_URL"))
	if err != nil || !strings.HasPrefix(dsn.Path, "/umc_huy_test") {
		t.Fatal("isolated test database required")
	}
	admin, err := New(ctx, dsn.String())
	if err != nil {
		t.Fatal(err)
	}
	defer admin.Close()
	schema := pgx.Identifier{"price_replacement_" + strings.ReplaceAll(domain.NewID(), "-", "")}.Sanitize()
	if _, err = admin.pool.Exec(ctx, "CREATE SCHEMA "+schema); err != nil {
		t.Fatal(err)
	}
	defer admin.pool.Exec(ctx, "DROP SCHEMA "+schema+" CASCADE")
	q := dsn.Query()
	q.Set("search_path", strings.Trim(schema, "\"")+",public")
	dsn.RawQuery = q.Encode()
	db, err := New(ctx, dsn.String())
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if err = db.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	if err = db.Seed(ctx); err != nil {
		t.Fatal(err)
	}
	now := time.Now().UTC().Truncate(time.Second)
	at := now.Add(10 * time.Minute)
	actor := domain.Principal{UserID: "00000000-0000-4000-8000-000000000901", ActorType: "STAFF", Capabilities: []string{"ADMIN"}, TokenVersion: 1, LeaseAction: "CA-004", LeaseExpiresAt: now.Add(time.Hour)}
	app := usecase.New(db, db, ports.RealClock{})
	for _, typ := range []string{"EXAM", "LAB", "MEDICINE"} {
		t.Run(typ, func(t *testing.T) {
			item, oldID := domain.NewID(), domain.NewID()
			switch typ {
			case "EXAM":
				_, err = db.pool.Exec(ctx, `INSERT INTO medical_services(id,department_id,code,name,status) SELECT $1::uuid,id,$1::text,'Replacement test','ACTIVE' FROM departments LIMIT 1`, item)
			case "LAB":
				_, err = db.pool.Exec(ctx, `INSERT INTO lab_tests(id,code,name,specimen_type,revision,status) VALUES($1::uuid,$1::text,'Replacement test','Blood',1,'ACTIVE')`, item)
			case "MEDICINE":
				_, err = db.pool.Exec(ctx, `INSERT INTO medicines(id,code,name,unit,status) VALUES($1::uuid,$1::text,'Replacement test','unit','ACTIVE')`, item)
			}
			if err != nil {
				t.Fatal(err)
			}
			old := domain.Price{PriceVersionID: oldID, Revision: 1, PriceInput: domain.PriceInput{ItemType: typ, ItemID: item, AmountVND: 95000, EffectiveFrom: now.Add(-time.Hour)}}
			if _, err = db.pool.Exec(ctx, `INSERT INTO price_versions(id,item_type,item_id,revision,amount_vnd,effective_from,created_by) VALUES($1,$2,$3,1,95000,$4,$5)`, oldID, typ, item, old.EffectiveFrom, actor.UserID); err != nil {
				t.Fatal(err)
			}
			input := domain.PriceInput{ItemType: typ, ItemID: item, AmountVND: 125000, EffectiveFrom: at, ReplacesPriceVersionID: oldID}
			// A failure after closing the source must roll back its withdrawal too.
			_, err = db.pool.Exec(ctx, `ALTER TABLE outbox ADD CONSTRAINT reject_price_change CHECK(false) NOT VALID`)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = app.CreatePrice(ctx, actor, domain.NewID(), input, ports.Meta{}); err == nil {
				t.Fatal("missing rollback on outbox failure")
			}
			_, err = db.pool.Exec(ctx, `ALTER TABLE outbox DROP CONSTRAINT reject_price_change`)
			if err != nil {
				t.Fatal(err)
			}
			var withdrawn *time.Time
			if err = db.pool.QueryRow(ctx, `SELECT withdrawn_at FROM price_versions WHERE id=$1`, oldID).Scan(&withdrawn); err != nil || withdrawn != nil {
				t.Fatal("source was closed without successor", err)
			}
			key := domain.NewID()
			meta := ports.Meta{CorrelationID: domain.NewID(), RequestID: domain.NewID()}
			result, err := app.CreatePrice(ctx, actor, key, input, meta)
			if err != nil {
				t.Fatal(err)
			}
			replay, err := app.CreatePrice(ctx, actor, key, input, meta)
			if err != nil || replay != result {
				t.Fatal("replacement replay changed", err)
			}
			var amount int64
			var end *time.Time
			var successor, by string
			if err = db.pool.QueryRow(ctx, `SELECT amount_vnd,effective_to,withdrawn_at,replaced_by::text,withdrawn_by::text FROM price_versions WHERE id=$1`, oldID).Scan(&amount, &end, &withdrawn, &successor, &by); err != nil || amount != 95000 || end != nil || withdrawn == nil || !withdrawn.Equal(at) || successor != result.PriceVersionID || by != actor.UserID {
				t.Fatal("published snapshot or audit changed", err)
			}
			if _, err = db.pool.Exec(ctx, `UPDATE price_versions SET amount_vnd=1 WHERE id=$1`, oldID); err == nil {
				t.Fatal("snapshot can be rewritten")
			}
			if _, err = app.CreatePrice(ctx, actor, domain.NewID(), input, meta); domain.Code(err) != "PRICE_VERSION_CONFLICT" {
				t.Fatal("stale source accepted", err)
			}
			input.ReplacesPriceVersionID = ""
			if _, err = app.CreatePrice(ctx, actor, domain.NewID(), input, meta); domain.Code(err) != "OVERLAPPING_PRICE_PERIOD" {
				t.Fatal("ordinary create bypassed overlap", err)
			}
			// Two admins replacing the same successor: exactly one commits.
			input.ReplacesPriceVersionID = result.PriceVersionID
			input.EffectiveFrom = at.Add(time.Hour)
			statuses := make(chan string, 2)
			var wg sync.WaitGroup
			for i := 0; i < 2; i++ {
				wg.Add(1)
				go func() {
					defer wg.Done()
					_, e := app.CreatePrice(ctx, actor, domain.NewID(), input, meta)
					statuses <- domain.Code(e)
				}()
			}
			wg.Wait()
			close(statuses)
			successes, conflicts := 0, 0
			for status := range statuses {
				if status == "" {
					successes++
				}
				if status == "PRICE_VERSION_CONFLICT" {
					conflicts++
				}
			}
			if successes != 1 || conflicts != 1 {
				t.Fatalf("race committed incorrectly: %d/%d", successes, conflicts)
			}
			history, err := db.PriceHistory(ctx, ports.PriceQuery{ItemType: typ, ItemID: item, Page: 1, Limit: 20})
			if err != nil || history.Total != 3 {
				t.Fatal("history lost", history.Total, err)
			}
			// Export real owner events and a recovery snapshot for cross-service tests.
			if typ == "LAB" && os.Getenv("PRICE_CHANGE_EVIDENCE_FILE") != "" {
				var events []json.RawMessage
				rows, e := db.pool.Query(ctx, `SELECT payload FROM outbox ORDER BY (payload->'payload'->>'streamSequence')::bigint`)
				if e != nil {
					t.Fatal(e)
				}
				for rows.Next() {
					var raw []byte
					if e = rows.Scan(&raw); e != nil {
						t.Fatal(e)
					}
					events = append(events, json.RawMessage(raw))
				}
				rows.Close()
				snapshot, e := db.ExportCatalogSnapshot(ctx)
				if e != nil {
					t.Fatal(e)
				}
				raw, e := json.Marshal(map[string]any{"oldPrice": old, "beforeAt": now, "changeAt": at, "events": events, "snapshot": snapshot})
				if e != nil {
					t.Fatal(e)
				}
				if e = os.WriteFile(os.Getenv("PRICE_CHANGE_EVIDENCE_FILE"), raw, 0600); e != nil {
					t.Fatal(e)
				}
			}
		})
	}
	t.Run("bounded successor inherits end and rejects invalid boundaries", func(t *testing.T) {
		item := domain.NewID()
		if _, e := db.pool.Exec(ctx, `INSERT INTO medicines(id,code,name,unit,status) VALUES($1::uuid,$1::text,'Bounded price','unit','ACTIVE')`, item); e != nil {
			t.Fatal(e)
		}
		end := now.Add(5 * time.Hour)
		source := domain.PriceInput{ItemType: "MEDICINE", ItemID: item, AmountVND: 20, EffectiveFrom: now.Add(time.Hour), EffectiveTo: &end}
		result, e := app.CreatePrice(ctx, actor, domain.NewID(), source, ports.Meta{})
		if e != nil {
			t.Fatal(e)
		}
		input := domain.PriceInput{ItemType: "MEDICINE", ItemID: item, AmountVND: 30, EffectiveFrom: now.Add(2 * time.Hour), ReplacesPriceVersionID: result.PriceVersionID}
		for _, boundary := range []time.Time{source.EffectiveFrom, end} {
			bad := input
			bad.EffectiveFrom = boundary
			if _, e = app.CreatePrice(ctx, actor, domain.NewID(), bad, ports.Meta{}); domain.Code(e) != "PRICE_VERSION_CONFLICT" {
				t.Fatal("invalid boundary accepted", e)
			}
		}
		bad := input
		bad.EffectiveTo = &end
		if _, e = app.CreatePrice(ctx, actor, domain.NewID(), bad, ports.Meta{}); domain.Code(e) != "VALIDATION_ERROR" {
			t.Fatal("replacement may override inherited end", e)
		}
		key := domain.NewID()
		next, e := app.CreatePrice(ctx, actor, key, input, ports.Meta{})
		if e != nil {
			t.Fatal(e)
		}
		var inherited time.Time
		if e = db.pool.QueryRow(ctx, `SELECT effective_to FROM price_versions WHERE id=$1`, next.PriceVersionID).Scan(&inherited); e != nil || !inherited.Equal(end) {
			t.Fatal("bounded interval changed", e)
		}
		if _, e = db.pool.Exec(ctx, `UPDATE price_versions SET amount_vnd=1 WHERE id=$1`, next.PriceVersionID); e == nil {
			t.Fatal("unwithdrawn published snapshot can be rewritten")
		}
		input.AmountVND++
		if _, e = app.CreatePrice(ctx, actor, key, input, ports.Meta{}); domain.Code(e) != "IDEMPOTENCY_CONFLICT" {
			t.Fatal("changed body reused committed replacement", e)
		}
	})
}
