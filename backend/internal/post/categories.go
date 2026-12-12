package post

import (
	"context"
	"encoding/json"
	"log"

	"github.com/google/uuid"
)

// PostCategory is one category of a post, as the frontend shows it. A post's
// categories come from its tools (see the post_effective_categories view), main
// one first.
type PostCategory struct {
	ID         int32  `json:"id"`
	Name       string `json:"name"`
	Slug       string `json:"slug"`
	ParentName string `json:"parent_name"`
	ParentSlug string `json:"parent_slug"`
}

// categoriesByPost returns the categories of each of the given posts, in order.
// A post with none is simply absent from the map.
func (h *Handler) categoriesByPost(ctx context.Context, postIDs []uuid.UUID) (map[uuid.UUID][]PostCategory, error) {
	out := map[uuid.UUID][]PostCategory{}
	if len(postIDs) == 0 {
		return out, nil
	}

	rows, err := h.Queries.ListPostCategories(ctx, postIDs)
	if err != nil {
		return nil, err
	}
	for _, row := range rows {
		out[row.PostID] = append(out[row.PostID], PostCategory{
			ID:         row.ID,
			Name:       row.Name,
			Slug:       row.Slug,
			ParentName: row.ParentName,
			ParentSlug: row.ParentSlug,
		})
	}
	return out, nil
}

// postJSON is the post with its categories added. If the categories cannot be
// read it falls back to the post alone: a chip is not worth failing the page for.
func (h *Handler) postJSON(ctx context.Context, post any, id uuid.UUID) any {
	categories, err := h.categoriesByPost(ctx, []uuid.UUID{id})
	if err != nil {
		log.Println(err)
		return post
	}
	encoded, err := withCategories(post, categories[id])
	if err != nil {
		log.Println(err)
		return post
	}
	return encoded
}

// withCategories returns the post as JSON with a "categories" array added, so
// the query rows stay exactly as sqlc generates them. The array is never null.
func withCategories(post any, categories []PostCategory) (json.RawMessage, error) {
	raw, err := json.Marshal(post)
	if err != nil {
		return nil, err
	}

	fields := map[string]json.RawMessage{}
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, err
	}

	if categories == nil {
		categories = []PostCategory{}
	}
	encoded, err := json.Marshal(categories)
	if err != nil {
		return nil, err
	}
	fields["categories"] = encoded

	return json.Marshal(fields)
}
