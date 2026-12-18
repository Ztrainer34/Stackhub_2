package post

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"stackhub.com/stackhub/internal/apperr"
	"stackhub.com/stackhub/internal/apperr/apperrtest"
	"stackhub.com/stackhub/internal/pg"
	"stackhub.com/stackhub/internal/testdb"
	"stackhub.com/stackhub/pkg/db"
)

const alternativesMigration = "20261202120000_alternatives_post_type.sql"

// alternativesFixture is an alternatives post about subject, with subject and
// alts linked as its tools.
func alternativesFixture(t *testing.T, tx pgx.Tx, author, subject uuid.UUID, alts ...uuid.UUID) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	postID := testdb.Scalar[uuid.UUID](t, tx, `
		INSERT INTO posts (author_id, type, name, slug, description, subject_tool_id)
		VALUES ($1, 'alternatives', 'Alternatives', $2, '', $3) RETURNING id`,
		author, "alternatives-"+uuid.NewString(), subject)
	for _, tool := range append([]uuid.UUID{subject}, alts...) {
		if _, err := tx.Exec(ctx, `INSERT INTO post_tools (post_id, tool_id) VALUES ($1, $2)`, postID, tool); err != nil {
			t.Fatal(err)
		}
	}
	return postID
}

func subjectOf(t *testing.T, tx pgx.Tx, postID uuid.UUID) *uuid.UUID {
	t.Helper()
	return testdb.Scalar[*uuid.UUID](t, tx, `SELECT subject_tool_id FROM posts WHERE id = $1`, postID)
}

func TestCreateAlternativesPostIntegration(t *testing.T) {
	conn := testdb.Open(t)
	tx := testdb.Begin(t, conn)
	testdb.ApplyMigration(t, tx, alternativesMigration)
	ctx := context.Background()
	posts := postService{db: tx}
	author, _ := testdb.TwoProfiles(t, tx)
	tools := testdb.SomeTools(t, tx, 3)
	subject := tools[0]

	// The subject is left out of Tools on purpose: create links it.
	created, err := posts.create(ctx, author, CreatePostWithSuggestedToolsForm{
		Type: "alternatives", Name: "Alternatives to something " + uuid.NewString()[:8],
		Tools: tools[1:], SubjectToolID: &subject,
	})
	if err != nil {
		t.Fatal(err)
	}
	if got := subjectOf(t, tx, created.ID); got == nil || *got != subject {
		t.Errorf("subject_tool_id = %v; want %v", got, subject)
	}
	if linked := linkedTools(t, tx, created.ID); len(linked) != 3 || !linked[subject] {
		t.Errorf("linked tools = %v; want the subject and both alternatives", linked)
	}

	// The views carry it, so every post response has it.
	p, err := db.New(tx).GetPost(ctx, db.GetPostParams{ID: created.ID, ViewerID: author})
	if err != nil {
		t.Fatal(err)
	}
	if !p.SubjectToolID.Valid || uuid.UUID(p.SubjectToolID.Bytes) != subject {
		t.Errorf("GetPost subject = %+v; want %v", p.SubjectToolID, subject)
	}

	gone := uuid.New()
	_, err = posts.create(ctx, author, CreatePostWithSuggestedToolsForm{
		Type: "alternatives", Name: "Alternatives to nothing", Tools: tools[1:], SubjectToolID: &gone,
	})
	apperrtest.Want(t, "unknown subject", err, apperr.KindInvalid, "That tool no longer exists")
}

func TestAlternativesSubjectConstraintIntegration(t *testing.T) {
	conn := testdb.Open(t)
	tx := testdb.Begin(t, conn)
	testdb.ApplyMigration(t, tx, alternativesMigration)
	ctx := context.Background()
	author, _ := testdb.TwoProfiles(t, tx)
	tool := testdb.SomeTools(t, tx, 1)[0]

	cases := []struct {
		name, postType string
		subject        *uuid.UUID
	}{
		{"alternatives without a subject", "alternatives", nil},
		{"comparison with a subject", "comparison", &tool},
	}
	for _, c := range cases {
		_, err := tx.Exec(ctx, `SAVEPOINT s`)
		if err != nil {
			t.Fatal(err)
		}
		_, err = tx.Exec(ctx, `
			INSERT INTO posts (author_id, type, name, slug, description, subject_tool_id)
			VALUES ($1, $2, 'x', $3, '', $4)`, author, c.postType, "c-"+uuid.NewString(), c.subject)
		if err == nil {
			t.Errorf("%s: inserted; want the posts_subject_tool_check constraint to refuse it", c.name)
		}
		if _, err := tx.Exec(ctx, `ROLLBACK TO SAVEPOINT s`); err != nil {
			t.Fatal(err)
		}
	}
}

func TestSetToolsKeepsTheSubjectIntegration(t *testing.T) {
	conn := testdb.Open(t)
	tx := testdb.Begin(t, conn)
	testdb.ApplyMigration(t, tx, alternativesMigration)
	ctx := context.Background()
	posts := postService{db: tx}
	author, _ := testdb.TwoProfiles(t, tx)
	tools := testdb.SomeTools(t, tx, 4)
	subject := tools[0]
	postID := alternativesFixture(t, tx, author, subject, tools[1], tools[2])

	_, err := posts.setTools(ctx, author, postID, UpdatePostToolsForm{Tools: tools[1:4]})
	apperrtest.Want(t, "subject removed", err, apperr.KindInvalid, "Alternatives posts must keep the tool they are alternatives to")

	_, err = posts.setTools(ctx, author, postID, UpdatePostToolsForm{Tools: tools[0:2]})
	apperrtest.Want(t, "one alternative left", err, apperr.KindInvalid, "Alternatives posts require the tool they replace and at least two alternatives")

	// A new subject must be among the tools.
	outside := uuid.New()
	_, err = posts.setTools(ctx, author, postID, UpdatePostToolsForm{Tools: tools[0:3], SubjectToolID: &outside})
	apperrtest.Want(t, "subject not in tools", err, apperr.KindInvalid, "Alternatives posts must keep the tool they are alternatives to")

	if got := subjectOf(t, tx, postID); got == nil || *got != subject {
		t.Fatalf("a refused edit changed the subject to %v", got)
	}

	// Adding a tool keeps the subject.
	if _, err := posts.setTools(ctx, author, postID, UpdatePostToolsForm{Tools: tools}); err != nil {
		t.Fatal(err)
	}
	if got := subjectOf(t, tx, postID); got == nil || *got != subject {
		t.Errorf("subject = %v after adding a tool; want it unchanged", got)
	}

	// Changing it, then dropping the old subject in the same edit.
	newSubject := tools[3]
	if _, err := posts.setTools(ctx, author, postID, UpdatePostToolsForm{Tools: tools[1:4], SubjectToolID: &newSubject}); err != nil {
		t.Fatal(err)
	}
	if got := subjectOf(t, tx, postID); got == nil || *got != newSubject {
		t.Errorf("subject = %v; want the new one %v", got, newSubject)
	}
	if linked := linkedTools(t, tx, postID); linked[subject] || len(linked) != 3 {
		t.Errorf("linked tools = %v; want tools 1-3 without the old subject", linked)
	}
}

func TestSetToolsRefusesASubjectOnOtherTypesIntegration(t *testing.T) {
	conn := testdb.Open(t)
	tx := testdb.Begin(t, conn)
	testdb.ApplyMigration(t, tx, alternativesMigration)
	posts := postService{db: tx}
	author, _ := testdb.TwoProfiles(t, tx)
	tools := testdb.SomeTools(t, tx, 2)
	comparison := toolEditFixture(t, tx, "comparison", author, tools[0], tools[1])

	_, err := posts.setTools(context.Background(), author, comparison, UpdatePostToolsForm{Tools: tools, SubjectToolID: &tools[0]})
	apperrtest.Want(t, "subject on a comparison", err, apperr.KindInvalid, "Only alternatives posts have a subject tool")
}

func TestListPublishedPostsBySubjectIntegration(t *testing.T) {
	conn := testdb.Open(t)
	tx := testdb.Begin(t, conn)
	testdb.ApplyMigration(t, tx, alternativesMigration)
	ctx := context.Background()
	author, _ := testdb.TwoProfiles(t, tx)
	tools := testdb.SomeTools(t, tx, 3)

	aboutFirst := alternativesFixture(t, tx, author, tools[0], tools[1], tools[2])
	// Names the first tool too, but as an alternative: not about it.
	aboutSecond := alternativesFixture(t, tx, author, tools[1], tools[0], tools[2])
	comparison := toolEditFixture(t, tx, "comparison", author, tools[0], tools[1])
	draft := alternativesFixture(t, tx, author, tools[0], tools[1], tools[2])
	testdb.Exec(t, tx, `UPDATE posts SET is_published = true WHERE id = ANY($1)`, []uuid.UUID{aboutFirst, aboutSecond, comparison})

	rows, err := db.New(tx).ListPublishedPosts(ctx, db.ListPublishedPostsParams{
		Limit: 100, Sort: "updated", Excluded: []string{},
		SubjectFilter: pg.UUID(tools[0]),
	})
	if err != nil {
		t.Fatal(err)
	}
	got := map[uuid.UUID]bool{}
	for _, r := range rows {
		got[r.ID] = true
	}
	if !got[aboutFirst] || got[aboutSecond] || got[comparison] || got[draft] {
		t.Errorf("subject filter returned %v; want the published post about tool 0 only (of these four)", got)
	}
}
