package tool

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"stackhub.com/stackhub/internal/curation"
	"stackhub.com/stackhub/internal/testdb"
	"stackhub.com/stackhub/pkg/db"
)

func TestListSimilarToolsIntegration(t *testing.T) {
	conn := testdb.Open(t)
	tx := testdb.Begin(t, conn)
	ctx := context.Background()
	word := "zqxsim" + uuid.NewString()[:6]

	category := func(name string, retired bool) int32 {
		return testdb.Scalar[int32](t, tx,
			`INSERT INTO categories (name, slug, retired_at) VALUES ($1, $1, CASE WHEN $2::bool THEN now() END) RETURNING id`,
			word+"-"+name, retired)
	}
	main, second, retired := category("main", false), category("second", false), category("retired", true)

	link := func(tool uuid.UUID, cat int32, position int) {
		testdb.Exec(t, tx, `INSERT INTO tool_categories (tool_id, category_id, position) VALUES ($1, $2, $3)`, tool, cat, position)
	}
	target := testdb.NewTool(t, tx, word+" target", false)
	link(target, main, 0)
	link(target, second, 1)
	link(target, retired, 2)

	inMain := testdb.NewTool(t, tx, word+" in main", false)
	link(inMain, main, 0)
	inSecondPopular := testdb.NewTool(t, tx, word+" in second popular", false)
	link(inSecondPopular, second, 0)
	inSecondQuiet := testdb.NewTool(t, tx, word+" in second quiet", false)
	link(inSecondQuiet, second, 0)
	hidden := testdb.NewTool(t, tx, word+" hidden", true)
	link(hidden, main, 0)
	onlyRetired := testdb.NewTool(t, tx, word+" only retired", false)
	link(onlyRetired, retired, 0)
	unrelated := testdb.NewTool(t, tx, word+" unrelated", false)
	_ = unrelated

	// One real stack for the popular one; a test account's stack must not count.
	someone, _ := testdb.TwoProfiles(t, tx)
	testdb.Exec(t, tx, `INSERT INTO stack_items (profile_id, tool_id) VALUES ($1, $2)`, someone, inSecondPopular)
	excluded := curation.ExcludedUsernames()
	if len(excluded) > 0 {
		testID := testdb.NewProfile(t, tx, excluded[0])
		testdb.Exec(t, tx, `INSERT INTO stack_items (profile_id, tool_id) VALUES ($1, $2)`, testID, inSecondQuiet)
		testdb.Exec(t, tx, `INSERT INTO stack_items (profile_id, tool_id) VALUES ($1, $2)`, testID, inMain)
	}

	rows, err := db.New(tx).ListSimilarTools(ctx, db.ListSimilarToolsParams{ToolID: target, RowLimit: 10, Excluded: excluded})
	if err != nil {
		t.Fatal(err)
	}

	got := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		got[i] = r.ID
	}
	// The main category first, then by stack count, then name.
	want := []uuid.UUID{inMain, inSecondPopular, inSecondQuiet}
	if len(got) != len(want) {
		t.Fatalf("similar tools = %v; want %v (no target, hidden, retired-only or unrelated tool)", rows, want)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("similar tools order = %v; want %v", got, want)
		}
	}
	if !rows[0].SharesMainCategory || rows[1].SharesMainCategory {
		t.Errorf("shares_main_category = %v, %v; want true, false", rows[0].SharesMainCategory, rows[1].SharesMainCategory)
	}
	if rows[1].StackCount != 1 || rows[2].StackCount != 0 || rows[0].StackCount != 0 {
		t.Errorf("stack counts = %d, %d, %d; want 0, 1, 0 (test accounts left out)", rows[0].StackCount, rows[1].StackCount, rows[2].StackCount)
	}

	limited, err := db.New(tx).ListSimilarTools(ctx, db.ListSimilarToolsParams{ToolID: target, RowLimit: 2, Excluded: excluded})
	if err != nil {
		t.Fatal(err)
	}
	if len(limited) != 2 {
		t.Errorf("limit 2 returned %d tools", len(limited))
	}
}
