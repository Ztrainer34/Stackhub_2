package post

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"stackhub.com/stackhub/internal/testdb"
	"stackhub.com/stackhub/pkg/db"
)

const effectiveCategoriesMigration = "20261209120000_post_effective_categories.sql"

// newCategory creates a category inside the test's transaction. parent 0 = a parent.
func newCategory(t *testing.T, tx pgx.Tx, name string, parent int32, retired bool) int32 {
	t.Helper()
	slug := name + "-" + uuid.NewString()[:8]
	return testdb.Scalar[int32](t, tx, `
		INSERT INTO categories (name, slug, parent_id, retired_at)
		VALUES ($1, $2, NULLIF($3, 0), CASE WHEN $4::bool THEN now() END) RETURNING id`,
		name, slug, parent, retired)
}

func categorySlug(t *testing.T, tx pgx.Tx, id int32) string {
	t.Helper()
	return testdb.Scalar[string](t, tx, `SELECT slug FROM categories WHERE id = $1`, id)
}

// toolWithCategories makes a tool whose categories are given in order
// (position 0 = the main one).
func toolWithCategories(t *testing.T, tx pgx.Tx, name string, hidden bool, categories ...int32) uuid.UUID {
	t.Helper()
	tool := testdb.NewTool(t, tx, name+"-"+uuid.NewString()[:8], hidden)
	for position, category := range categories {
		testdb.Exec(t, tx, `INSERT INTO tool_categories (tool_id, category_id, position) VALUES ($1, $2, $3)`,
			tool, category, position)
	}
	return tool
}

func publishedPostWithTools(t *testing.T, tx pgx.Tx, author uuid.UUID, tools ...uuid.UUID) uuid.UUID {
	t.Helper()
	postID := testdb.Scalar[uuid.UUID](t, tx, `
		INSERT INTO posts (author_id, type, name, slug, description, is_published)
		VALUES ($1, 'playbook', 'Categories test', $2, '', true) RETURNING id`,
		author, "categories-test-"+uuid.NewString())
	for _, tool := range tools {
		testdb.Exec(t, tx, `INSERT INTO post_tools (post_id, tool_id) VALUES ($1, $2)`, postID, tool)
	}
	return postID
}

// effectiveCategories is what the view says, in order.
func effectiveCategories(t *testing.T, tx pgx.Tx, postID uuid.UUID) []int32 {
	t.Helper()
	return testdb.IDs[int32](t, tx,
		`SELECT category_id FROM post_effective_categories WHERE post_id = $1 ORDER BY position`, postID)
}

func sameCategories(got, want []int32) bool {
	if len(got) != len(want) {
		return false
	}
	for i := range got {
		if got[i] != want[i] {
			return false
		}
	}
	return true
}

func TestPostEffectiveCategoriesAreDerivedFromToolsIntegration(t *testing.T) {
	tx := testdb.Begin(t, testdb.Open(t))
	testdb.ApplyMigration(t, tx, effectiveCategoriesMigration)
	author, _ := testdb.TwoProfiles(t, tx)

	parent := newCategory(t, tx, "Zparent", 0, false)
	a := newCategory(t, tx, "Aaa", parent, false)
	b := newCategory(t, tx, "Bbb", parent, false)
	c := newCategory(t, tx, "Ccc", parent, false)
	d := newCategory(t, tx, "Ddd", parent, false)
	retired := newCategory(t, tx, "Old", parent, true)

	// Two tools share A as their main category, so A comes first. Only the main
	// category (position 0) counts: the second category of t4 is ignored.
	t1 := toolWithCategories(t, tx, "t1", false, a)
	t2 := toolWithCategories(t, tx, "t2", false, a)
	t3 := toolWithCategories(t, tx, "t3", false, b)
	t4 := toolWithCategories(t, tx, "t4", false, c, d)
	t5 := toolWithCategories(t, tx, "t5", false, d)
	hidden := toolWithCategories(t, tx, "hidden", true, d, d)
	retiredMain := toolWithCategories(t, tx, "retired", false, retired)

	post := publishedPostWithTools(t, tx, author, t1, t2, t3, t4, t5, hidden, retiredMain)

	// A (2 tools), then B and C and D tie at one tool: by name, and only 3 kept.
	if got, want := effectiveCategories(t, tx, post), []int32{a, b, c}; !sameCategories(got, want) {
		t.Errorf("categories = %v; want %v (main categories only, most common first, capped at 3)", got, want)
	}

	// Changing the tools changes the categories: nothing is stored.
	testdb.Exec(t, tx, `DELETE FROM post_tools WHERE post_id = $1 AND tool_id = ANY($2)`,
		post, []uuid.UUID{t1, t2, t3, t4})
	if got, want := effectiveCategories(t, tx, post), []int32{d}; !sameCategories(got, want) {
		t.Errorf("after removing tools, categories = %v; want %v (a hidden tool and a retired category are ignored)", got, want)
	}

	noTools := publishedPostWithTools(t, tx, author)
	if got := effectiveCategories(t, tx, noTools); len(got) != 0 {
		t.Errorf("a post with no tools has categories %v; want none", got)
	}
}

func TestListPublishedPostsFiltersByCategoryIntegration(t *testing.T) {
	tx := testdb.Begin(t, testdb.Open(t))
	testdb.ApplyMigration(t, tx, effectiveCategoriesMigration)
	ctx := context.Background()
	author, _ := testdb.TwoProfiles(t, tx)

	parent := newCategory(t, tx, "Parent", 0, false)
	cold := newCategory(t, tx, "Cold", parent, false)
	warm := newCategory(t, tx, "Warm", parent, false)
	other := newCategory(t, tx, "Other", 0, false)

	coldTool := toolWithCategories(t, tx, "cold", false, cold)
	warmTool := toolWithCategories(t, tx, "warm", false, warm)
	otherTool := toolWithCategories(t, tx, "other", false, other)

	coldPost := publishedPostWithTools(t, tx, author, coldTool)
	warmPost := publishedPostWithTools(t, tx, author, warmTool)
	otherPost := publishedPostWithTools(t, tx, author, otherTool)

	listed := func(slug string) map[uuid.UUID]bool {
		rows, err := db.New(tx).ListPublishedPosts(ctx, db.ListPublishedPostsParams{
			Limit: 100, Sort: "updated", Excluded: []string{},
			UseCategoryFilter: true, CategoryFilter: slug,
		})
		if err != nil {
			t.Fatal(err)
		}
		got := map[uuid.UUID]bool{}
		for _, r := range rows {
			got[r.ID] = true
		}
		return got
	}

	if got := listed(categorySlug(t, tx, cold)); !got[coldPost] || got[warmPost] || got[otherPost] {
		t.Errorf("subcategory filter returned %v; want only the cold post", got)
	}
	// A parent's slug includes its subcategories.
	if got := listed(categorySlug(t, tx, parent)); !got[coldPost] || !got[warmPost] || got[otherPost] {
		t.Errorf("parent filter returned %v; want the cold and warm posts, not the other", got)
	}

	// The chip counts follow the same filter.
	counts, err := db.New(tx).GetPublishedPostTypeCounts(ctx, db.GetPublishedPostTypeCountsParams{
		Excluded: []string{}, UseCategoryFilter: true, CategoryFilter: categorySlug(t, tx, parent),
	})
	if err != nil {
		t.Fatal(err)
	}
	if counts.AllCount != 2 {
		t.Errorf("all_count under the parent = %d; want 2", counts.AllCount)
	}
}

func TestPublishedPostCategoryFacetsRollUpToParentsIntegration(t *testing.T) {
	tx := testdb.Begin(t, testdb.Open(t))
	testdb.ApplyMigration(t, tx, effectiveCategoriesMigration)
	ctx := context.Background()
	author, _ := testdb.TwoProfiles(t, tx)

	parent := newCategory(t, tx, "Parent", 0, false)
	cold := newCategory(t, tx, "Cold", parent, false)
	warm := newCategory(t, tx, "Warm", parent, false)

	coldTool := toolWithCategories(t, tx, "cold", false, cold)
	warmTool := toolWithCategories(t, tx, "warm", false, warm)

	// One post in both subcategories counts once for the parent; the second
	// post is in one; a draft counts for nothing.
	publishedPostWithTools(t, tx, author, coldTool, warmTool)
	publishedPostWithTools(t, tx, author, coldTool)
	draft := publishedPostWithTools(t, tx, author, coldTool)
	testdb.Exec(t, tx, `UPDATE posts SET is_published = false WHERE id = $1`, draft)

	facets, err := db.New(tx).GetPublishedPostCategoryFacets(ctx, 1000)
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range facets {
		if f.ID == cold || f.ID == warm {
			t.Errorf("subcategory %d is in the facets; only parents are listed", f.ID)
		}
		if f.ID == parent {
			if f.PostCount != 2 {
				t.Errorf("parent post_count = %d; want 2", f.PostCount)
			}
			return
		}
	}
	t.Error("the parent is missing from the facets")
}
