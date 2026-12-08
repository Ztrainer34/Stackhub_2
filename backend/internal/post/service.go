package post

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"stackhub.com/stackhub/internal/apperr"
	"stackhub.com/stackhub/internal/notification"
	"stackhub.com/stackhub/internal/pg"
	"stackhub.com/stackhub/internal/ticket"
	"stackhub.com/stackhub/internal/validate"
	"stackhub.com/stackhub/pkg/db"
)

// postService holds the rules for creating and starring posts. The handlers in
// post_editing.go and post_social.go only read the request and write the
// response, so these rules can be exercised against a database without HTTP.
type postService struct {
	db     pg.TxBeginner
	alerts *ticket.Alerter // nil: no admin alert (tests, or alerts off)
}

// maxPostTools caps how many tools one post may reference. It replaced a
// per-type limit that lived inline in createPost, where the "combo" branch
// carried a FIXME asking for exactly this.
const maxPostTools = 10

const postSlugTakenMsg = "You already have a post with this slug. Please choose a different title."

// isPostSlugConflict reports whether err is the author already having a post
// with this slug (the posts_author_slug unique constraint).
func isPostSlugConflict(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505" && strings.Contains(pgErr.ConstraintName, "posts_author_slug")
}

// newPost is a create request that passed validateNewPost.
type newPost struct {
	form            CreatePostWithSuggestedToolsForm
	experienceLevel pgtype.Text
	subjectToolID   pgtype.UUID // set for alternatives posts only
}

const (
	msgSubjectRequired   = "Alternatives posts need the tool they are alternatives to"
	msgSubjectNotAllowed = "Only alternatives posts have a subject tool"
	msgSubjectKept       = "Alternatives posts must keep the tool they are alternatives to"
)

// subjectFor applies the subject rule shared by creating a post and editing
// its tools: an alternatives post has a subject, no other type has one.
func subjectFor(postType string, subject *uuid.UUID) (pgtype.UUID, error) {
	if postType != "alternatives" {
		if subject != nil {
			return pgtype.UUID{}, apperr.Invalid(msgSubjectNotAllowed)
		}
		return pgtype.UUID{}, nil
	}
	if subject == nil || *subject == uuid.Nil {
		return pgtype.UUID{}, apperr.Invalid(msgSubjectRequired)
	}
	return pg.UUID(*subject), nil
}

// containsID reports whether id is in ids.
func containsID(ids []uuid.UUID, id uuid.UUID) bool {
	for _, x := range ids {
		if x == id {
			return true
		}
	}
	return false
}

// validateNewPost checks a create request and returns it trimmed, with every
// tool suggestion cleaned. The checks run in a fixed order and the first
// failure is the one reported. The caller's form is not modified.
func validateNewPost(form CreatePostWithSuggestedToolsForm) (newPost, error) {
	// An empty name makes an empty slug.
	form.Name = strings.TrimSpace(form.Name)
	if form.Name == "" {
		return newPost{}, apperr.Invalid("Post name cannot be empty")
	}
	if validate.TooLong(form.Name, maxPostNameLen) {
		return newPost{}, apperr.Invalid(fmt.Sprintf("Post name must be at most %d characters", maxPostNameLen))
	}
	if validate.TooLong(form.Description, maxPostDescriptionLen) {
		return newPost{}, apperr.Invalid(fmt.Sprintf("Goal must be at most %d characters", maxPostDescriptionLen))
	}

	suggestions, err := cleanSuggestions(form.SuggestedTools)
	if err != nil {
		return newPost{}, err
	}
	form.SuggestedTools = suggestions

	// The subject is one of the post's tools: link it if the form left it out,
	// so it counts towards the minimum and listings by tool find the post.
	subject, err := subjectFor(form.Type, form.SubjectToolID)
	if err != nil {
		return newPost{}, err
	}
	if subject.Valid && !containsID(form.Tools, *form.SubjectToolID) {
		form.Tools = append([]uuid.UUID{*form.SubjectToolID}, form.Tools...)
	}

	if len(form.Tools) == 0 && len(form.SuggestedTools) == 0 {
		return newPost{}, apperr.Invalid("Missing tools")
	}

	if err := checkToolCount(form.Type, len(form.Tools)+len(form.SuggestedTools)); err != nil {
		return newPost{}, err
	}

	// Optional, so an empty string is "not answered" and stores NULL. Anything
	// else must be one of the three levels; rejecting it here turns a CHECK
	// constraint violation into a 400 that names the field.
	level := pgtype.Text{}
	if trimmed := strings.TrimSpace(strings.ToLower(form.ExperienceLevel)); trimmed != "" {
		if !ValidExperienceLevels[trimmed] {
			return newPost{}, apperr.Invalid("Unknown experience level")
		}
		level = pgtype.Text{String: trimmed, Valid: true}
	}

	return newPost{form: form, experienceLevel: level, subjectToolID: subject}, nil
}

// cleanSuggestions normalises tool suggestions, refusing the first bad one.
func cleanSuggestions(in []ticket.Suggestion) ([]ticket.Suggestion, error) {
	out := make([]ticket.Suggestion, len(in))
	for i, s := range in {
		name, website, err := ticket.CleanSuggestedTool(s.Name, s.Description, s.Website)
		if err != nil {
			return nil, apperr.Invalid(err.Error())
		}
		s.Name, s.Website = name, website
		out[i] = s
	}
	return out, nil
}

// checkToolCount applies the rule shared by creating a post and editing its
// tools. total counts confirmed tools and tool suggestions alike.
func checkToolCount(postType string, total int) error {
	switch postType {
	case "playbook":
		// One or more. A playbook used to mean exactly one tool and a "combo"
		// meant several; combos were folded into playbooks because the split
		// made authors categorise their writing before they had written it.
		if total < 1 {
			return apperr.Invalid("Playbooks require at least one tool or tool suggestion")
		}
	case "comparison":
		// A comparison of one thing is not a comparison.
		if total < 2 {
			return apperr.Invalid("Comparisons require at least two tools or tool suggestions")
		}
	case "alternatives":
		// The subject plus at least two alternatives: with one alternative it
		// is a comparison.
		if total < 3 {
			return apperr.Invalid("Alternatives posts require the tool they replace and at least two alternatives")
		}
	default:
		return apperr.Invalid("Unknown post type")
	}
	if total > maxPostTools {
		return apperr.Invalid(fmt.Sprintf("Too many tools (maximum %d)", maxPostTools))
	}
	return nil
}

// uniqueIDs drops repeats, keeping the first of each. Never nil: the result
// feeds `= ANY($1)`, where a nil slice is NULL and NOT (x = ANY(NULL)) matches
// nothing, so an edit that removes every tool would silently remove none.
func uniqueIDs(ids []uuid.UUID) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(ids))
	seen := make(map[uuid.UUID]bool, len(ids))
	for _, id := range ids {
		if !seen[id] {
			seen[id] = true
			out = append(out, id)
		}
	}
	return out
}

// setTools makes a post's tools what the author's edit says: form.Tools are
// linked, the pending suggestions in form.TicketIDs stay, every other pending
// suggestion is withdrawn, and form.SuggestedTools become new suggestions. It
// returns the post's tools as they now stand.
//
// The edit was made against a page that may be stale, so a kept suggestion is
// looked up rather than trusted: one approved meanwhile keeps its tool, and one
// rejected meanwhile is gone (it may leave the post short, which is refused).
func (s postService) setTools(ctx context.Context, authorID, postID uuid.UUID, form UpdatePostToolsForm) (interface{}, error) {
	suggestions, err := cleanSuggestions(form.SuggestedTools)
	if err != nil {
		return nil, err
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	current, err := q.GetPostTypeForToolEdit(ctx, db.GetPostTypeForToolEditParams{PostID: postID, AuthorID: authorID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperr.NotFound("Post not found")
	} else if err != nil {
		return nil, apperr.Internal("Failed to update tools", err)
	}

	tickets, err := q.ListPostTicketsByID(ctx, db.ListPostTicketsByIDParams{PostID: pg.UUID(postID), TicketIds: uniqueIDs(form.TicketIDs)})
	if err != nil {
		return nil, apperr.Internal("Failed to update tools", err)
	}
	tools := form.Tools
	keptTickets := make([]uuid.UUID, 0, len(tickets))
	for _, t := range tickets {
		switch {
		case t.Status == "pending":
			keptTickets = append(keptTickets, t.ID)
		case t.Status == "resolved" && t.ResolvedToolID.Valid:
			tools = append(tools, uuid.UUID(t.ResolvedToolID.Bytes))
		}
	}
	tools = uniqueIDs(tools)

	// An alternatives post keeps its subject among its tools; the edit may
	// name a new one. Other types never get one.
	subject := current.SubjectToolID
	if form.SubjectToolID != nil {
		if subject, err = subjectFor(current.PostType, form.SubjectToolID); err != nil {
			return nil, err
		}
	}
	if subject.Valid && !containsID(tools, uuid.UUID(subject.Bytes)) {
		return nil, apperr.Invalid(msgSubjectKept)
	}

	if err := checkToolCount(current.PostType, len(tools)+len(keptTickets)+len(suggestions)); err != nil {
		return nil, err
	}

	if err := q.RemovePostToolsExcept(ctx, db.RemovePostToolsExceptParams{PostID: postID, Keep: tools}); err != nil {
		return nil, apperr.Internal("Failed to update tools", err)
	}
	for _, toolID := range tools {
		err := q.AddPostToolSafe(ctx, db.AddPostToolSafeParams{PostID: postID, ToolID: toolID})
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" {
			return nil, apperr.InvalidFrom("One of those tools no longer exists", err)
		} else if err != nil {
			return nil, apperr.Internal("Failed to update tools", err)
		}
	}
	if subject.Valid && subject != current.SubjectToolID {
		if err := q.SetPostSubjectTool(ctx, db.SetPostSubjectToolParams{PostID: postID, SubjectToolID: subject}); err != nil {
			return nil, apperr.Internal("Failed to update tools", err)
		}
	}
	if err := q.WithdrawPostTicketsExcept(ctx, db.WithdrawPostTicketsExceptParams{PostID: pg.UUID(postID), Keep: keptTickets}); err != nil {
		return nil, apperr.Internal("Failed to update tools", err)
	}
	ticketIDs, err := ticket.CreatePostTickets(ctx, q, postID, authorID, suggestions)
	if err != nil {
		return nil, err
	}

	updated, err := q.GetPost(ctx, db.GetPostParams{ID: postID, ViewerID: authorID})
	if err != nil {
		return nil, apperr.Internal("Failed to update tools", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, apperr.Internal("Failed to update tools", err)
	}
	// Only after the commit: a rolled-back edit alerts nobody.
	s.alerts.Enqueue(authorID, ticketIDs...)
	return updated.Tools, nil
}

// create validates a new post and stores it with its tools and its tool
// suggestions in one transaction: a post never exists without everything it
// was created with.
func (s postService) create(ctx context.Context, authorID uuid.UUID, form CreatePostWithSuggestedToolsForm) (db.CreatePostRow, error) {
	p, err := validateNewPost(form)
	if err != nil {
		return db.CreatePostRow{}, err
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		return db.CreatePostRow{}, apperr.Internal("Failed to start transaction", err)
	}
	// After the error check: on a failed Begin, tx is nil and Rollback panics.
	defer tx.Rollback(ctx)
	q := db.New(tx)

	created, err := q.CreatePost(ctx, db.CreatePostParams{
		AuthorID:        authorID,
		Type:            p.form.Type,
		Name:            p.form.Name,
		Slug:            NameToSlug(p.form.Name),
		Description:     p.form.Description,
		ExperienceLevel: p.experienceLevel,
		SubjectToolID:   p.subjectToolID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return db.CreatePostRow{}, apperr.UnauthorizedFrom("Unauthorized", err)
	} else if err != nil {
		if isPostSlugConflict(err) {
			return db.CreatePostRow{}, apperr.Conflict(postSlugTakenMsg)
		}
		// Only the subject is a foreign key on this insert besides the author.
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23503" && p.subjectToolID.Valid {
			return db.CreatePostRow{}, apperr.InvalidFrom("That tool no longer exists", err)
		}
		return db.CreatePostRow{}, apperr.InvalidFrom("Failed to create post", err)
	}

	if len(p.form.Tools) > 0 {
		links := make([]db.AddPostToolsParams, 0, len(p.form.Tools))
		for _, toolID := range p.form.Tools {
			links = append(links, db.AddPostToolsParams{PostID: created.ID, ToolID: toolID})
		}
		if _, err := q.AddPostTools(ctx, links); err != nil {
			return db.CreatePostRow{}, apperr.InvalidFrom("Failed to create post", err)
		}
	}

	ticketIDs, err := ticket.CreatePostTickets(ctx, q, created.ID, authorID, p.form.SuggestedTools)
	if err != nil {
		return db.CreatePostRow{}, err
	}

	// Unchecked, a failed commit still answered 200 with a post that was never
	// saved, and the client redirected to an edit page that 404'd.
	if err := tx.Commit(ctx); err != nil {
		return db.CreatePostRow{}, apperr.Internal("Failed to create post", err)
	}
	// Only after the commit: a rolled-back create alerts nobody.
	s.alerts.Enqueue(authorID, ticketIDs...)
	return created, nil
}

// starEmail is the email to send the author once a star has committed.
type starEmail struct {
	recipientID   uuid.UUID
	actorName     string
	actorUsername string
	postName      string
	postURL       string
}

// star records userID's star on a post and notifies its author. It returns the
// email to send, or nil when there is none: the post is the caller's own, or
// the notification was deduplicated (a repeat star within the hour).
func (s postService) star(ctx context.Context, userID, postID uuid.UUID) (*starEmail, error) {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return nil, apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	// Looked up before starring, with the caller as viewer: a post they cannot
	// see — someone else's draft — is a 404, not a star and an email to its
	// author.
	p, err := q.GetPost(ctx, db.GetPostParams{ID: postID, ViewerID: userID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, apperr.NotFound("Post not found")
	} else if err != nil {
		return nil, apperr.Internal("Failed to star post", err)
	}

	if err := q.StarPost(ctx, db.StarPostParams{PostID: postID, LikerID: userID}); err != nil {
		return nil, apperr.InvalidFrom("Bad request", err)
	}

	var email *starEmail
	if p.AuthorID != userID { // Don't notify if starring own post
		actorName, actorUsername := notification.ActorNameAndUsername(q, ctx, userID)

		// Create notification (with spam protection built-in)
		entityType := "post"
		rows, err := q.CreateNotification(ctx, db.CreateNotificationParams{
			RecipientID: p.AuthorID,
			ActorID:     pg.UUID(userID),
			Type:        "post_star",
			EntityID:    pg.UUID(postID),
			EntityType:  pg.Text(&entityType),
			Title:       "New star",
			Message:     fmt.Sprintf("%s starred “%s”", actorName, p.Name),
		})
		if err != nil {
			log.Println(err) // a failed notification does not fail the star
		} else if rows > 0 {
			// New notification (not deduped) → also send the email.
			email = &starEmail{
				recipientID:   p.AuthorID,
				actorName:     actorName,
				actorUsername: actorUsername,
				postName:      p.Name,
				postURL:       fmt.Sprintf("%s/%s/%s", siteURL, p.AuthorUsername, p.Slug),
			}
		}
	}

	if err := tx.Commit(ctx); err != nil {
		return nil, apperr.Internal("Failed to commit transaction", err)
	}
	return email, nil
}
