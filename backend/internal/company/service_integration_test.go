package company

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"stackhub.com/stackhub/internal/apperr"
	"stackhub.com/stackhub/internal/apperr/apperrtest"
	"stackhub.com/stackhub/internal/testdb"
	"stackhub.com/stackhub/pkg/db"
)

const migration = "20261204120000_company_pages.sql"

type fixture struct {
	tx      pgx.Tx
	q       *db.Queries
	s       companyService
	company uuid.UUID // a company page, website brightpath.example
	alice   uuid.UUID // a person on brightpath.example
	bob     uuid.UUID // a person on gmail.com
	admin   uuid.UUID
}

func setup(t *testing.T) fixture {
	t.Helper()
	tx := testdb.Rollback(t)
	testdb.ApplyMigration(t, tx, migration)
	f := fixture{tx: tx, q: db.New(tx), s: companyService{db: tx}}
	f.company = testdb.NewProfile(t, tx, "cp-brightpath")
	f.alice = testdb.NewProfile(t, tx, "cp-alice")
	f.bob = testdb.NewProfile(t, tx, "cp-bob")
	f.admin = testdb.NewProfile(t, tx, "cp-admin")
	testdb.Exec(t, tx, `UPDATE auth.users SET email = 'hello@brightpath.example' WHERE id = $1`, f.company)
	testdb.Exec(t, tx, `UPDATE auth.users SET email = 'alice@brightpath.example' WHERE id = $1`, f.alice)
	testdb.Exec(t, tx, `UPDATE auth.users SET email = 'bob@gmail.com' WHERE id = $1`, f.bob)
	testdb.Exec(t, tx, `UPDATE profiles SET website = 'https://www.brightpath.example' WHERE id = $1`, f.company)
	return f
}

func (f fixture) str(t *testing.T, sql string, args ...any) string {
	t.Helper()
	return testdb.Scalar[string](t, f.tx, sql, args...)
}

func (f fixture) verified(t *testing.T, id uuid.UUID) bool {
	t.Helper()
	return testdb.Scalar[bool](t, f.tx, `SELECT company_verified_at IS NOT NULL FROM profiles WHERE id = $1`, id)
}

func mustOK(t *testing.T, name string, err error) {
	t.Helper()
	if err != nil {
		t.Fatalf("%s: %v", name, err)
	}
}

func TestAccountTypeAndVerificationIntegration(t *testing.T) {
	f := setup(t)
	ctx := context.Background()

	// A company needs a website first.
	apperrtest.Want(t, "no website", f.s.setAccountType(ctx, f.bob, "company"),
		apperr.KindInvalid, "Add your company's website to your profile first")

	mustOK(t, "become company", f.s.setAccountType(ctx, f.company, "company"))
	if got := f.str(t, `SELECT status FROM company_verifications WHERE profile_id = $1`, f.company); got != "pending" {
		t.Fatalf("status = %q, want pending", got)
	}
	if got := f.str(t, `SELECT website_domain || ':' || email_domain_match FROM company_verifications WHERE profile_id = $1`, f.company); got != "brightpath.example:true" {
		t.Errorf("evidence = %q", got)
	}
	if f.verified(t, f.company) {
		t.Fatal("declaring must not give the badge")
	}

	// Rejecting needs a reason, then sends it.
	apperrtest.Want(t, "empty reason", f.s.decide(ctx, f.admin, f.company, false, " "), apperr.KindInvalid, "A reason is required")
	mustOK(t, "reject", f.s.decide(ctx, f.admin, f.company, false, "Website is not theirs"))
	if got := f.str(t, `SELECT message FROM notifications WHERE recipient_id = $1 AND type = 'company_rejected'`, f.company); got != "Your company page was not verified: Website is not theirs" {
		t.Errorf("rejection message = %q", got)
	}
	apperrtest.Want(t, "decide twice", f.s.decide(ctx, f.admin, f.company, true, ""), apperr.KindNotFound, "No pending verification for this page")

	// A stranger cannot ask again; the company can.
	apperrtest.Want(t, "stranger re-request", f.s.requestVerification(ctx, f.bob, f.company), apperr.KindForbidden, "Only the company's managers can do this")
	mustOK(t, "request again", f.s.requestVerification(ctx, f.company, f.company))
	mustOK(t, "approve", f.s.decide(ctx, f.admin, f.company, true, ""))
	if !f.verified(t, f.company) {
		t.Fatal("approval must give the badge")
	}

	// A new website sends it back to the queue without the badge.
	testdb.Exec(t, f.tx, `UPDATE profiles SET website = 'https://other.example' WHERE id = $1`, f.company)
	mustOK(t, "reverify", Reverify(ctx, f.q, f.company))
	if f.verified(t, f.company) {
		t.Error("changing the website must remove the badge")
	}
	if got := f.str(t, `SELECT status || ':' || website_domain || ':' || email_domain_match FROM company_verifications WHERE profile_id = $1`, f.company); got != "pending:other.example:false" {
		t.Errorf("after reverify = %q", got)
	}

	// Back to person: badge and request gone.
	mustOK(t, "approve again", f.s.decide(ctx, f.admin, f.company, true, ""))
	mustOK(t, "become person", f.s.setAccountType(ctx, f.company, "person"))
	if f.verified(t, f.company) {
		t.Error("a person has no badge")
	}
	if n := testdb.Scalar[int64](t, f.tx, `SELECT count(*) FROM company_verifications WHERE profile_id = $1`, f.company); n != 0 {
		t.Error("the request must be deleted")
	}
}

func TestTeamIntegration(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	mustOK(t, "become company", f.s.setAccountType(ctx, f.company, "company"))

	team := func() int {
		rows, err := f.q.ListCompanyTeam(ctx, db.ListCompanyTeamParams{Username: "cp-brightpath", Lim: 100})
		mustOK(t, "team", err)
		return len(rows)
	}

	// Invite: only the invited person accepts.
	apperrtest.Want(t, "stranger invites", f.s.invite(ctx, f.bob, f.company, "cp-alice"), apperr.KindForbidden, "Only the company's managers can do this")
	mustOK(t, "invite alice", f.s.invite(ctx, f.company, f.company, "@CP-Alice"))
	apperrtest.Want(t, "company accepts its own invite", f.s.acceptMembership(ctx, f.company, f.company, f.alice), apperr.KindForbidden, "Only the invited person can accept")
	if team() != 0 {
		t.Fatal("a pending invite is not public")
	}
	mustOK(t, "alice accepts", f.s.acceptMembership(ctx, f.alice, f.company, f.alice))
	if team() != 1 {
		t.Fatal("alice should be on the team")
	}

	// Join: only a manager accepts. Alice is a member, not yet a manager.
	mustOK(t, "bob asks", f.s.join(ctx, f.bob, f.company))
	apperrtest.Want(t, "bob accepts himself", f.s.acceptMembership(ctx, f.bob, f.company, f.bob), apperr.KindForbidden, "Only the company's managers can do this")
	apperrtest.Want(t, "member accepts", f.s.acceptMembership(ctx, f.alice, f.company, f.bob), apperr.KindForbidden, "Only the company's managers can do this")
	apperrtest.Want(t, "self promotion", f.s.setRole(ctx, f.alice, f.company, f.alice, "manager"), apperr.KindInvalid, "You can't change your own role")
	mustOK(t, "promote alice", f.s.setRole(ctx, f.company, f.company, f.alice, "manager"))
	mustOK(t, "manager accepts bob", f.s.acceptMembership(ctx, f.alice, f.company, f.bob))
	if team() != 2 {
		t.Fatal("bob should be on the team")
	}

	// A member of a company cannot become a company.
	apperrtest.Want(t, "member becomes company", f.s.setAccountType(ctx, f.alice, "company"),
		apperr.KindConflict, "Leave the company pages you belong to before turning this into a company page")

	// Switching back to person hides the team; switching again shows it, without the badge.
	mustOK(t, "approve", f.s.decide(ctx, f.admin, f.company, true, ""))
	mustOK(t, "become person", f.s.setAccountType(ctx, f.company, "person"))
	if team() != 0 {
		t.Error("the team must be hidden while the page is a person")
	}
	if ok, _ := canManage(ctx, f.q, f.company, f.alice); ok {
		t.Error("nobody manages a page that is not a company")
	}
	mustOK(t, "become company again", f.s.setAccountType(ctx, f.company, "company"))
	if team() != 2 {
		t.Error("the team must come back")
	}
	if f.verified(t, f.company) {
		t.Error("the badge must not come back")
	}

	// Leaving needs no one's agreement.
	mustOK(t, "bob leaves", f.s.removeMember(ctx, f.bob, f.company, f.bob))
	if team() != 1 {
		t.Error("bob should have left")
	}
}

func TestToolLinksIntegration(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	mustOK(t, "become company", f.s.setAccountType(ctx, f.company, "company"))
	tool := testdb.NewTool(t, f.tx, "CP TagPilot", false)
	testdb.Exec(t, f.tx, `INSERT INTO tool_owners (tool_id, profile_id) VALUES ($1, $2)`, tool, f.bob)

	madeBy := func() int {
		rows, err := f.q.ListToolCompanies(ctx, tool)
		mustOK(t, "made by", err)
		return len(rows)
	}

	apperrtest.Want(t, "stranger proposes", f.s.proposeTool(ctx, f.alice, f.company, tool), apperr.KindForbidden,
		"Only a manager of the company or an owner of the tool page can do this")
	mustOK(t, "company proposes", f.s.proposeTool(ctx, f.company, f.company, tool))
	apperrtest.Want(t, "same side again", f.s.proposeTool(ctx, f.company, f.company, tool), apperr.KindConflict, "Already proposed")
	apperrtest.Want(t, "company accepts its own", f.s.acceptTool(ctx, f.company, f.company, tool), apperr.KindForbidden, "Only an owner of the tool page can accept")
	if madeBy() != 0 {
		t.Fatal("a pending link is not public")
	}
	if n := testdb.Scalar[int64](t, f.tx, `SELECT count(*) FROM notifications WHERE recipient_id = $1 AND type = 'company_tool_request'`, f.bob); n != 1 {
		t.Errorf("tool owner notifications = %d, want 1", n)
	}
	mustOK(t, "owner accepts", f.s.acceptTool(ctx, f.bob, f.company, tool))
	if madeBy() != 1 {
		t.Fatal("the link should be public")
	}

	// Hidden while the page is a person.
	mustOK(t, "become person", f.s.setAccountType(ctx, f.company, "person"))
	if madeBy() != 0 {
		t.Error("the link must be hidden while the page is a person")
	}
	mustOK(t, "become company again", f.s.setAccountType(ctx, f.company, "company"))

	// Either side unlinks.
	mustOK(t, "owner unlinks", f.s.removeTool(ctx, f.bob, f.company, tool))
	if madeBy() != 0 {
		t.Error("unlinked")
	}
}
