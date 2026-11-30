package stack

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"stackhub.com/stackhub/internal/testdb"
	"stackhub.com/stackhub/pkg/db"
)

func listOf(t *testing.T, tx pgx.Tx, table string, profile uuid.UUID, tools ...uuid.UUID) {
	t.Helper()
	for _, tool := range tools {
		testdb.Exec(t, tx, `INSERT INTO `+table+` (profile_id, tool_id) VALUES ($1, $2)`, profile, tool)
	}
}

type exploreTool struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
	Hit  bool      `json:"hit"`
}

func TestExploreStacksIntegration(t *testing.T) {
	tx := testdb.Rollback(t)
	testdb.ApplyMigration(t, tx, "20261127120000_profile_is_company.sql")
	q := db.New(tx)
	h := &Handler{Queries: q}

	tl := map[string]uuid.UUID{}
	for _, n := range []string{"Lusha", "HubSpot", "Salesforce", "Clay", "N8n", "Zapier"} {
		tl[n] = testdb.NewTool(t, tx, "Zqxexp "+n, false)
	}
	hidden := testdb.NewTool(t, tx, "Zqxexp Hidden", true)

	// One subcategory ("CRM") holding HubSpot, Salesforce and the hidden tool.
	parent := testdb.Scalar[int32](t, tx, `INSERT INTO categories (name, slug) VALUES ('Zqxexp Parent', 'zqxexp-parent') RETURNING id`)
	crm := testdb.Scalar[int32](t, tx, `INSERT INTO categories (name, slug, parent_id) VALUES ('Zqxexp CRM', 'zqxexp-crm', $1) RETURNING id`, parent)
	for _, tool := range []uuid.UUID{tl["HubSpot"], tl["Salesforce"], hidden} {
		testdb.Exec(t, tx, `INSERT INTO tool_categories (tool_id, category_id) VALUES ($1, $2)`, tool, crm)
	}

	both := testdb.NewProfile(t, tx, "zqxexp_both")       // Lusha + HubSpot in the active stack
	split := testdb.NewProfile(t, tx, "zqxexp_split")     // Lusha active, HubSpot only in the old stack
	saved := testdb.NewProfile(t, tx, "zqxexp_saved")     // Lusha + Salesforce saved for later, Clay active
	company := testdb.NewProfile(t, tx, "zqxexp_company") // company page, Lusha + Salesforce active
	ghost := testdb.NewProfile(t, tx, "zqxexp_ghost")     // only a hidden tool in the active stack
	excl := testdb.NewProfile(t, tx, "zia")               // test account: never listed
	excl2 := testdb.NewProfile(t, tx, "test1")            // test account: never listed

	listOf(t, tx, "stack_items", both, tl["Lusha"], tl["HubSpot"], tl["Clay"], tl["N8n"], tl["Zapier"], hidden)
	listOf(t, tx, "stack_items", split, tl["Lusha"], tl["Clay"])
	listOf(t, tx, "old_stack_items", split, tl["HubSpot"])
	listOf(t, tx, "stack_items", saved, tl["Clay"])
	listOf(t, tx, "watchlist_items", saved, tl["Lusha"], tl["Salesforce"])
	listOf(t, tx, "stack_items", company, tl["Lusha"], tl["Salesforce"])
	listOf(t, tx, "stack_items", ghost, hidden)
	listOf(t, tx, "stack_items", excl, tl["Lusha"], tl["HubSpot"])
	listOf(t, tx, "stack_items", excl2, tl["Lusha"], tl["HubSpot"])
	testdb.Exec(t, tx, `UPDATE profiles SET is_company = true WHERE id = $1`, company)
	testdb.Exec(t, tx, `UPDATE profiles SET bio = 'RevOps lead' WHERE id = $1`, both)
	testdb.Exec(t, tx,
		`INSERT INTO posts (author_id, type, name, slug, description, is_published, last_publish)
		 VALUES ($1, 'playbook', 'Zqxexp', $2, '', true, now())`, split, "zqxexp-"+uuid.NewString())
	// Clay was added to saved's active stack last.
	testdb.Exec(t, tx, `UPDATE stack_items SET added_at = now() - interval '30 days' WHERE profile_id <> $1`, saved)
	// both's last visible tool, then a later hidden one that must not count.
	testdb.Exec(t, tx, `UPDATE stack_items SET added_at = now() - interval '10 days' WHERE profile_id = $1 AND tool_id = $2`, both, tl["Zapier"])
	testdb.Exec(t, tx, `UPDATE stack_items SET added_at = now() - interval '1 day' WHERE profile_id = $1 AND tool_id = $2`, both, hidden)

	get := func(t *testing.T, query url.Values) (int, exploreResponse) {
		t.Helper()
		query.Set("limit", "48")
		rec := httptest.NewRecorder()
		h.ExploreStacks(rec, httptest.NewRequest(http.MethodGet, "/stacks/explore?"+query.Encode(), nil))
		var resp exploreResponse
		if rec.Code == http.StatusOK {
			if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
				t.Fatalf("decode: %v\n%s", err, rec.Body.String())
			}
			if cc := rec.Header().Get("Cache-Control"); !strings.Contains(cc, "public") {
				t.Errorf("Cache-Control = %q; want public", cc)
			}
		}
		return rec.Code, resp
	}
	// mine keeps this test's profiles (the database may hold others), in order.
	mine := func(resp exploreResponse) (names []string, byName map[string]exploreStack) {
		byName = map[string]exploreStack{}
		for _, s := range resp.Stacks {
			if strings.HasPrefix(s.Username, "zqxexp_") {
				names = append(names, strings.TrimPrefix(s.Username, "zqxexp_"))
				byName[strings.TrimPrefix(s.Username, "zqxexp_")] = s
			}
			if s.Username == "zia" || s.Username == "test1" {
				t.Errorf("excluded account listed")
			}
		}
		return names, byName
	}
	vals := func(kv ...string) url.Values {
		v := url.Values{}
		for i := 0; i+1 < len(kv); i += 2 {
			v.Set(kv[i], kv[i+1])
		}
		return v
	}
	tools := func(s exploreStack) []exploreTool {
		var out []exploreTool
		if err := json.Unmarshal(s.Tools, &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	lusha, hubspot := tl["Lusha"].String(), tl["HubSpot"].String()

	t.Run("all: one stack must hold every tool", func(t *testing.T) {
		_, resp := get(t, vals("tool", lusha+","+hubspot))
		names, by := mine(resp)
		if got := strings.Join(names, ","); got != "both" {
			t.Fatalf("got %s; want both (split has HubSpot only in its old stack)", got)
		}
		if l := by["both"].MatchedLists; len(l) != 1 || l[0] != "active" {
			t.Errorf("matched_lists = %v; want [active]", l)
		}
	})

	t.Run("any: at least one tool", func(t *testing.T) {
		_, resp := get(t, vals("tool", lusha+","+hubspot, "match", "any"))
		names, _ := mine(resp)
		// both first: it meets two conditions, ahead of split's playbook.
		if got := strings.Join(names, ","); got != "both,split,company" {
			t.Errorf("got %s; want both,split,company", got)
		}
	})

	t.Run("old and saved lists only when asked", func(t *testing.T) {
		_, resp := get(t, vals("tool", lusha+","+hubspot, "in", "active,old"))
		names, by := mine(resp)
		if got := strings.Join(names, ","); got != "both" {
			t.Errorf("active+old: got %s; want both (the two tools must be in ONE list)", got)
		}
		// Off as shipped: in=saved searches the active stacks instead.
		_, resp = get(t, vals("tool", lusha, "in", "saved"))
		names, _ = mine(resp)
		if got := strings.Join(names, ","); got != "split,both,company" {
			t.Errorf("saved while off: got %s; want split,both,company", got)
		}

		// The rest checks the search itself, with the switch on.
		savedListIsPublic = true
		t.Cleanup(func() { savedListIsPublic = false })
		_, resp = get(t, vals("tool", lusha, "in", "saved"))
		names, by = mine(resp)
		if got := strings.Join(names, ","); got != "saved" {
			t.Fatalf("saved: got %s; want saved", got)
		}
		s := by["saved"]
		if s.ShownList != "saved" || s.ShownCount != 2 || s.ToolCount != 1 {
			t.Errorf("shown_list/shown_count/tool_count = %s/%d/%d; want saved/2/1", s.ShownList, s.ShownCount, s.ToolCount)
		}

		// A profile whose tools are only saved for later (nothing in the active
		// stack) is found there when asked, and not otherwise.
		watched := testdb.NewTool(t, tx, "Zqxexp Watched", false)
		watcher := testdb.NewProfile(t, tx, "zqxexp_watcher")
		listOf(t, tx, "watchlist_items", watcher, watched)
		_, resp = get(t, vals("tool", watched.String()))
		if names, _ = mine(resp); len(names) != 0 {
			t.Errorf("saved not asked: got %v; want none", names)
		}
		_, resp = get(t, vals("tool", watched.String(), "in", "saved"))
		names, by = mine(resp)
		if got := strings.Join(names, ","); got != "watcher" {
			t.Fatalf("watchlist only: got %s; want watcher", got)
		}
		w := by["watcher"]
		if w.ShownList != "saved" || w.ShownCount != 1 || w.ToolCount != 0 || w.UpdatedAt != nil {
			t.Errorf("shown_list/shown_count/tool_count/updated_at = %s/%d/%d/%v; want saved/1/0/nil",
				w.ShownList, w.ShownCount, w.ToolCount, w.UpdatedAt)
		}
	})

	t.Run("a category matches any visible tool in it", func(t *testing.T) {
		_, resp := get(t, vals("tool", lusha, "category", strconv.Itoa(int(crm))))
		names, by := mine(resp)
		if got := strings.Join(names, ","); got != "both,company" {
			t.Fatalf("got %s; want both,company", got)
		}
		ts := tools(by["company"])
		if len(ts) != 2 || !ts[0].Hit || !ts[1].Hit {
			t.Errorf("company tools = %+v; want 2 hits", ts)
		}
		// The hidden CRM tool alone does not make ghost match.
		_, resp = get(t, vals("category", strconv.Itoa(int(crm))))
		names, _ = mine(resp)
		if got := strings.Join(names, ","); got != "both,company" {
			t.Errorf("category only: got %s; want both,company (ghost's CRM tool is hidden)", got)
		}
	})

	t.Run("cards: matched tools first, hidden tools left out", func(t *testing.T) {
		_, resp := get(t, vals("tool", hubspot))
		_, by := mine(resp)
		ts := tools(by["both"])
		if len(ts) == 0 || ts[0].ID != tl["HubSpot"] || !ts[0].Hit {
			t.Fatalf("first tool = %+v; want HubSpot as a hit", ts)
		}
		for _, x := range ts {
			if x.ID == hidden {
				t.Error("hidden tool shown")
			}
		}
		if by["both"].ToolCount != 5 || by["both"].ShownCount != 5 {
			t.Errorf("tool_count/shown_count = %d/%d; want 5/5 (hidden not counted)", by["both"].ToolCount, by["both"].ShownCount)
		}
		if by["both"].Bio != "RevOps lead" {
			t.Errorf("bio = %q", by["both"].Bio)
		}
	})

	t.Run("cards: a hidden tool searched by id is shown; updated_at skips hidden tools", func(t *testing.T) {
		_, resp := get(t, vals("tool", hidden.String()))
		names, by := mine(resp)
		if got := strings.Join(names, ","); got != "both,ghost" {
			t.Fatalf("got %s; want both,ghost", got)
		}
		ts := tools(by["ghost"])
		if len(ts) != 1 || ts[0].ID != hidden || !ts[0].Hit {
			t.Errorf("ghost tools = %+v; want the hidden tool as a hit", ts)
		}
		if g := by["ghost"]; g.ToolCount != 0 || g.ShownCount != 1 || g.UpdatedAt != nil {
			t.Errorf("ghost tool_count/shown_count/updated_at = %d/%d/%v; want 0/1/nil", g.ToolCount, g.ShownCount, g.UpdatedAt)
		}
		b := by["both"]
		if b.ToolCount != 5 || b.ShownCount != 6 {
			t.Errorf("both tool_count/shown_count = %d/%d; want 5/6", b.ToolCount, b.ShownCount)
		}
		want := testdb.Scalar[time.Time](t, tx,
			`SELECT added_at FROM stack_items WHERE profile_id = $1 AND tool_id = $2`, both, tl["Zapier"])
		if b.UpdatedAt == nil || !b.UpdatedAt.Equal(want) {
			t.Errorf("updated_at = %v; want %v (the last visible tool)", b.UpdatedAt, want)
		}
	})

	t.Run("no conditions: everyone with a visible active tool", func(t *testing.T) {
		_, resp := get(t, vals("q", "zqxexp"))
		names, by := mine(resp)
		if got := strings.Join(names, ","); got != "split,both,company,saved" {
			t.Errorf("got %s; want split,both,company,saved (ghost has only a hidden tool)", got)
		}
		if len(by["both"].MatchedLists) != 0 {
			t.Errorf("matched_lists = %v; want empty without conditions", by["both"].MatchedLists)
		}
	})

	t.Run("profile type, size and search", func(t *testing.T) {
		_, resp := get(t, vals("type", "company", "q", "zqxexp"))
		if names, _ := mine(resp); strings.Join(names, ",") != "company" {
			t.Errorf("company: got %v", names)
		}
		_, resp = get(t, vals("type", "person", "tool", lusha))
		if names, _ := mine(resp); strings.Join(names, ",") != "split,both" {
			t.Errorf("person: got %v", names)
		}
		_, resp = get(t, vals("size", "1-5", "q", "zqxexp"))
		if names, _ := mine(resp); strings.Join(names, ",") != "split,both,company,saved" {
			t.Errorf("1-5: got %v", names)
		}
		_, resp = get(t, vals("size", "6-15", "q", "zqxexp"))
		if names, _ := mine(resp); len(names) != 0 {
			t.Errorf("6-15: got %v; want none", names)
		}
		_, resp = get(t, vals("q", "zqxexp_comp"))
		if names, _ := mine(resp); strings.Join(names, ",") != "company" {
			t.Errorf("q by name: got %v", names)
		}
		_, resp = get(t, vals("q", "Zqxexp Zapier"))
		if names, _ := mine(resp); strings.Join(names, ",") != "both" {
			t.Errorf("q by tool: got %v", names)
		}
		_, resp = get(t, vals("q", "zqxexp%"))
		if names, _ := mine(resp); len(names) != 0 {
			t.Errorf("q with %%: got %v; want none (wildcards are literal)", names)
		}
	})

	t.Run("search input: long, invalid UTF-8 and NUL are accepted", func(t *testing.T) {
		// The first one is cut at 100 characters, not in the middle of one.
		for _, q := range []string{strings.Repeat("a", 99) + "éé", "\xff", "a\x00b"} {
			if code, _ := get(t, vals("q", q)); code != http.StatusOK {
				t.Errorf("q = %q: status %d; want 200", q, code)
			}
		}
	})

	t.Run("sorts", func(t *testing.T) {
		_, resp := get(t, vals("sort", "size", "q", "zqxexp"))
		if names, _ := mine(resp); len(names) == 0 || names[0] != "both" {
			t.Errorf("size: got %v; want both first", names)
		}
		_, resp = get(t, vals("sort", "updated", "q", "zqxexp"))
		if names, _ := mine(resp); len(names) == 0 || names[0] != "saved" {
			t.Errorf("updated: got %v; want saved first", names)
		}
		_, resp = get(t, vals("sort", "playbooks", "q", "zqxexp"))
		if names, _ := mine(resp); len(names) == 0 || names[0] != "split" {
			t.Errorf("playbooks: got %v; want split first", names)
		}
	})

	t.Run("pagination and totals", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.ExploreStacks(rec, httptest.NewRequest(http.MethodGet, "/stacks/explore?type=person&tool="+lusha+"&limit=1&page=2", nil))
		var resp exploreResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if resp.Page != 2 || len(resp.Stacks) > 1 || resp.TotalCount < 2 || resp.TotalPages != resp.TotalCount {
			t.Errorf("page/len/total/pages = %d/%d/%d/%d", resp.Page, len(resp.Stacks), resp.TotalCount, resp.TotalPages)
		}
		if cc := rec.Header().Get("Cache-Control"); !strings.Contains(cc, "public") {
			t.Errorf("Cache-Control = %q; want public", cc)
		}

		// A page past the end is empty. Its total is not checked here: the
		// handler reads the total from the returned rows.
		rec = httptest.NewRecorder()
		h.ExploreStacks(rec, httptest.NewRequest(http.MethodGet, "/stacks/explore?tool="+lusha+"&limit=1&page=500", nil))
		if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), `"stacks":[]`) {
			t.Errorf("past the end: %d %s; want 200 and an empty stacks array", rec.Code, rec.Body.String())
		}
	})

	t.Run("bad ids are a 400, an empty result is an empty array", func(t *testing.T) {
		for _, bad := range []url.Values{vals("tool", "nope"), vals("category", "x"), vals("category", "-1")} {
			if code, _ := get(t, bad); code != http.StatusBadRequest {
				t.Errorf("%v: status %d; want 400", bad, code)
			}
		}
		many := make([]string, 11)
		for i := range many {
			many[i] = uuid.NewString()
		}
		if code, _ := get(t, vals("tool", strings.Join(many, ","))); code != http.StatusBadRequest {
			t.Errorf("11 tools: status %d; want 400", code)
		}
		rec := httptest.NewRecorder()
		h.ExploreStacks(rec, httptest.NewRequest(http.MethodGet, "/stacks/explore?tool="+uuid.NewString(), nil))
		if !strings.Contains(rec.Body.String(), `"stacks":[]`) {
			t.Errorf("body = %s; want an empty stacks array", rec.Body.String())
		}
	})

}
