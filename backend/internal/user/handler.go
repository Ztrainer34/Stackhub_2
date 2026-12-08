package user

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/go-chi/chi"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"stackhub.com/stackhub/internal/company"
	"stackhub.com/stackhub/internal/httpx"
	"stackhub.com/stackhub/internal/notification"
	"stackhub.com/stackhub/internal/pg"
	"stackhub.com/stackhub/internal/storage"
	"stackhub.com/stackhub/internal/validate"
	"stackhub.com/stackhub/pkg/db"
)

// meResponse is the viewer's own profile plus whether they hold the admin role.
// The embedded fields stay at the top level of the JSON.
type meResponse struct {
	db.GetProfileRow
	// IsAdmin exists only here, on the viewer's own profile: admin status is
	// private, so no public profile or other endpoint may return it. It is
	// cosmetic (it shows or hides the /admin link); RequireAdmin enforces.
	IsAdmin bool `json:"is_admin"`
	// CompanyVerification is the viewer's own verification request, if their
	// page is a company that asked for one. Private like is_admin: a public
	// profile shows only company_verified_at (the badge), never the status or
	// the rejection reason.
	CompanyVerification *companyVerification `json:"company_verification"`
}

type companyVerification struct {
	Status          string      `json:"status"`
	RejectionReason pgtype.Text `json:"rejection_reason"`
}

func (h *Handler) GetAuthenticatedUser(w http.ResponseWriter, r *http.Request) {
	userID := httpx.UserID(r)

	user, err := h.Queries.GetProfile(r.Context(), userID)

	if err != nil {
		log.Println(err)
		http.Error(w, "User not found", http.StatusNotFound)
		return
	}

	// A failed lookup must not break /me: the viewer is simply shown as not an
	// admin, and RequireAdmin still decides on the real request.
	isAdmin, err := h.Queries.IsAdmin(r.Context(), userID)
	if err != nil {
		log.Println(err)
		isAdmin = false
	}

	var verification *companyVerification
	if user.AccountType == "company" {
		// No row (never asked) is normal; any other failure is logged and the
		// status is simply left out.
		if v, err := h.Queries.GetCompanyVerification(r.Context(), userID); err == nil {
			verification = &companyVerification{Status: v.Status, RejectionReason: v.RejectionReason}
		} else if !errors.Is(err, pgx.ErrNoRows) {
			log.Println(err)
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(meResponse{GetProfileRow: user, IsAdmin: isAdmin, CompanyVerification: verification})
}

type UpdateProfileForm struct {
	Username *string `json:"username"`
	Bio      *string `json:"bio"`
	Website  *string `json:"website"`
	Company  *string `json:"company"`
	Location *string `json:"location"`
	Linkedin *string `json:"linkedin"`
	Twitter  *string `json:"twitter"`
}

func (h *Handler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	userID := httpx.UserID(r)

	defer r.Body.Close()

	var form UpdateProfileForm
	if err := json.NewDecoder(r.Body).Decode(&form); err != nil {
		log.Println(err)
		http.Error(w, "Failed to read request body", http.StatusBadRequest)
		return
	}

	currentUser, err := h.Queries.GetProfile(r.Context(), userID)
	if err != nil {
		log.Println(err)
		http.Error(w, "User not found", http.StatusNotFound)
		return
	}

	// Validate username if provided
	if form.Username != nil {
		// Usernames are case-insensitive: normalize before validating/storing.
		normalized := strings.ToLower(strings.TrimSpace(*form.Username))
		form.Username = &normalized

		username := normalized

		// Only a CHANGED username is validated and checked for availability.
		// Usernames chosen before the format rule existed stay valid: a user
		// whose name breaks it can still save the rest of their profile, and
		// can only change it to a name that follows the rule.
		if username != currentUser.Username {
			if problem := validate.UsernameProblem(username); problem != "" {
				http.Error(w, problem, http.StatusBadRequest)
				return
			}

			available, err := h.Queries.CheckUsernameAvailable(r.Context(), username)
			if err != nil {
				log.Println(err)
				http.Error(w, "Failed to check username availability", http.StatusInternalServerError)
				return
			}

			if !available {
				http.Error(w, "Username is already taken", http.StatusConflict)
				return
			}
		}
	}

	// Validate website if provided
	if form.Website != nil {
		website := *form.Website
		if website != "" && !strings.HasPrefix(website, "http://") && !strings.HasPrefix(website, "https://") {
			http.Error(w, "Website must start with http:// or https://", http.StatusBadRequest)
			return
		}
	}

	// Validate bio length if provided
	if form.Bio != nil {
		bio := *form.Bio
		if len(bio) > 500 {
			http.Error(w, "Bio must be less than 500 characters", http.StatusBadRequest)
			return
		}
	}

	// Update profile
	params := db.UpdateProfileParams{
		ID:       userID,
		Username: pg.Text(form.Username),
		Bio:      pg.Text(form.Bio),
		Website:  pg.Text(form.Website),
		Company:  pg.Text(form.Company),
		Location: pg.Text(form.Location),
		Linkedin: pg.Text(form.Linkedin),
		Twitter:  pg.Text(form.Twitter),
	}

	// A company page that changes its username or website loses its badge and
	// goes back to verification (company.Reverify), in the same transaction as
	// the change, so the badge can never sit next to a new name or website.
	tx, err := h.DB.Begin(r.Context())
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to update profile", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback(r.Context())
	qtx := h.Queries.WithTx(tx)

	if err := qtx.UpdateProfile(r.Context(), params); err != nil {
		log.Println(err)
		http.Error(w, "Failed to update profile", http.StatusInternalServerError)
		return
	}
	usernameChanged := form.Username != nil && *form.Username != currentUser.Username
	websiteChanged := form.Website != nil && *form.Website != currentUser.Website.String
	if currentUser.AccountType == "company" && (usernameChanged || websiteChanged) {
		if err := company.Reverify(r.Context(), qtx, userID); err != nil {
			log.Println(err)
			http.Error(w, "Failed to update profile", http.StatusInternalServerError)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		log.Println(err)
		http.Error(w, "Failed to update profile", http.StatusInternalServerError)
		return
	}

	// Return updated profile
	updatedUser, err := h.Queries.GetProfile(r.Context(), userID)
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to fetch updated profile", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(updatedUser)
}

func (h *Handler) GetTopRecommendedUsers(w http.ResponseWriter, r *http.Request) {
	userID := httpx.UserID(r)

	// ?offset=N pages through the list 12 at a time ("Show more" on
	// /community). The query has no OFFSET, so fetch offset+12 rows and slice:
	// it ranks every profile by similarity either way, so the cost is the same.
	const pageSize = 12
	const maxOffset = 600
	offset := 0
	if s := r.URL.Query().Get("offset"); s != "" {
		o, err := strconv.Atoi(s)
		if err != nil || o < 0 || o > maxOffset {
			http.Error(w, "Invalid offset", http.StatusBadRequest)
			return
		}
		offset = o
	}

	params := db.GetTopRecommendedUsersParams{
		ID:    userID,
		Limit: int32(offset + pageSize),
	}

	profiles, err := h.Queries.GetTopRecommendedUsers(r.Context(), params)
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to get recommended users", http.StatusInternalServerError)
		return
	}

	if offset >= len(profiles) {
		profiles = []db.GetTopRecommendedUsersRow{}
	} else {
		profiles = profiles[offset:]
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(profiles)
}

func (h *Handler) GetUser(w http.ResponseWriter, r *http.Request) {
	slug := strings.ToLower(chi.URLParam(r, "slug"))

	if slug == "" {
		http.Error(w, "User cannot be empty", http.StatusBadRequest)
		return
	}

	// A signed-in viewer also gets is_following, so the profile page's Follow
	// button renders in the right state rather than always starting at "Follow".
	if viewerID := httpx.UserIDIfPresent(r); viewerID != uuid.Nil {
		user, err := h.Queries.GetProfileWithUsernameAuthenticated(
			r.Context(),
			db.GetProfileWithUsernameAuthenticatedParams{Username: slug, ViewerID: viewerID},
		)
		if err != nil {
			http.Error(w, "Unknown user", http.StatusNotFound)
			return
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(user)
		return
	}

	user, err := h.Queries.GetProfileWithUsername(r.Context(), slug)

	if err != nil {
		http.Error(w, "Unknown user", http.StatusNotFound)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(user)
}

// uploadAvatar stores a profile picture in the bucket and points the profile at
// it. Uploading replaces whatever was there; removing falls back to Gravatar.
func (h *Handler) UploadAvatar(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	userID := httpx.UserID(r)

	img, ok := storage.ReceiveImage(w, r, 5<<20) // 5 MB
	if !ok {
		return
	}
	defer img.File.Close()

	filename := fmt.Sprintf("avatars/%s%s", uuid.NewString(), img.Ext)

	uploader := manager.NewUploader(h.Bucket.Client)
	_, err := uploader.Upload(ctx, &s3.PutObjectInput{
		Bucket:      aws.String(h.Bucket.Name),
		Key:         aws.String(filename),
		Body:        img.File,
		ContentType: aws.String(img.ContentType),
	})
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to upload the image", http.StatusInternalServerError)
		return
	}

	fileURL := h.Bucket.PublicURL(filename)

	err = h.Queries.SetProfileAvatar(ctx, db.SetProfileAvatarParams{
		ID:        userID,
		AvatarUrl: pgtype.Text{String: fileURL, Valid: true},
	})
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to save the picture", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(struct {
		AvatarURL string `json:"avatar_url"`
	}{AvatarURL: fileURL})
}

// removeAvatar clears the uploaded picture. The stored object is left in the
// bucket; the profile simply stops pointing at it and falls back to Gravatar.
func (h *Handler) RemoveAvatar(w http.ResponseWriter, r *http.Request) {
	userID := httpx.UserID(r)

	err := h.Queries.SetProfileAvatar(r.Context(), db.SetProfileAvatarParams{
		ID:        userID,
		AvatarUrl: pgtype.Text{Valid: false},
	})
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to remove the picture", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
}

func (h *Handler) GetUserStats(w http.ResponseWriter, r *http.Request) {
	username := strings.ToLower(chi.URLParam(r, "slug"))
	if username == "" {
		http.Error(w, "Username cannot be empty", http.StatusBadRequest)
		return
	}

	user, err := h.Queries.GetProfileWithUsername(r.Context(), username)
	if err != nil {
		http.Error(w, "User not found", http.StatusNotFound)
		return
	}

	stats, err := h.Queries.GetUserStats(r.Context(), user.ID)
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to fetch user stats", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(stats)
}

// parseFollowPagination parses page/limit query params and returns limit and offset.
func parseFollowPagination(r *http.Request) (limit int, offset int) {
	page := 1
	limit = 20
	if pageStr := r.URL.Query().Get("page"); pageStr != "" {
		if p, err := strconv.Atoi(pageStr); err == nil && p >= 1 {
			page = p
		}
	}
	if limitStr := r.URL.Query().Get("limit"); limitStr != "" {
		if l, err := strconv.Atoi(limitStr); err == nil && l > 0 && l <= 100 {
			limit = l
		}
	}
	offset = (page - 1) * limit
	return limit, offset
}

// writeFollowList renders one page of followers or followees.
//
// Generic because sqlc emits a separate row type per query — ListFollowersRow
// and ListFollowingRow — even though their fields and JSON are identical. A
// type parameter cannot reach a struct field, so each caller passes the total
// from its own first row.
func writeFollowList[T any](w http.ResponseWriter, users []T, totalCount int64, limit int) {
	if users == nil {
		users = []T{}
	}

	totalPages := (totalCount + int64(limit) - 1) / int64(limit)

	response := struct {
		Users      []T   `json:"users"`
		TotalCount int64 `json:"total_count"`
		TotalPages int64 `json:"total_pages"`
	}{
		Users:      users,
		TotalCount: totalCount,
		TotalPages: totalPages,
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(response)
}

func (h *Handler) ListFollowers(w http.ResponseWriter, r *http.Request) {
	username := strings.ToLower(chi.URLParam(r, "slug"))
	if username == "" {
		http.Error(w, "Username cannot be empty", http.StatusBadRequest)
		return
	}

	user, err := h.Queries.GetProfileWithUsername(r.Context(), username)
	if err != nil {
		http.Error(w, "User not found", http.StatusNotFound)
		return
	}

	viewerID := httpx.UserIDIfPresent(r)
	limit, offset := parseFollowPagination(r)

	users, err := h.Queries.ListFollowers(r.Context(), db.ListFollowersParams{
		IsAuthenticated: viewerID != uuid.Nil,
		ViewerID:        viewerID,
		TargetID:        user.ID,
		Lim:             int32(limit),
		Off:             int32(offset),
	})
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to fetch followers", http.StatusInternalServerError)
		return
	}

	var total int64
	if len(users) > 0 {
		total = users[0].TotalCount
	}
	writeFollowList(w, users, total, limit)
}

func (h *Handler) ListFollowing(w http.ResponseWriter, r *http.Request) {
	username := strings.ToLower(chi.URLParam(r, "slug"))
	if username == "" {
		http.Error(w, "Username cannot be empty", http.StatusBadRequest)
		return
	}

	user, err := h.Queries.GetProfileWithUsername(r.Context(), username)
	if err != nil {
		http.Error(w, "User not found", http.StatusNotFound)
		return
	}

	viewerID := httpx.UserIDIfPresent(r)
	limit, offset := parseFollowPagination(r)

	users, err := h.Queries.ListFollowing(r.Context(), db.ListFollowingParams{
		IsAuthenticated: viewerID != uuid.Nil,
		ViewerID:        viewerID,
		TargetID:        user.ID,
		Lim:             int32(limit),
		Off:             int32(offset),
	})
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to fetch following", http.StatusInternalServerError)
		return
	}

	var total int64
	if len(users) > 0 {
		total = users[0].TotalCount
	}
	writeFollowList(w, users, total, limit)
}

func (h *Handler) FollowUser(w http.ResponseWriter, r *http.Request) {
	userID := httpx.UserID(r)

	userIDString := chi.URLParam(r, "user_id")
	followeeID, err := uuid.Parse(userIDString)

	if err != nil {
		log.Println(err)
		http.Error(w, "Malformed user id", http.StatusBadRequest)
		return
	}

	// Prevent users from following themselves
	if userID == followeeID {
		http.Error(w, "Cannot follow yourself", http.StatusBadRequest)
		return
	}

	// Use transaction for follow + notification
	tx, err := h.DB.Begin(r.Context())
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to start transaction", http.StatusInternalServerError)
		return
	}
	defer tx.Rollback(r.Context())

	qtx := h.Queries.WithTx(tx)

	// Follow the user
	followUserParams := db.FollowUserParams{
		FollowerID: userID,
		FolloweeID: followeeID,
	}

	followed, err := qtx.FollowUser(r.Context(), followUserParams)
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to follow user", http.StatusInternalServerError)
		return
	}

	// Notify only on a NEW follow. Repeating the request while already
	// following used to send the followee an email every time.
	emailNotify := false
	actorName, actorUsername := "", ""
	if followed > 0 {
		actorName, actorUsername = notification.ActorNameAndUsername(qtx, r.Context(), userID)
		notificationParams := db.CreateNotificationParams{
			RecipientID: followeeID,
			ActorID:     pg.UUID(userID),
			Type:        "follow",
			EntityID:    pgtype.UUID{Valid: false},
			EntityType:  pgtype.Text{Valid: false},
			Title:       "New follower",
			Message:     fmt.Sprintf("%s is now following you", actorName),
		}

		// Deduplicated per hour, so following and unfollowing in a loop still
		// sends at most one email an hour.
		rows, nerr := qtx.CreateNotification(r.Context(), notificationParams)
		if nerr != nil {
			log.Println(nerr)
			// Don't fail the follow if notification fails
		} else if rows > 0 {
			emailNotify = true
		}
	}

	err = tx.Commit(r.Context())
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to commit transaction", http.StatusInternalServerError)
		return
	}

	if emailNotify && h.Mailer != nil {
		go func(rid uuid.UUID, actor, username string) {
			email, eerr := h.Queries.GetUserEmail(context.Background(), rid)
			if eerr != nil || email == "" {
				log.Println("follow email: could not resolve recipient email:", eerr)
				return
			}
			if err := h.Mailer.SendNewFollower(context.Background(), email, actor, username); err != nil {
				log.Println("follow email:", err)
			}
		}(followeeID, actorName, actorUsername)
	}

	w.WriteHeader(http.StatusOK)
}

func (h *Handler) UnfollowUser(w http.ResponseWriter, r *http.Request) {
	userID := httpx.UserID(r)

	userIDString := chi.URLParam(r, "user_id")
	followeeID, err := uuid.Parse(userIDString)

	if err != nil {
		log.Println(err)
		http.Error(w, "Malformed user id", http.StatusBadRequest)
		return
	}

	unfollowUserParams := db.UnfollowUserParams{
		FollowerID: userID,
		FolloweeID: followeeID,
	}

	err = h.Queries.UnfollowUser(r.Context(), unfollowUserParams)
	if err != nil {
		http.Error(w, "Failed to unfollow user", http.StatusInternalServerError)
		return
	}

	w.WriteHeader(http.StatusOK)
}

// UsernameAvailabilityRequest represents the request for checking username availability
type UsernameAvailabilityRequest struct {
	Username string `json:"username"`
}

// UsernameAvailabilityResponse represents the response for username availability
type UsernameAvailabilityResponse struct {
	Available bool `json:"available"`
}

func (h *Handler) CheckUsernameAvailable(w http.ResponseWriter, r *http.Request) {
	// Usernames are case-insensitive.
	username := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("username")))

	if username == "" {
		http.Error(w, "Username parameter is required", http.StatusBadRequest)
		return
	}
	if problem := validate.UsernameProblem(username); problem != "" {
		http.Error(w, problem, http.StatusBadRequest)
		return
	}

	available, err := h.Queries.CheckUsernameAvailable(r.Context(), username)
	if err != nil {
		log.Println(err)
		http.Error(w, "Failed to check username availability", http.StatusInternalServerError)
		return
	}

	response := UsernameAvailabilityResponse{
		Available: available,
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(response)
}

func (h *Handler) welcomeEmailHook(w http.ResponseWriter, r *http.Request) {
	// 1. Check secret key
	// TODO

	// 2. Extract data
	// TODO

	// 3. Send mail
	// h.Mailer.SendWelcome(r.Context(), )
}
