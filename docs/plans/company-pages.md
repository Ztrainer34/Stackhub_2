# Plan: Company pages (company profiles vs person profiles)

Status: decisions settled, not started. Date: 2026-12-04.

## Goal

- A profile can be a **person** or a **company** (Delhaize, PwC, a GTM / SEO /
  ad agency). A company page keeps everything a profile has (stack, playbooks,
  follows) and gains its own features: a verified badge, a team, links to the
  tools it makes.
- Reporting can tell company activity apart from person activity, and trusted
  numbers count **verified** companies only.
- Tool pages stay what they are (no stack, no own playbooks). A company page can
  be linked to a tool page, but never automatically.

## Decisions (agreed 2026-12-04)

| Question | Decision |
|---|---|
| Who sets "company"? | The owner, with a toggle. Declaring puts the page in a verification queue. |
| Badge | Only once an admin has verified it, the way X and LinkedIn do it. Granted only on `/admin`, never by the owner. |
| How verified? | Both methods: a work-email domain check is shown as evidence, then an admin checks by hand. (Interpretation: see open decision 3.) |
| Switch a verified company back to person | The badge is lost. Team and tool links are kept but hidden, and show again if the page becomes a company again. Switching to company again means verifying again. |
| Employees | Optional. One side requests, the other accepts (LinkedIn-style), from either side. Never one-sided. Either side can remove the link alone. |
| Managers | A company page can have several managers. |
| Company ↔ tool page | Optional. Proposed by one side (a company manager or a tool owner) and accepted by the other. |

## The constraint that shapes the design

`profiles.id` **is** `auth.users.id`: one profile = one login. So a company page
is a login of its own, typically a shared work address (marketing@company). Its
stack and playbooks are written through that login, because every write
endpoint uses `httpx.UserID(r)` as the author / owner.

"Several managers" therefore means other people's accounts acting **for** the
company. Doing that for stack and playbooks ("act as") touches every write
endpoint and the security boundary, so it is split out:

- **Phase 1 (this plan):** managers handle the company-only parts: verification
  request, team, tool links. Stack, playbooks and profile fields are still
  edited from the company's own login. The company login is always a manager,
  so a company can never be locked out.
- **Phase 2 (separate plan, later):** managers edit the company's stack and
  playbooks while signed in as themselves (see the end of this document).

## Phase 1: data model

Migration `backend/db/migrations/20261204120000_company_pages.sql`:

1. `profiles`:
   - `account_type text NOT NULL DEFAULT 'person' CHECK (account_type IN ('person','company'))`
   - `company_verified_at timestamptz` (NULL = no badge). Public. Only the admin
     endpoint sets it. It is cleared when the badge is lost.
   - Partial index on `account_type = 'company'` (autocomplete, reporting).
2. `company_verifications` (admin-only, the same treatment as `admins`: RLS with
   no policies, no `anon` / `authenticated` grants):
   - `profile_id uuid PK REFERENCES profiles ON DELETE CASCADE`
   - `status text CHECK (status IN ('pending','verified','rejected'))`
   - `website_domain text`, `email_domain_match boolean`. **Domains only, never
     the email address.**
   - `requested_at`, `decided_at`, `decided_by uuid REFERENCES profiles ON DELETE SET NULL`, `rejection_reason text`
3. `company_members`:
   - `company_id`, `person_id` (both `REFERENCES profiles ON DELETE CASCADE`), PK on the pair
   - `role text CHECK (role IN ('member','manager')) DEFAULT 'member'`
   - `status text CHECK (status IN ('pending','accepted'))`
   - `requested_by uuid` (which side asked), `created_at`, `accepted_at`
   - Index on `person_id`. The rule that the company is a company and the
     member is a person is checked in the service, not in SQL.
4. `company_tools`:
   - `company_id REFERENCES profiles ON DELETE CASCADE`, `tool_id REFERENCES tools`
     (no cascade: tools are hidden, never deleted), PK on the pair
   - `status ('pending','accepted')`, `requested_side text CHECK (requested_side IN ('company','tool'))`,
     `requested_by uuid`, `created_at`, `accepted_at`
5. `notifications_type_check`: add `company_member_request`,
   `company_member_accepted`, `company_tool_request`, `company_tool_accepted`,
   `company_verified`, `company_rejected`. Copy the latest list from
   `20261117120000_tool_rejection_reason.sql` and add these to it.
6. RLS on the three new tables, the same way as the other tables (backend-only access).
7. Down section: drop the tables and columns and restore the old notification
   CHECK. Delete the new notification rows first.

## Phase 1: backend

New module **`internal/company`** (`module.go`, `handler.go`, `service.go`,
tests). It depends on `notification` (allowed: `company` → `notification`).
`user` does not import it.

**Service (`service.go`).** Real logic: a permission matrix, state transitions, transactions.
- `canManage(ctx, q, companyID, callerID)` is true when the caller is the
  company itself, or an accepted member with role `manager`. This is the single
  gate for every company-side action. One query: `CanManageCompany`.
- `SetAccountType(caller, type)`:
  - Only the profile's own login can change it, never a manager.
  - **person → company:** sets `account_type`, upserts `company_verifications` as
    `pending` with the domain evidence (below). The badge stays off.
  - **company → person:** clears `company_verified_at` and deletes the
    verification row, in one transaction. Team and tool links are **kept but
    hidden**: every query that reads them joins the company profile and requires
    `account_type = 'company'`. Switching back to company shows them again (the
    badge still needs a new verification).
  - While a page is a person, no new team or tool link can be requested for it,
    and pending ones cannot be accepted (checked in the service).
  - Refused if the caller is an accepted member of another company page while
    becoming a company (a company can't be an employee).
- `RequestVerification(caller, companyID)`: re-request after a rejection.
  Manager-only. Requires `profiles.website` to be set.
- **Domain evidence:** the website host without `www.`, compared with the email
  domain of the company login and of each accepted manager (`GetUserEmail`).
  Free providers (gmail, outlook, yahoo, icloud, proton… a list in the service)
  never match. Only `website_domain` and `email_domain_match` are stored.
- **Members:**
  - `Invite` (a manager invites a person by username): a `pending` row,
    `requested_by` = the company side.
  - `Join` (a person asks to join): a `pending` row, `requested_by` = the person.
  - `Accept`: only the side that did **not** ask can accept.
  - `Remove`: either side, any time; this also declines a pending request.
  - `SetRole`: manager-only. Promoting someone needs an accepted member. A
    person can never promote themself.
  - Each request and each acceptance sends a notification.
- **Tool links:**
  - `Propose(caller, companyID, toolID)`: if the caller manages the company,
    the request is on the company side. If the caller owns the tool
    (`IsToolOwner`), it is on the tool side. If the caller is both, the link is
    accepted at once.
  - `Accept`: by the other side only. `Remove`: either side.
- **Badge reset:** if a verified company changes its `username` or `website`,
  verification goes back to `pending` and the badge disappears (X does the
  same). Done in `user.UpdateProfile` with a new query
  `ResetCompanyVerification` (a plain `db` query, so no module dependency).
- Validation is a pure function called first, and errors are `apperr.*`. No
  `net/http` (`TestServicesDoNotImportHTTP`).

**Queries (`query.sql`)**, then regenerate with sqlc in WSL and check that
`pkg/db` actually changed:
- `GetProfile*` (all three): add `account_type`, `company_verified_at`. `/me`
  also returns the viewer's own verification status (`pending` / `rejected`,
  plus `rejection_reason`), the same way `is_admin` is viewer-only.
- `CanManageCompany`, `UpsertCompanyVerification`, `ResetCompanyVerification`,
  `ListPendingCompanyVerifications`, `DecideCompanyVerification`.
- Every team and tool-link read below requires the company profile's
  `account_type = 'company'`, so hidden links stay hidden.
- Members: insert / accept / delete / set role. `ListCompanyTeam` (accepted only,
  public). `ListPersonCompanies` (accepted only, public). `ListMyCompanyRequests`
  (pending items the viewer can accept).
- Tools: insert / accept / delete. `ListCompanyTools` (accepted, `hidden_at IS NULL`).
  `ListToolCompanies` (accepted).
- `AutocompleteCompany` (company profiles only, for "Join a company").
- Reporting needs no new query: `account_type` and `company_verified_at` are on
  `profiles`.

**Routes (`routes.go`)**, then run `go test ./cmd/server -run TestRouteTable -update-routes`:
- Required auth:
  - `PUT /me/account-type`
  - `POST /company/{id}/verification`
  - `POST /company/{id}/members` (invite), `POST /company/{id}/join`
  - `POST /company/{id}/members/{person_id}/accept`, `DELETE /company/{id}/members/{person_id}`
  - `PUT /company/{id}/members/{person_id}/role`
  - `POST /company/{id}/tools/{tool_id}`, `POST /company/{id}/tools/{tool_id}/accept`,
    `DELETE /company/{id}/tools/{tool_id}`
  - `GET /me/company-requests`
- Public: `GET /user/{slug}/team`, `GET /user/{slug}/companies`,
  `GET /user/{slug}/company-tools`, `GET /company/autocomplete`.
  `GET /tool/{id}` gains `companies`.
- Admin, in the existing flat `RequireAdmin` group, never `r.Route("/admin")`:
  - `GET /admin/company-verifications`
  - `POST /admin/company-verifications/{profile_id}/approve`
  - `POST /admin/company-verifications/{profile_id}/reject` (requires a reason)

  Approving sets `company_verified_at` and sends a notification. Rejecting
  sends the reason in a notification. `TestAdminRoutesAreBehindRequireAdmin`
  and `TestAdminRoutesRejectNonAdmins` then cover 8 routes. Update CLAUDE.md,
  which says "five".

## Phase 1: frontend

- **Settings → Profile** (`app/settings/profile-tab.tsx`): a "This is a company
  page" toggle with a short explainer, and a status chip: *Pending
  verification*, *Verified*, or *Not verified* with the reason and a "Request
  again" button. Switching back to person opens a confirmation dialog: the badge
  is lost, and the team and tool links are hidden until the page is a company
  again.
- **Settings → Company** (new tab, managers only): invite by username, pending
  requests both ways, members and roles, remove. Tool links: proposed, pending, linked.
- **Settings → Profile (person):** a "Companies" section to request to join (via
  `AutocompleteCompany`), with pending requests and the list of accepted ones.
- **Profile page** (`app/[username]`): the verified badge next to the name, only
  when `company_verified_at` is set. Company pages get a "Team" section and a
  "Tools we make" section. A person shows "Works at" with links (badge on the
  company if it is verified). Pending links are never public.
- **Tool page:** "Made by `<company>`". In the tool owner's editor: propose a
  link to a company page, or accept / decline one.
- **Notifications:** render the 6 new types, linking to the settings tab where the request is accepted.
- **Admin:** `/admin/company-verifications` (list: name, username, website
  domain, domain match yes/no, requested date; approve / reject with reason),
  plus a link in the admin layout.
- Hooks in `lib/queries/` (mutations modelled on `useCreatePost`). Check which
  query keys the profile page and `/me` use before invalidating.
- Pre-flight: `npx tsc --noEmit`, `npx next lint`, `npm run build`.

## Tests

- Unit (`company/service_test.go`): the permission matrix (company login,
  manager, member, stranger, tool owner, both), the state transitions (who can
  accept what), domain matching (www, subdomains, free providers), and the
  switch-back (links hidden, then shown again; badge not restored).
- Integration against the local DB: invite → accept → promote → remove; propose
  tool link from each side; approve / reject verification; badge reset when the
  username or website changes; `RequireAdmin` on the new routes.
- `TestRouteTable` golden updated. Run the characterisation test before and
  after (it doesn't cover profiles, but `UpdateProfile` changes).
- `security-reviewer` pass: this adds a new role (company manager).

## Deploy

Migration → backend → frontend, as always. The backend before its migration
makes every profile page fail (new columns in `GetProfile*`). Update CLAUDE.md:
add a "Company pages" section and change the admin route count.

## Out of scope (later)

- **Phase 2, "act as company":** a manager edits the company's stack, key tools
  and playbooks while signed in as themself. Likely shape: an explicit
  company id on a small allowlist of write routes, checked by `canManage`, with
  an `acted_by` column on posts and stack edits for the audit trail. It needs
  its own plan and a security review.
- Reporting scripts and dashboards (the data is in place after phase 1).
- Badges and filters for companies in search, rankings and featured stacks.

## Decisions settled after the first draft (2026-12-04)

1. Phase 1 keeps stack and playbooks on the company's own login; managers act
   for the company in phase 2 only.
2. Switching back to person keeps team and tool links, hidden.
3. The domain match is evidence only; an admin always decides.
