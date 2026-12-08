package company

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/go-chi/chi"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"stackhub.com/stackhub/internal/apperr"
	"stackhub.com/stackhub/internal/httpx"
	"stackhub.com/stackhub/pkg/db"
)

func writeJSON(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Println(err)
	}
}

func urlUUID(r *http.Request, name string) (uuid.UUID, error) {
	id, err := uuid.Parse(chi.URLParam(r, name))
	if err != nil {
		return uuid.Nil, apperr.Invalid("Malformed " + strings.ReplaceAll(name, "_", " "))
	}
	return id, nil
}

func decode(r *http.Request, v any) error {
	defer r.Body.Close()
	if err := json.NewDecoder(r.Body).Decode(v); err != nil {
		return apperr.Invalid("Failed to read request body")
	}
	return nil
}

// empty turns a nil slice into [] so the client always gets a JSON array.
func empty[T any](xs []T) []T {
	if xs == nil {
		return []T{}
	}
	return xs
}

// ---------------------------------------------------------------------------
// Signed-in caller
// ---------------------------------------------------------------------------

// SetAccountType: PUT /me/account-type {"account_type": "person"|"company"}.
func (h *Handler) SetAccountType(w http.ResponseWriter, r *http.Request) {
	var body struct {
		AccountType string `json:"account_type"`
	}
	if err := decode(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if err := h.service().setAccountType(r.Context(), httpx.UserID(r), body.AccountType); err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ListMyCompanies: GET /me/companies, the caller's own memberships, pending too.
func (h *Handler) ListMyCompanies(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Queries.ListMyCompanyMemberships(r.Context(), httpx.UserID(r))
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load companies", err))
		return
	}
	writeJSON(w, empty(rows))
}

// ListManagedCompanies: GET /me/managed-companies, the company pages the
// caller can manage (their own, if it is one, then those they manage).
func (h *Handler) ListManagedCompanies(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Queries.ListManagedCompanies(r.Context(), httpx.UserID(r))
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load companies", err))
		return
	}
	writeJSON(w, empty(rows))
}

// RequestVerification: POST /company/{id}/verification.
func (h *Handler) RequestVerification(w http.ResponseWriter, r *http.Request) {
	companyID, err := urlUUID(r, "id")
	if err == nil {
		err = h.service().requestVerification(r.Context(), httpx.UserID(r), companyID)
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

type manageResponse struct {
	Members []db.ListCompanyMembersForManagerRow `json:"members"`
	Tools   []db.ListCompanyToolsForManagerRow   `json:"tools"`
}

// GetManageView: GET /company/{id}/manage, everything a manager sees: members
// with roles and pending requests both ways, and tool links in every state.
func (h *Handler) GetManageView(w http.ResponseWriter, r *http.Request) {
	companyID, err := urlUUID(r, "id")
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if err := requireManager(r.Context(), h.Queries, companyID, httpx.UserID(r)); err != nil {
		httpx.WriteError(w, err)
		return
	}
	members, err := h.Queries.ListCompanyMembersForManager(r.Context(), companyID)
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load the team", err))
		return
	}
	tools, err := h.Queries.ListCompanyToolsForManager(r.Context(), companyID)
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load tool links", err))
		return
	}
	writeJSON(w, manageResponse{Members: empty(members), Tools: empty(tools)})
}

// InviteMember: POST /company/{id}/members {"username": "..."}.
func (h *Handler) InviteMember(w http.ResponseWriter, r *http.Request) {
	companyID, err := urlUUID(r, "id")
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	var body struct {
		Username string `json:"username"`
	}
	if err := decode(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if err := h.service().invite(r.Context(), httpx.UserID(r), companyID, body.Username); err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// JoinCompany: POST /company/{id}/join.
func (h *Handler) JoinCompany(w http.ResponseWriter, r *http.Request) {
	companyID, err := urlUUID(r, "id")
	if err == nil {
		err = h.service().join(r.Context(), httpx.UserID(r), companyID)
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) memberIDs(r *http.Request) (uuid.UUID, uuid.UUID, error) {
	companyID, err := urlUUID(r, "id")
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	personID, err := urlUUID(r, "person_id")
	return companyID, personID, err
}

// AcceptMember: POST /company/{id}/members/{person_id}/accept.
func (h *Handler) AcceptMember(w http.ResponseWriter, r *http.Request) {
	companyID, personID, err := h.memberIDs(r)
	if err == nil {
		err = h.service().acceptMembership(r.Context(), httpx.UserID(r), companyID, personID)
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// RemoveMember: DELETE /company/{id}/members/{person_id}. Leave, remove,
// decline or cancel.
func (h *Handler) RemoveMember(w http.ResponseWriter, r *http.Request) {
	companyID, personID, err := h.memberIDs(r)
	if err == nil {
		err = h.service().removeMember(r.Context(), httpx.UserID(r), companyID, personID)
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// SetMemberRole: PUT /company/{id}/members/{person_id}/role {"role": "member"|"manager"}.
func (h *Handler) SetMemberRole(w http.ResponseWriter, r *http.Request) {
	companyID, personID, err := h.memberIDs(r)
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	var body struct {
		Role string `json:"role"`
	}
	if err := decode(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if err := h.service().setRole(r.Context(), httpx.UserID(r), companyID, personID, body.Role); err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *Handler) toolIDs(r *http.Request) (uuid.UUID, uuid.UUID, error) {
	companyID, err := urlUUID(r, "id")
	if err != nil {
		return uuid.Nil, uuid.Nil, err
	}
	toolID, err := urlUUID(r, "tool_id")
	return companyID, toolID, err
}

// ProposeTool: POST /company/{id}/tools/{tool_id}.
func (h *Handler) ProposeTool(w http.ResponseWriter, r *http.Request) {
	companyID, toolID, err := h.toolIDs(r)
	if err == nil {
		err = h.service().proposeTool(r.Context(), httpx.UserID(r), companyID, toolID)
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// AcceptTool: POST /company/{id}/tools/{tool_id}/accept.
func (h *Handler) AcceptTool(w http.ResponseWriter, r *http.Request) {
	companyID, toolID, err := h.toolIDs(r)
	if err == nil {
		err = h.service().acceptTool(r.Context(), httpx.UserID(r), companyID, toolID)
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// RemoveTool: DELETE /company/{id}/tools/{tool_id}.
func (h *Handler) RemoveTool(w http.ResponseWriter, r *http.Request) {
	companyID, toolID, err := h.toolIDs(r)
	if err == nil {
		err = h.service().removeTool(r.Context(), httpx.UserID(r), companyID, toolID)
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ListToolCompanyLinks: GET /tool/{id}/company-links, for the tool page's
// owners only: every link in every state.
func (h *Handler) ListToolCompanyLinks(w http.ResponseWriter, r *http.Request) {
	toolID, err := urlUUID(r, "id")
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	owns, err := ownsTool(r.Context(), h.Queries, toolID, httpx.UserID(r))
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	if !owns {
		httpx.WriteError(w, apperr.Forbidden("Only an owner of the tool page can see this"))
		return
	}
	rows, err := h.Queries.ListToolCompanyLinksForOwner(r.Context(), toolID)
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load company links", err))
		return
	}
	writeJSON(w, empty(rows))
}

// ---------------------------------------------------------------------------
// Public
// ---------------------------------------------------------------------------

// ListTeam: GET /user/{slug}/team?page=&limit=, accepted members of a company
// page, in the followers list's shape ({users, total_count, total_pages}). Its
// is_following depends on the viewer, so it is never shared-cached.
func (h *Handler) ListTeam(w http.ResponseWriter, r *http.Request) {
	page, limit := 1, 20
	if p, err := strconv.Atoi(r.URL.Query().Get("page")); err == nil && p >= 1 {
		page = p
	}
	if l, err := strconv.Atoi(r.URL.Query().Get("limit")); err == nil && l > 0 && l <= 100 {
		limit = l
	}
	viewerID := httpx.UserIDIfPresent(r)
	rows, err := h.Queries.ListCompanyTeam(r.Context(), db.ListCompanyTeamParams{
		IsAuthenticated: viewerID != uuid.Nil,
		ViewerID:        viewerID,
		Username:        strings.ToLower(chi.URLParam(r, "slug")),
		Lim:             int32(limit),
		Off:             int32((page - 1) * limit),
	})
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load the team", err))
		return
	}
	var total int64
	if len(rows) > 0 {
		total = rows[0].TotalCount
	}
	writeJSON(w, struct {
		Users      []db.ListCompanyTeamRow `json:"users"`
		TotalCount int64                   `json:"total_count"`
		TotalPages int64                   `json:"total_pages"`
	}{empty(rows), total, (total + int64(limit) - 1) / int64(limit)})
}

// ListPersonCompanies: GET /user/{slug}/companies, the "Works at" list.
func (h *Handler) ListPersonCompanies(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Queries.ListPersonCompanies(r.Context(), strings.ToLower(chi.URLParam(r, "slug")))
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load companies", err))
		return
	}
	writeJSON(w, empty(rows))
}

// ListCompanyTools: GET /user/{slug}/company-tools, "Tools we make".
func (h *Handler) ListCompanyTools(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Queries.ListCompanyTools(r.Context(), strings.ToLower(chi.URLParam(r, "slug")))
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load tools", err))
		return
	}
	writeJSON(w, empty(rows))
}

// ListToolCompanies: GET /tool/{id}/companies, "Made by" on a tool page.
func (h *Handler) ListToolCompanies(w http.ResponseWriter, r *http.Request) {
	toolID, err := urlUUID(r, "id")
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	rows, err := h.Queries.ListToolCompanies(r.Context(), toolID)
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load companies", err))
		return
	}
	writeJSON(w, empty(rows))
}

// AutocompleteCompany: GET /company/autocomplete?q=..., company pages only.
func (h *Handler) AutocompleteCompany(w http.ResponseWriter, r *http.Request) {
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	if q == "" {
		writeJSON(w, []db.AutocompleteCompanyRow{})
		return
	}
	// ILIKE wildcards in the user's text would widen the match: escape them.
	q = strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(q)
	rows, err := h.Queries.AutocompleteCompany(r.Context(), pgtype.Text{String: q, Valid: true})
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to search companies", err))
		return
	}
	writeJSON(w, empty(rows))
}

// ---------------------------------------------------------------------------
// Admin (behind RequireAdmin in routes.go)
// ---------------------------------------------------------------------------

// ListPendingVerifications: GET /admin/company-verifications.
func (h *Handler) ListPendingVerifications(w http.ResponseWriter, r *http.Request) {
	rows, err := h.Queries.ListPendingCompanyVerifications(r.Context())
	if err != nil {
		httpx.WriteError(w, apperr.Internal("Failed to load verifications", err))
		return
	}
	writeJSON(w, empty(rows))
}

// ApproveVerification: POST /admin/company-verifications/{profile_id}/approve.
func (h *Handler) ApproveVerification(w http.ResponseWriter, r *http.Request) {
	profileID, err := urlUUID(r, "profile_id")
	if err == nil {
		err = h.service().decide(r.Context(), httpx.UserID(r), profileID, true, "")
	}
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// RejectVerification: POST /admin/company-verifications/{profile_id}/reject {"reason": "..."}.
func (h *Handler) RejectVerification(w http.ResponseWriter, r *http.Request) {
	profileID, err := urlUUID(r, "profile_id")
	if err != nil {
		httpx.WriteError(w, err)
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if err := decode(r, &body); err != nil {
		httpx.WriteError(w, err)
		return
	}
	if err := h.service().decide(r.Context(), httpx.UserID(r), profileID, false, body.Reason); err != nil {
		httpx.WriteError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
