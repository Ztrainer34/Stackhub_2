package post

import (
	"context"
	"log"
	"slices"

	"github.com/google/uuid"
	"stackhub.com/stackhub/internal/curation"
	"stackhub.com/stackhub/pkg/db"
)

// publicPath is a post's page path (/username/slug), with whether it is
// published. ok is false when IndexNow is off, the post cannot be read, or
// its author is a test account (left out of search like it is of the sitemap).
func (h *Handler) publicPath(ctx context.Context, viewerID, postID uuid.UUID) (path string, published bool, ok bool) {
	if h.IndexNow == nil {
		return "", false, false
	}
	p, err := h.Queries.GetPost(ctx, db.GetPostParams{ID: postID, ViewerID: viewerID})
	if err != nil {
		log.Println(err)
		return "", false, false
	}
	if slices.Contains(curation.ExcludedUsernames(), p.AuthorUsername) {
		return "", false, false
	}
	return "/" + p.AuthorUsername + "/" + p.Slug, p.IsPublished.Valid && p.IsPublished.Bool, true
}

// notifySearchEngines queues a post's page for IndexNow. Call it after a change
// that adds, updates or removes the public page (publish, unpublish).
func (h *Handler) notifySearchEngines(ctx context.Context, viewerID, postID uuid.UUID) {
	if path, _, ok := h.publicPath(ctx, viewerID, postID); ok {
		h.IndexNow.Notify(path)
	}
}
