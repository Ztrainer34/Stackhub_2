package stack

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"stackhub.com/stackhub/internal/curation"
	"stackhub.com/stackhub/internal/httpx"
	"stackhub.com/stackhub/pkg/db"
)

const (
	defaultExploreLimit = 24
	maxExploreLimit     = 48
	// Tools plus categories in one search. More is not a real search, and each
	// one adds work to the query.
	maxExploreConditions = 10
	maxExploreSearchLen  = 100
	exploreTimeout       = 5 * time.Second
)

// exploreLists are the lists a search can look in, in display order. "saved"
// is the watchlist ("Save for later" in the UI). Custom stacks do not exist yet.
var exploreLists = []string{"active", "saved", "old"}

// savedListIsPublic lets searches look in "Saved for later". Off: profiles
// called that list private until Nov 2026, and a search would answer "who saved
// this tool?" for what was saved then. While off, in=saved is ignored. Flip this
// and SHOW_SAVED_FOR_LATER in frontend/lib/stacks/config.ts together.
var savedListIsPublic = false

var exploreSorts = map[string]bool{"match": true, "playbooks": true, "updated": true, "size": true}

// exploreSizes maps the "Stack size" chips to a tool range of the active stack.
var exploreSizes = map[string][2]int32{
	"":     {0, 1 << 30},
	"1-5":  {1, 5},
	"6-15": {6, 15},
	"16+":  {16, 1 << 30},
}

type exploreStack struct {
	ID           uuid.UUID       `json:"id"`
	Username     string          `json:"username"`
	DisplayName  string          `json:"display_name"`
	Bio          string          `json:"bio"`
	AvatarURL    string          `json:"avatar_url"`
	IsCompany    bool            `json:"is_company"`
	ToolCount    int32           `json:"tool_count"`
	PostCount    int32           `json:"post_count"`
	UpdatedAt    *time.Time      `json:"updated_at"`
	MatchedLists []string        `json:"matched_lists"`
	ShownList    string          `json:"shown_list"`
	ShownCount   int32           `json:"shown_count"`
	Tools        json.RawMessage `json:"tools"`
}

type exploreResponse struct {
	Stacks     []exploreStack `json:"stacks"`
	TotalCount int64          `json:"total_count"`
	TotalPages int64          `json:"total_pages"`
	Page       int            `json:"page"`
}

// splitList reads a comma-separated query parameter, trimmed, without blanks.
func splitList(raw string) []string {
	var out []string
	for _, part := range strings.Split(raw, ",") {
		if p := strings.TrimSpace(part); p != "" {
			out = append(out, p)
		}
	}
	return out
}

// exploreParams turns the query string into query parameters. ok is false (and
// msg says why) for a malformed tool or category id, or too many conditions.
// Everything else falls back to its default.
func exploreParams(r *http.Request) (p db.ExploreStacksParams, page int, msg string, ok bool) {
	q := r.URL.Query()

	p.ToolIds = []uuid.UUID{}
	seenTool := map[uuid.UUID]bool{}
	for _, raw := range splitList(q.Get("tool")) {
		id, err := uuid.Parse(raw)
		if err != nil {
			return p, 0, "Malformed tool id", false
		}
		if !seenTool[id] {
			seenTool[id] = true
			p.ToolIds = append(p.ToolIds, id)
		}
	}

	p.CategoryIds = []int32{}
	seenCat := map[int32]bool{}
	for _, raw := range splitList(q.Get("category")) {
		n, err := strconv.ParseInt(raw, 10, 32)
		if err != nil || n <= 0 {
			return p, 0, "Malformed category id", false
		}
		if !seenCat[int32(n)] {
			seenCat[int32(n)] = true
			p.CategoryIds = append(p.CategoryIds, int32(n))
		}
	}
	if len(p.ToolIds)+len(p.CategoryIds) > maxExploreConditions {
		return p, 0, "Too many tools and categories", false
	}

	p.MatchAll = q.Get("match") != "any"

	wanted := map[string]bool{}
	for _, l := range splitList(q.Get("in")) {
		wanted[l] = true
	}
	p.Lists = []string{}
	for _, l := range exploreLists {
		if l == "saved" && !savedListIsPublic {
			continue
		}
		if wanted[l] {
			p.Lists = append(p.Lists, l)
		}
	}
	if len(p.Lists) == 0 {
		p.Lists = []string{"active"}
	}

	if t := q.Get("type"); t == "person" || t == "company" {
		p.ProfileType = t
	}

	size, known := exploreSizes[q.Get("size")]
	if !known {
		size = exploreSizes[""]
	}
	p.MinTools, p.MaxTools = size[0], size[1]

	// Postgres rejects invalid UTF-8 and NUL in text, so both are dropped first.
	p.Search = strings.ReplaceAll(strings.ToValidUTF8(q.Get("q"), ""), "\x00", "")
	p.Search = strings.TrimSpace(p.Search)
	if rs := []rune(p.Search); len(rs) > maxExploreSearchLen {
		p.Search = string(rs[:maxExploreSearchLen])
	}
	// ILIKE wildcards in the search are matched literally.
	p.Search = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(p.Search)

	p.Sort = q.Get("sort")
	if !exploreSorts[p.Sort] {
		p.Sort = "match"
	}

	limit := httpx.IntParam(r, "limit", defaultExploreLimit, 1, maxExploreLimit)
	page = httpx.IntParam(r, "page", 1, 1, 10000)
	p.PageLimit = int32(limit)
	p.PageOffset = int32((page - 1) * limit)
	p.Excluded = curation.ExcludedUsernames()
	return p, page, "", true
}

// ExploreStacks backs /stacks: people and company pages filtered by the tools
// (or subcategories) in their stacks. Public: it shows only what public
// profiles already show. Role, location, switched tools, experience levels and
// custom stacks are not here yet (paid or not built).
func (h *Handler) ExploreStacks(w http.ResponseWriter, r *http.Request) {
	params, page, msg, ok := exploreParams(r)
	if !ok {
		http.Error(w, msg, http.StatusBadRequest)
		return
	}

	// Anonymous and reads every stack: a slow one must not keep a pool
	// connection for as long as the caller waits.
	ctx, cancel := context.WithTimeout(r.Context(), exploreTimeout)
	defer cancel()
	rows, err := h.Queries.ExploreStacks(ctx, params)
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to explore stacks", http.StatusInternalServerError)
		return
	}

	resp := exploreResponse{Stacks: make([]exploreStack, 0, len(rows)), Page: page}
	for _, row := range rows {
		resp.TotalCount = row.TotalCount
		var updated *time.Time
		if row.UpdatedAt.Valid {
			t := row.UpdatedAt.Time
			updated = &t
		}
		lists := row.MatchedLists
		if lists == nil {
			lists = []string{}
		}
		resp.Stacks = append(resp.Stacks, exploreStack{
			ID:           row.ID,
			Username:     row.Username,
			DisplayName:  row.DisplayName,
			Bio:          row.Bio.String,
			AvatarURL:    row.AvatarUrl.String,
			IsCompany:    row.IsCompany,
			ToolCount:    row.ToolCount,
			PostCount:    row.PostCount,
			UpdatedAt:    updated,
			MatchedLists: lists,
			ShownList:    row.ShownList,
			ShownCount:   row.ShownCount,
			Tools:        row.Tools,
		})
	}
	if resp.TotalCount > 0 {
		resp.TotalPages = (resp.TotalCount + int64(params.PageLimit) - 1) / int64(params.PageLimit)
	}

	httpx.CachePublic(w, 60, 300)
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}
