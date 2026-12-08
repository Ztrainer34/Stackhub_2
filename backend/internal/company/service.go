package company

import (
	"context"
	"errors"
	"fmt"
	"log"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"stackhub.com/stackhub/internal/apperr"
	"stackhub.com/stackhub/internal/pg"
	"stackhub.com/stackhub/pkg/db"
)

// companyService holds the rules for company pages. Handlers read the request,
// call one method and write the response.
type companyService struct {
	db pg.TxBeginner
}

const (
	accountPerson  = "person"
	accountCompany = "company"

	sideCompany = "company"
	sidePerson  = "person"
	sideTool    = "tool"

	statusPending  = "pending"
	statusAccepted = "accepted"

	roleMember  = "member"
	roleManager = "manager"

	maxRejectionReason = 500
)

// freeEmailDomains never count as a match: anyone can have an address there.
var freeEmailDomains = map[string]bool{
	"gmail.com": true, "googlemail.com": true, "outlook.com": true, "hotmail.com": true,
	"live.com": true, "msn.com": true, "yahoo.com": true, "ymail.com": true,
	"icloud.com": true, "me.com": true, "mac.com": true, "aol.com": true,
	"proton.me": true, "protonmail.com": true, "pm.me": true, "gmx.com": true,
	"gmx.net": true, "gmx.de": true, "web.de": true, "mail.com": true,
	"yandex.com": true, "yandex.ru": true, "zoho.com": true, "fastmail.com": true,
	"hey.com": true, "tutanota.com": true, "skynet.be": true, "telenet.be": true,
	"orange.fr": true, "free.fr": true, "laposte.net": true, "hotmail.fr": true,
	"outlook.fr": true, "yahoo.fr": true, "live.be": true, "hotmail.be": true,
}

// ---------------------------------------------------------------------------
// Pure rules
// ---------------------------------------------------------------------------

func validateAccountType(t string) error {
	if t != accountPerson && t != accountCompany {
		return apperr.Invalid("account_type must be person or company")
	}
	return nil
}

func validateRole(role string) error {
	if role != roleMember && role != roleManager {
		return apperr.Invalid("role must be member or manager")
	}
	return nil
}

// validateRejectionReason trims the reason an admin gives when refusing a badge.
// It is sent to the page, so it is required and kept short.
func validateRejectionReason(reason string) (string, error) {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return "", apperr.Invalid("A reason is required")
	}
	if utf8.RuneCountInString(reason) > maxRejectionReason {
		return "", apperr.Invalid(fmt.Sprintf("The reason must be at most %d characters", maxRejectionReason))
	}
	return reason, nil
}

// websiteDomain is the host of a profile's website, lower case, without a port
// or a leading "www.". It is "" when the website is empty or not a web address.
func websiteDomain(website string) string {
	website = strings.TrimSpace(website)
	if website == "" {
		return ""
	}
	if !strings.Contains(website, "://") {
		website = "https://" + website
	}
	u, err := url.Parse(website)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return ""
	}
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	host = strings.TrimPrefix(host, "www.")
	if !strings.Contains(host, ".") {
		return ""
	}
	return host
}

// emailDomain is the part after the last "@", lower case; "" if there is none.
func emailDomain(email string) string {
	at := strings.LastIndex(email, "@")
	if at < 0 || at == len(email)-1 {
		return ""
	}
	return strings.TrimSuffix(strings.ToLower(strings.TrimSpace(email[at+1:])), ".")
}

// domainMatches reports whether an email address is on the website's domain or
// one of its subdomains (or the website is on a subdomain of the email's
// domain). Free providers never match. This is evidence for an admin, not
// proof: the website is typed in by the page owner.
func domainMatches(site, email string) bool {
	ed := emailDomain(email)
	if site == "" || ed == "" || freeEmailDomains[ed] {
		return false
	}
	return ed == site || strings.HasSuffix(ed, "."+site) || strings.HasSuffix(site, "."+ed)
}

// ---------------------------------------------------------------------------
// Shared checks
// ---------------------------------------------------------------------------

func canManage(ctx context.Context, q *db.Queries, companyID, callerID uuid.UUID) (bool, error) {
	ok, err := q.CanManageCompany(ctx, db.CanManageCompanyParams{CompanyID: companyID, CallerID: callerID})
	if err != nil {
		log.Println(err)
		return false, apperr.Internal("Failed to check company access", err)
	}
	return ok, nil
}

func requireManager(ctx context.Context, q *db.Queries, companyID, callerID uuid.UUID) error {
	ok, err := canManage(ctx, q, companyID, callerID)
	if err != nil {
		return err
	}
	if !ok {
		return apperr.Forbidden("Only the company's managers can do this")
	}
	return nil
}

func accountType(ctx context.Context, q *db.Queries, id uuid.UUID) (db.GetAccountTypeRow, error) {
	row, err := q.GetAccountType(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return row, apperr.NotFound("Profile not found")
	}
	if err != nil {
		log.Println(err)
		return row, apperr.Internal("Failed to load profile", err)
	}
	return row, nil
}

// evidence computes what an admin sees next to a verification request: the
// website's domain and whether the company login or one of its managers has an
// email address on it. The addresses themselves never leave this function.
func evidence(ctx context.Context, q *db.Queries, companyID uuid.UUID, website string) (string, bool, error) {
	site := websiteDomain(website)
	emails, err := q.ListCompanyManagerEmails(ctx, companyID)
	if err != nil {
		log.Println(err)
		return "", false, apperr.Internal("Failed to check the email domain", err)
	}
	for _, e := range emails {
		if domainMatches(site, e) {
			return site, true, nil
		}
	}
	return site, false, nil
}

func requestVerificationTx(ctx context.Context, q *db.Queries, companyID uuid.UUID, website string) error {
	site, match, err := evidence(ctx, q, companyID, website)
	if err != nil {
		return err
	}
	if site == "" {
		return apperr.Invalid("Add your company's website to your profile first")
	}
	if err := q.UpsertCompanyVerification(ctx, db.UpsertCompanyVerificationParams{
		ProfileID: companyID, WebsiteDomain: site, EmailDomainMatch: match,
	}); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to request verification", err)
	}
	return nil
}

// notify records an in-app notification. A failure is logged and never fails
// the action that caused it.
func notify(ctx context.Context, q *db.Queries, recipient, actor uuid.UUID, typ string, entity uuid.UUID, entityType, title, message string) {
	if recipient == actor {
		return
	}
	if _, err := q.CreateNotification(ctx, db.CreateNotificationParams{
		RecipientID: recipient,
		ActorID:     pg.UUID(actor),
		Type:        typ,
		EntityID:    pg.UUID(entity),
		EntityType:  pgtype.Text{String: entityType, Valid: true},
		Title:       title,
		Message:     message,
	}); err != nil {
		log.Println(err)
	}
}

func displayName(ctx context.Context, q *db.Queries, id uuid.UUID) string {
	p, err := q.GetProfile(ctx, id)
	if err != nil {
		return "Someone"
	}
	if p.DisplayName != "" {
		return p.DisplayName
	}
	if p.Username != "" {
		return p.Username
	}
	return "Someone"
}

func notifyCompanyManagers(ctx context.Context, q *db.Queries, companyID, actor uuid.UUID, typ string, entity uuid.UUID, entityType, title, message string) {
	ids, err := q.ListCompanyManagerIDs(ctx, companyID)
	if err != nil {
		log.Println(err)
		return
	}
	for _, id := range ids {
		notify(ctx, q, id, actor, typ, entity, entityType, title, message)
	}
}

func notifyToolOwners(ctx context.Context, q *db.Queries, toolID, actor uuid.UUID, typ, title, message string) {
	ids, err := q.ListToolOwnerIDs(ctx, toolID)
	if err != nil {
		log.Println(err)
		return
	}
	for _, id := range ids {
		notify(ctx, q, id, actor, typ, toolID, "tool", title, message)
	}
}

func commit(ctx context.Context, tx pgx.Tx) error {
	if err := tx.Commit(ctx); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to save", err)
	}
	return nil
}

// ---------------------------------------------------------------------------
// Account type and verification
// ---------------------------------------------------------------------------

// setAccountType switches the caller's own profile between person and company.
// Only the profile's own login can do it, never a manager. Becoming a company
// puts the page in the verification queue (no badge until an admin approves).
// Becoming a person drops the badge and the request; the team and tool links
// are kept and hidden until it is a company again.
func (s companyService) setAccountType(ctx context.Context, callerID uuid.UUID, newType string) error {
	if err := validateAccountType(newType); err != nil {
		return err
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	current, err := accountType(ctx, q, callerID)
	if err != nil {
		return err
	}
	if current.AccountType == newType {
		return nil
	}

	if newType == accountCompany {
		member, err := q.IsAcceptedMemberOfAnyCompany(ctx, callerID)
		if err != nil {
			log.Println(err)
			return apperr.Internal("Failed to check memberships", err)
		}
		if member {
			return apperr.Conflict("Leave the company pages you belong to before turning this into a company page")
		}
		if websiteDomain(current.Website.String) == "" {
			return apperr.Invalid("Add your company's website to your profile first")
		}
	}

	if err := q.SetAccountType(ctx, db.SetAccountTypeParams{ID: callerID, AccountType: newType}); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to change the account type", err)
	}
	if newType == accountCompany {
		if err := requestVerificationTx(ctx, q, callerID, current.Website.String); err != nil {
			return err
		}
	} else if err := q.DeleteCompanyVerification(ctx, callerID); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to change the account type", err)
	}
	return commit(ctx, tx)
}

// requestVerification asks again after a rejection. Any manager can.
func (s companyService) requestVerification(ctx context.Context, callerID, companyID uuid.UUID) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	if err := requireManager(ctx, q, companyID, callerID); err != nil {
		return err
	}
	current, err := accountType(ctx, q, companyID)
	if err != nil {
		return err
	}
	if current.CompanyVerifiedAt.Valid {
		return apperr.Conflict("This company page is already verified")
	}
	v, err := q.GetCompanyVerification(ctx, companyID)
	if err == nil && v.Status == statusPending {
		return apperr.Conflict("Verification is already pending")
	} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		log.Println(err)
		return apperr.Internal("Failed to load verification", err)
	}
	if err := requestVerificationTx(ctx, q, companyID, current.Website.String); err != nil {
		return err
	}
	return commit(ctx, tx)
}

// Reverify is called when a company page changes its username or website: a
// verified badge is removed and the page goes back to the queue with fresh
// evidence, as X does on a name change. A pending request gets fresh evidence.
// A rejected or absent request is left alone (the owner asks again). q must be
// in the caller's transaction.
func Reverify(ctx context.Context, q *db.Queries, profileID uuid.UUID) error {
	current, err := q.GetAccountType(ctx, profileID)
	if err != nil {
		log.Println(err)
		return err
	}
	if current.AccountType != accountCompany {
		return nil
	}
	v, err := q.GetCompanyVerification(ctx, profileID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		log.Println(err)
		return err
	}
	if v.Status == "rejected" && !current.CompanyVerifiedAt.Valid {
		return nil
	}
	if err := q.ClearCompanyBadge(ctx, profileID); err != nil {
		log.Println(err)
		return err
	}
	site, match, err := evidence(ctx, q, profileID, current.Website.String)
	if err != nil {
		return err
	}
	if err := q.UpsertCompanyVerification(ctx, db.UpsertCompanyVerificationParams{
		ProfileID: profileID, WebsiteDomain: site, EmailDomainMatch: match,
	}); err != nil {
		log.Println(err)
		return err
	}
	return nil
}

// decide approves or rejects a pending verification. Only the /admin routes
// call it, behind RequireAdmin.
func (s companyService) decide(ctx context.Context, adminID, profileID uuid.UUID, approve bool, reason string) error {
	status := "verified"
	var reasonText pgtype.Text
	if !approve {
		r, err := validateRejectionReason(reason)
		if err != nil {
			return err
		}
		status = "rejected"
		reasonText = pgtype.Text{String: r, Valid: true}
	}

	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	rows, err := q.DecideCompanyVerification(ctx, db.DecideCompanyVerificationParams{
		Status: status, AdminID: pg.UUID(adminID), RejectionReason: reasonText, ProfileID: profileID,
	})
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to save the decision", err)
	}
	if rows == 0 {
		return apperr.NotFound("No pending verification for this page")
	}
	if approve {
		if err := q.SetCompanyVerified(ctx, profileID); err != nil {
			log.Println(err)
			return apperr.Internal("Failed to save the decision", err)
		}
		notify(ctx, q, profileID, adminID, "company_verified", profileID, "company",
			"Company page verified", "Your company page is verified. The badge now shows on your page.")
	} else {
		notify(ctx, q, profileID, adminID, "company_rejected", profileID, "company",
			"Company page not verified", "Your company page was not verified: "+reasonText.String)
	}
	return commit(ctx, tx)
}

// ---------------------------------------------------------------------------
// Team
// ---------------------------------------------------------------------------

func getMember(ctx context.Context, q *db.Queries, companyID, personID uuid.UUID) (*db.GetCompanyMemberRow, error) {
	m, err := q.GetCompanyMember(ctx, db.GetCompanyMemberParams{CompanyID: companyID, PersonID: personID})
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		log.Println(err)
		return nil, apperr.Internal("Failed to load the team", err)
	}
	return &m, nil
}

func acceptMember(ctx context.Context, q *db.Queries, companyID, personID uuid.UUID) error {
	if _, err := q.AcceptCompanyMember(ctx, db.AcceptCompanyMemberParams{CompanyID: companyID, PersonID: personID}); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to accept", err)
	}
	return nil
}

func createMember(ctx context.Context, q *db.Queries, companyID, personID uuid.UUID, side string, by uuid.UUID) error {
	if _, err := q.CreateCompanyMember(ctx, db.CreateCompanyMemberParams{
		CompanyID: companyID, PersonID: personID, RequestedSide: side, RequestedBy: pg.UUID(by),
	}); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to send the request", err)
	}
	return nil
}

// invite: a manager invites a person by username. If that person had already
// asked to join, the invite accepts their request.
func (s companyService) invite(ctx context.Context, callerID, companyID uuid.UUID, username string) error {
	username = strings.ToLower(strings.TrimPrefix(strings.TrimSpace(username), "@"))
	if username == "" {
		return apperr.Invalid("A username is required")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	if err := requireManager(ctx, q, companyID, callerID); err != nil {
		return err
	}
	target, err := q.GetProfileIDByUsername(ctx, username)
	if errors.Is(err, pgx.ErrNoRows) {
		return apperr.NotFound("No one has this username")
	}
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to find the user", err)
	}
	if target.ID == companyID || target.AccountType != accountPerson {
		return apperr.Invalid("Only personal profiles can join a company")
	}

	existing, err := getMember(ctx, q, companyID, target.ID)
	if err != nil {
		return err
	}
	companyName := displayName(ctx, q, companyID)
	switch {
	case existing == nil:
		if err := createMember(ctx, q, companyID, target.ID, sideCompany, callerID); err != nil {
			return err
		}
		notify(ctx, q, target.ID, callerID, "company_member_request", companyID, "company",
			"Team invite", companyName+" invited you to join its team on StackHub")
	case existing.Status == statusAccepted:
		return apperr.Conflict("This person is already on the team")
	case existing.RequestedSide == sideCompany:
		return apperr.Conflict("This person is already invited")
	default:
		if err := acceptMember(ctx, q, companyID, target.ID); err != nil {
			return err
		}
		notify(ctx, q, target.ID, callerID, "company_member_accepted", companyID, "company",
			"Joined a team", companyName+" accepted your request to join its team")
	}
	return commit(ctx, tx)
}

// join: a person asks to join a company. If the company had already invited
// them, this accepts the invite.
func (s companyService) join(ctx context.Context, callerID, companyID uuid.UUID) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	me, err := accountType(ctx, q, callerID)
	if err != nil {
		return err
	}
	if me.AccountType != accountPerson {
		return apperr.Invalid("Only personal profiles can join a company")
	}
	company, err := accountType(ctx, q, companyID)
	if err != nil {
		return err
	}
	if company.AccountType != accountCompany || companyID == callerID {
		return apperr.NotFound("Company page not found")
	}

	existing, err := getMember(ctx, q, companyID, callerID)
	if err != nil {
		return err
	}
	name := displayName(ctx, q, callerID)
	switch {
	case existing == nil:
		if err := createMember(ctx, q, companyID, callerID, sidePerson, callerID); err != nil {
			return err
		}
		notifyCompanyManagers(ctx, q, companyID, callerID, "company_member_request", companyID, "company",
			"Request to join", name+" asks to join your company's team")
	case existing.Status == statusAccepted:
		return apperr.Conflict("You are already on this team")
	case existing.RequestedSide == sidePerson:
		return apperr.Conflict("You already asked to join")
	default:
		if err := acceptMember(ctx, q, companyID, callerID); err != nil {
			return err
		}
		notifyCompanyManagers(ctx, q, companyID, callerID, "company_member_accepted", companyID, "company",
			"New team member", name+" accepted the invite to your company's team")
	}
	return commit(ctx, tx)
}

// acceptMembership: only the side that did not ask can accept.
func (s companyService) acceptMembership(ctx context.Context, callerID, companyID, personID uuid.UUID) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	m, err := getMember(ctx, q, companyID, personID)
	if err != nil {
		return err
	}
	if m == nil || m.Status != statusPending {
		return apperr.NotFound("No pending request")
	}

	if m.RequestedSide == sideCompany {
		// An invite: only the invited person accepts, while still a person and
		// while the page is still a company.
		if callerID != personID {
			return apperr.Forbidden("Only the invited person can accept")
		}
		me, err := accountType(ctx, q, callerID)
		if err != nil {
			return err
		}
		company, err := accountType(ctx, q, companyID)
		if err != nil {
			return err
		}
		if me.AccountType != accountPerson || company.AccountType != accountCompany {
			return apperr.Conflict("This invite can no longer be accepted")
		}
		if err := acceptMember(ctx, q, companyID, personID); err != nil {
			return err
		}
		notifyCompanyManagers(ctx, q, companyID, callerID, "company_member_accepted", companyID, "company",
			"New team member", displayName(ctx, q, callerID)+" accepted the invite to your company's team")
	} else {
		// A join request: a manager of the company accepts.
		if err := requireManager(ctx, q, companyID, callerID); err != nil {
			return err
		}
		person, err := accountType(ctx, q, personID)
		if err != nil {
			return err
		}
		if person.AccountType != accountPerson {
			return apperr.Conflict("This request can no longer be accepted")
		}
		if err := acceptMember(ctx, q, companyID, personID); err != nil {
			return err
		}
		notify(ctx, q, personID, callerID, "company_member_accepted", companyID, "company",
			"Joined a team", displayName(ctx, q, companyID)+" accepted your request to join its team")
	}
	return commit(ctx, tx)
}

// removeMember: the person can leave, a manager can remove anyone. This also
// declines or cancels a pending request.
func (s companyService) removeMember(ctx context.Context, callerID, companyID, personID uuid.UUID) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	if callerID != personID {
		if err := requireManager(ctx, q, companyID, callerID); err != nil {
			return err
		}
	}
	rows, err := q.DeleteCompanyMember(ctx, db.DeleteCompanyMemberParams{CompanyID: companyID, PersonID: personID})
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to remove", err)
	}
	if rows == 0 {
		return apperr.NotFound("Not on this team")
	}
	return commit(ctx, tx)
}

// setRole: a manager changes another accepted member's role. Nobody changes
// their own role, so a member can never promote themself.
func (s companyService) setRole(ctx context.Context, callerID, companyID, personID uuid.UUID, role string) error {
	if err := validateRole(role); err != nil {
		return err
	}
	if callerID == personID {
		return apperr.Invalid("You can't change your own role")
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	if err := requireManager(ctx, q, companyID, callerID); err != nil {
		return err
	}
	rows, err := q.SetCompanyMemberRole(ctx, db.SetCompanyMemberRoleParams{CompanyID: companyID, PersonID: personID, Role: role})
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to change the role", err)
	}
	if rows == 0 {
		return apperr.NotFound("Not an accepted member of this team")
	}
	return commit(ctx, tx)
}

// ---------------------------------------------------------------------------
// Tool links
// ---------------------------------------------------------------------------

func toolName(ctx context.Context, q *db.Queries, toolID uuid.UUID) (string, error) {
	name, err := q.GetToolName(ctx, toolID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", apperr.NotFound("Tool not found")
	}
	if err != nil {
		log.Println(err)
		return "", apperr.Internal("Failed to load the tool", err)
	}
	return name, nil
}

func ownsTool(ctx context.Context, q *db.Queries, toolID, callerID uuid.UUID) (bool, error) {
	ok, err := q.IsToolOwner(ctx, db.IsToolOwnerParams{ToolID: toolID, ProfileID: callerID})
	if err != nil {
		log.Println(err)
		return false, apperr.Internal("Failed to check tool ownership", err)
	}
	return ok, nil
}

// proposeTool links a company and a tool it makes. A company manager proposes
// from the company side, a tool owner from the tool side; someone who is both
// links them at once. A pending proposal from the other side is accepted.
func (s companyService) proposeTool(ctx context.Context, callerID, companyID, toolID uuid.UUID) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	tName, err := toolName(ctx, q, toolID)
	if err != nil {
		return err
	}
	manages, err := canManage(ctx, q, companyID, callerID)
	if err != nil {
		return err
	}
	owns, err := ownsTool(ctx, q, toolID, callerID)
	if err != nil {
		return err
	}
	if !manages && !owns {
		return apperr.Forbidden("Only a manager of the company or an owner of the tool page can do this")
	}
	company, err := accountType(ctx, q, companyID)
	if err != nil {
		return err
	}
	if company.AccountType != accountCompany {
		return apperr.NotFound("Company page not found")
	}

	existing, err := q.GetCompanyTool(ctx, db.GetCompanyToolParams{CompanyID: companyID, ToolID: toolID})
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		log.Println(err)
		return apperr.Internal("Failed to load the link", err)
	}
	companyName := displayName(ctx, q, companyID)

	if err == nil {
		otherSide := (existing.RequestedSide == sideCompany && owns) || (existing.RequestedSide == sideTool && manages)
		switch {
		case existing.Status == statusAccepted:
			return apperr.Conflict("Already linked")
		case !otherSide:
			return apperr.Conflict("Already proposed")
		}
		if _, err := q.AcceptCompanyTool(ctx, db.AcceptCompanyToolParams{CompanyID: companyID, ToolID: toolID}); err != nil {
			log.Println(err)
			return apperr.Internal("Failed to accept", err)
		}
		s.notifyToolAccepted(ctx, q, callerID, companyID, toolID, existing.RequestedSide, companyName, tName)
		return commit(ctx, tx)
	}

	side, status := sideTool, statusPending
	if manages {
		side = sideCompany
	}
	if manages && owns {
		status = statusAccepted
	}
	if _, err := q.CreateCompanyTool(ctx, db.CreateCompanyToolParams{
		CompanyID: companyID, ToolID: toolID, Status: status, RequestedSide: side, RequestedBy: pg.UUID(callerID),
	}); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to propose the link", err)
	}
	if status == statusPending {
		if side == sideCompany {
			notifyToolOwners(ctx, q, toolID, callerID, "company_tool_request",
				"Company link request", companyName+" says it makes "+tName+". Accept or decline on the tool page.")
		} else {
			notifyCompanyManagers(ctx, q, companyID, callerID, "company_tool_request", companyID, "company",
				"Tool link request", "The owner of "+tName+" wants to link it to your company page")
		}
	}
	return commit(ctx, tx)
}

func (s companyService) notifyToolAccepted(ctx context.Context, q *db.Queries, callerID, companyID, toolID uuid.UUID, requestedSide, companyName, tName string) {
	msg := companyName + " and " + tName + " are now linked"
	if requestedSide == sideCompany {
		notifyCompanyManagers(ctx, q, companyID, callerID, "company_tool_accepted", companyID, "company", "Tool linked", msg)
	} else {
		notifyToolOwners(ctx, q, toolID, callerID, "company_tool_accepted", "Company linked", msg)
	}
}

// acceptTool: only the side that did not propose can accept.
func (s companyService) acceptTool(ctx context.Context, callerID, companyID, toolID uuid.UUID) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	existing, err := q.GetCompanyTool(ctx, db.GetCompanyToolParams{CompanyID: companyID, ToolID: toolID})
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && existing.Status != statusPending) {
		return apperr.NotFound("No pending link")
	}
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to load the link", err)
	}
	if existing.RequestedSide == sideCompany {
		owns, err := ownsTool(ctx, q, toolID, callerID)
		if err != nil {
			return err
		}
		if !owns {
			return apperr.Forbidden("Only an owner of the tool page can accept")
		}
		company, err := accountType(ctx, q, companyID)
		if err != nil {
			return err
		}
		if company.AccountType != accountCompany {
			return apperr.Conflict("This link can no longer be accepted")
		}
	} else if err := requireManager(ctx, q, companyID, callerID); err != nil {
		return err
	}
	tName, err := toolName(ctx, q, toolID)
	if err != nil {
		return err
	}
	if _, err := q.AcceptCompanyTool(ctx, db.AcceptCompanyToolParams{CompanyID: companyID, ToolID: toolID}); err != nil {
		log.Println(err)
		return apperr.Internal("Failed to accept", err)
	}
	s.notifyToolAccepted(ctx, q, callerID, companyID, toolID, existing.RequestedSide, displayName(ctx, q, companyID), tName)
	return commit(ctx, tx)
}

// removeTool: either side can unlink, decline or cancel.
func (s companyService) removeTool(ctx context.Context, callerID, companyID, toolID uuid.UUID) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to start transaction", err)
	}
	defer tx.Rollback(ctx)
	q := db.New(tx)

	manages, err := canManage(ctx, q, companyID, callerID)
	if err != nil {
		return err
	}
	if !manages {
		owns, err := ownsTool(ctx, q, toolID, callerID)
		if err != nil {
			return err
		}
		if !owns {
			return apperr.Forbidden("Only a manager of the company or an owner of the tool page can do this")
		}
	}
	rows, err := q.DeleteCompanyTool(ctx, db.DeleteCompanyToolParams{CompanyID: companyID, ToolID: toolID})
	if err != nil {
		log.Println(err)
		return apperr.Internal("Failed to unlink", err)
	}
	if rows == 0 {
		return apperr.NotFound("No such link")
	}
	return commit(ctx, tx)
}
