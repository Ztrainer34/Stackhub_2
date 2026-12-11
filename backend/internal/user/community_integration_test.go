package user

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"stackhub.com/stackhub/internal/testdb"
	"stackhub.com/stackhub/pkg/db"
	shmiddleware "stackhub.com/stackhub/pkg/middleware"
)

type communityTool struct {
	ID   uuid.UUID `json:"id"`
	Name string    `json:"name"`
}

type communityPersonJSON struct {
	Username    string          `json:"username"`
	ToolCount   int32           `json:"tool_count"`
	PostCount   int32           `json:"post_count"`
	CommonCount int32           `json:"common_count"`
	CommonTools []communityTool `json:"common_tools"`
	TopTools    []communityTool `json:"top_tools"`
	LatestPost  *struct {
		Name string `json:"name"`
		Slug string `json:"slug"`
	} `json:"latest_post"`
}

func stackOf(t *testing.T, tx pgx.Tx, profile uuid.UUID, tools ...uuid.UUID) {
	t.Helper()
	for _, tool := range tools {
		testdb.Exec(t, tx, `INSERT INTO stack_items (profile_id, tool_id) VALUES ($1, $2)`, profile, tool)
	}
}

func publish(t *testing.T, tx pgx.Tx, author uuid.UUID, name, slug, age string) {
	t.Helper()
	testdb.Exec(t, tx,
		`INSERT INTO posts (author_id, type, name, slug, description, is_published, last_publish)
		 VALUES ($1, 'playbook', $2, $3, '', true, now() - $4::interval)`, author, name, slug, age)
}

func asViewer(r *http.Request, viewer uuid.UUID) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), shmiddleware.UserIDKey{}, viewer))
}

func TestCommunityIntegration(t *testing.T) {
	tx := testdb.Rollback(t)
	testdb.ApplyMigration(t, tx, "20261127120000_profile_is_company.sql")
	h := &Handler{Queries: db.New(tx)}

	tl := map[string]uuid.UUID{}
	for _, n := range []string{"Clay", "Apollo", "HubSpot", "Gong", "N8n"} {
		tl[n] = testdb.NewTool(t, tx, "Zqxcom "+n, false)
	}
	hidden := testdb.NewTool(t, tx, "Zqxcom Hidden", true)

	viewer := testdb.NewProfile(t, tx, "zqxcom_viewer")
	many := testdb.NewProfile(t, tx, "zqxcom_many")       // 4 tools in common
	two := testdb.NewProfile(t, tx, "zqxcom_two")         // 2 in common, 1 playbook
	twoNoPB := testdb.NewProfile(t, tx, "zqxcom_twonopb") // 2 in common, no playbook
	writer := testdb.NewProfile(t, tx, "zqxcom_writer")   // no stack, 2 playbooks
	strange := testdb.NewProfile(t, tx, "zqxcom_strange") // only N8n: nothing in common
	empty := testdb.NewProfile(t, tx, "zqxcom_empty")     // no stack, no playbook
	ghost := testdb.NewProfile(t, tx, "zqxcom_ghost")     // only a hidden tool
	drafter := testdb.NewProfile(t, tx, "zqxcom_drafter") // only an unpublished post
	followed := testdb.NewProfile(t, tx, "zqxcom_followed")
	company := testdb.NewProfile(t, tx, "zqxcom_company")
	companyEmpty := testdb.NewProfile(t, tx, "zqxcom_coempty")
	companyFollowed := testdb.NewProfile(t, tx, "zqxcom_cofollowed")
	excl := testdb.NewProfile(t, tx, "zia") // test account
	_ = empty

	stackOf(t, tx, viewer, tl["Clay"], tl["Apollo"], tl["HubSpot"], tl["Gong"], hidden)
	stackOf(t, tx, many, tl["Clay"], tl["Apollo"], tl["HubSpot"], tl["Gong"], tl["N8n"], hidden)
	stackOf(t, tx, two, tl["Clay"], tl["Apollo"])
	stackOf(t, tx, twoNoPB, tl["Clay"], tl["HubSpot"])
	stackOf(t, tx, strange, tl["N8n"])
	stackOf(t, tx, ghost, hidden)
	stackOf(t, tx, followed, tl["Clay"], tl["Apollo"], tl["HubSpot"])
	stackOf(t, tx, company, tl["Clay"])
	stackOf(t, tx, excl, tl["Clay"], tl["Apollo"], tl["HubSpot"], tl["Gong"])
	publish(t, tx, two, "Two's playbook", "zqxcom-two-"+uuid.NewString(), "1 day")
	publish(t, tx, writer, "Old one", "zqxcom-old-"+uuid.NewString(), "10 days")
	publish(t, tx, writer, "Newest one", "zqxcom-new-"+uuid.NewString(), "1 hour")
	publish(t, tx, company, "Company playbook", "zqxcom-co-"+uuid.NewString(), "2 days")
	testdb.Exec(t, tx,
		`INSERT INTO posts (author_id, type, name, slug, description, is_published)
		 VALUES ($1, 'playbook', 'Draft', $2, '', false)`, drafter, "zqxcom-draft-"+uuid.NewString())
	publish(t, tx, companyFollowed, "Followed company playbook", "zqxcom-cofollowed-"+uuid.NewString(), "3 days")
	testdb.Exec(t, tx, `INSERT INTO user_follows (follower_id, followee_id) VALUES ($1, $2)`, viewer, followed)
	testdb.Exec(t, tx, `INSERT INTO user_follows (follower_id, followee_id) VALUES ($1, $2)`, viewer, companyFollowed)
	testdb.Exec(t, tx, `UPDATE profiles SET is_company = true WHERE id = ANY($1)`, []uuid.UUID{company, companyEmpty, companyFollowed})
	// Clay is the most stacked tool among the test profiles, Gong the least.

	getPeople := func(t *testing.T) map[string]communityPersonJSON {
		t.Helper()
		// Pages through every page: a local database with real profiles can push
		// the test rows past page 1.
		out := map[string]communityPersonJSON{}
		var order []string
		totalPages := int64(1)
		for page := 1; int64(page) <= totalPages; page++ {
			rec := httptest.NewRecorder()
			url := fmt.Sprintf("/community/people?limit=24&page=%d", page)
			h.GetCommunityPeople(rec, asViewer(httptest.NewRequest(http.MethodGet, url, nil), viewer))
			if rec.Code != http.StatusOK {
				t.Fatalf("page %d: status %d: %s", page, rec.Code, rec.Body.String())
			}
			var resp struct {
				People     []communityPersonJSON `json:"people"`
				TotalPages int64                 `json:"total_pages"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
				t.Fatal(err)
			}
			totalPages = resp.TotalPages
			for _, p := range resp.People {
				if strings.HasPrefix(p.Username, "zqxcom_") || p.Username == "zia" {
					out[p.Username] = p
					order = append(order, p.Username)
				}
			}
		}
		out["__order"] = communityPersonJSON{Username: strings.Join(order, ",")}
		return out
	}

	people := getPeople(t)

	t.Run("only people with content, no company pages, no follows, no test accounts", func(t *testing.T) {
		want := "zqxcom_many,zqxcom_two,zqxcom_twonopb,zqxcom_writer,zqxcom_strange"
		if got := people["__order"].Username; got != want {
			t.Fatalf("order = %s, want %s", got, want)
		}
	})

	t.Run("counts skip hidden tools", func(t *testing.T) {
		m := people["zqxcom_many"]
		if m.ToolCount != 5 || m.CommonCount != 4 {
			t.Fatalf("many: tool_count %d common_count %d, want 5 and 4", m.ToolCount, m.CommonCount)
		}
		if len(m.CommonTools) != 3 || m.CommonTools[0].Name != "Zqxcom Clay" {
			t.Fatalf("many: common_tools %+v, want 3 with Clay first", m.CommonTools)
		}
		for _, tool := range append(m.CommonTools, m.TopTools...) {
			if tool.ID == hidden {
				t.Fatal("a hidden tool is shown")
			}
		}
	})

	t.Run("nothing in common falls back to top tools", func(t *testing.T) {
		s := people["zqxcom_strange"]
		if s.CommonCount != 0 || len(s.CommonTools) != 0 {
			t.Fatalf("strange: %+v", s)
		}
		if len(s.TopTools) != 1 || s.TopTools[0].Name != "Zqxcom N8n" {
			t.Fatalf("strange top_tools = %+v", s.TopTools)
		}
	})

	t.Run("latest post is the newest published one", func(t *testing.T) {
		w := people["zqxcom_writer"]
		if w.PostCount != 2 || w.LatestPost == nil || w.LatestPost.Name != "Newest one" {
			t.Fatalf("writer: %+v", w)
		}
		if people["zqxcom_twonopb"].LatestPost != nil {
			t.Fatal("a person without playbooks has a latest post")
		}
	})

	t.Run("tool pages", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.GetCommunityToolPages(rec, asViewer(httptest.NewRequest(http.MethodGet, "/community/tool-pages", nil), viewer))
		if rec.Code != http.StatusOK {
			t.Fatalf("status %d", rec.Code)
		}
		var pages []struct {
			Username    string `json:"username"`
			PostCount   int32  `json:"post_count"`
			IsFollowing bool   `json:"is_following"`
		}
		if err := json.Unmarshal(rec.Body.Bytes(), &pages); err != nil {
			t.Fatal(err)
		}
		var got []string
		for _, p := range pages {
			if strings.HasPrefix(p.Username, "zqxcom_") {
				got = append(got, p.Username)
				if p.PostCount != 1 {
					t.Fatalf("company: %+v", p)
				}
				if wantFollowing := p.Username == "zqxcom_cofollowed"; p.IsFollowing != wantFollowing {
					t.Fatalf("%s: is_following = %v, want %v", p.Username, p.IsFollowing, wantFollowing)
				}
			}
		}
		sort.Strings(got)
		if strings.Join(got, ",") != "zqxcom_cofollowed,zqxcom_company" {
			t.Fatalf("tool pages = %v, want zqxcom_cofollowed and zqxcom_company (empty company pages are left out)", got)
		}
	})

	t.Run("an out-of-range limit falls back to 9, a page past the end is an empty array", func(t *testing.T) {
		for _, q := range []string{"limit=100", "limit=abc"} {
			rec := httptest.NewRecorder()
			h.GetCommunityPeople(rec, asViewer(httptest.NewRequest(http.MethodGet, "/community/people?"+q, nil), viewer))
			var resp communityPeopleResponse
			if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
				t.Fatal(err)
			}
			if len(resp.People) > 9 || (resp.TotalCount > 9 && len(resp.People) != 9) {
				t.Fatalf("%s: %d people of %d, want at most 9", q, len(resp.People), resp.TotalCount)
			}
		}
		rec := httptest.NewRecorder()
		h.GetCommunityPeople(rec, asViewer(httptest.NewRequest(http.MethodGet, "/community/people?page=1000", nil), viewer))
		if !strings.Contains(rec.Body.String(), `"people":[]`) {
			t.Fatalf("page past the end: %s", rec.Body.String())
		}
	})

	t.Run("pagination", func(t *testing.T) {
		rec := httptest.NewRecorder()
		h.GetCommunityPeople(rec, asViewer(httptest.NewRequest(http.MethodGet, "/community/people?limit=2&page=1", nil), viewer))
		var resp communityPeopleResponse
		if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
			t.Fatal(err)
		}
		if len(resp.People) != 2 || resp.TotalCount < 5 || resp.TotalPages != (resp.TotalCount+1)/2 {
			t.Fatalf("page 1: %d people, total %d, pages %d", len(resp.People), resp.TotalCount, resp.TotalPages)
		}
	})
}
