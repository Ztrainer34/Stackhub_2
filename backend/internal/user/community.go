package user

import (
	"encoding/json"
	"log"
	"net/http"

	"github.com/google/uuid"
	"stackhub.com/stackhub/internal/curation"
	"stackhub.com/stackhub/internal/httpx"
	"stackhub.com/stackhub/pkg/db"
)

const (
	defaultCommunityPeopleLimit = 9
	maxCommunityPeopleLimit     = 24
	communityToolPagesLimit     = 8
)

// communityPerson is one card in "People you may be interested in".
type communityPerson struct {
	ID          uuid.UUID       `json:"id"`
	Username    string          `json:"username"`
	DisplayName string          `json:"display_name"`
	AvatarURL   string          `json:"avatar_url"`
	ToolCount   int32           `json:"tool_count"`
	PostCount   int32           `json:"post_count"`
	CommonCount int32           `json:"common_count"`
	CommonTools json.RawMessage `json:"common_tools"`
	TopTools    json.RawMessage `json:"top_tools"`
	LatestPost  json.RawMessage `json:"latest_post"`
}

type communityPeopleResponse struct {
	People     []communityPerson `json:"people"`
	TotalCount int64             `json:"total_count"`
	TotalPages int64             `json:"total_pages"`
	Page       int               `json:"page"`
}

type communityToolPage struct {
	ID          uuid.UUID `json:"id"`
	Username    string    `json:"username"`
	DisplayName string    `json:"display_name"`
	AvatarURL   string    `json:"avatar_url"`
	PostCount   int32     `json:"post_count"`
	IsFollowing bool      `json:"is_following"`
}

// GetCommunityPeople backs "People you may be interested in" on /community:
// people with a public stack or a playbook, most tools in common with the
// viewer first. Signed-in only (the ranking depends on the viewer's stack).
func (h *Handler) GetCommunityPeople(w http.ResponseWriter, r *http.Request) {
	limit := httpx.IntParam(r, "limit", defaultCommunityPeopleLimit, 1, maxCommunityPeopleLimit)
	page := httpx.IntParam(r, "page", 1, 1, 1000)

	rows, err := h.Queries.GetCommunityPeople(r.Context(), db.GetCommunityPeopleParams{
		ViewerID:   httpx.UserID(r),
		Excluded:   curation.ExcludedUsernames(),
		PageLimit:  int32(limit),
		PageOffset: int32((page - 1) * limit),
	})
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to load people", http.StatusInternalServerError)
		return
	}

	resp := communityPeopleResponse{People: make([]communityPerson, 0, len(rows)), Page: page}
	for _, row := range rows {
		resp.TotalCount = row.TotalCount
		resp.People = append(resp.People, communityPerson{
			ID:          row.ID,
			Username:    row.Username,
			DisplayName: row.DisplayName,
			AvatarURL:   row.AvatarUrl.String,
			ToolCount:   row.ToolCount,
			PostCount:   row.PostCount,
			CommonCount: row.CommonCount,
			CommonTools: row.CommonTools,
			TopTools:    row.TopTools,
			LatestPost:  row.LatestPost,
		})
	}
	if resp.TotalCount > 0 {
		resp.TotalPages = (resp.TotalCount + int64(limit) - 1) / int64(limit)
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}

// GetCommunityToolPages backs "Tool pages" on /community: company pages
// (profiles.is_company) with a playbook or a public stack.
func (h *Handler) GetCommunityToolPages(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Queries.GetCommunityToolPages(r.Context(), db.GetCommunityToolPagesParams{
		ViewerID:  httpx.UserID(r),
		Excluded:  curation.ExcludedUsernames(),
		PageLimit: communityToolPagesLimit,
	})
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to load tool pages", http.StatusInternalServerError)
		return
	}

	out := make([]communityToolPage, 0, len(rows))
	for _, row := range rows {
		out = append(out, communityToolPage{
			ID:          row.ID,
			Username:    row.Username,
			DisplayName: row.DisplayName,
			AvatarURL:   row.AvatarUrl.String,
			PostCount:   row.PostCount,
			IsFollowing: row.IsFollowing,
		})
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(out)
}
