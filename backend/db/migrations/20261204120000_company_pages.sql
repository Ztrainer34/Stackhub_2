-- +goose Up

-- Company pages (docs/plans/company-pages.md). A profile is a person or a
-- company. A company declares itself (account_type) and gets a verified badge
-- only once an admin approves it (company_verified_at). It can have a team
-- (company_members, requested by one side and accepted by the other, with
-- managers) and be linked to the tools it makes (company_tools, proposed by a
-- company manager or a tool owner and accepted by the other side).
--
-- A company that switches back to person keeps its team and tool links: every
-- query that reads them requires account_type = 'company', so they are hidden
-- until it is a company again. Safe to run twice.
--
-- Apply it BEFORE the backend: every profile query reads the new columns, so
-- without them every profile page breaks.
--
-- PASTE ONLY THIS UP SECTION into the Supabase SQL editor. The Down section at
-- the bottom is plain SQL: pasted, it runs and drops everything below.

ALTER TABLE profiles ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'person';
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_account_type_check;
ALTER TABLE profiles ADD CONSTRAINT profiles_account_type_check
  CHECK (account_type IN ('person', 'company'));
-- NULL = no badge. Set only by the admin approval; cleared when the badge is lost.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS company_verified_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS profiles_company_idx ON profiles (username) WHERE account_type = 'company';

-- The verification queue. Admin-only: the reason and the evidence are never
-- public, and the page owner sees only its own status through GET /me. Only the
-- domains are stored, never an email address.
CREATE TABLE IF NOT EXISTS company_verifications (
    profile_id UUID PRIMARY KEY REFERENCES profiles(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'verified', 'rejected')),
    website_domain TEXT NOT NULL DEFAULT '',
    email_domain_match BOOLEAN NOT NULL DEFAULT false,
    requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    decided_at TIMESTAMPTZ,
    decided_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    rejection_reason TEXT
);
CREATE INDEX IF NOT EXISTS company_verifications_pending_idx
    ON company_verifications (requested_at) WHERE status = 'pending';

-- A company's team. requested_by is the side that asked: the company (an
-- invite, made by one of its managers) or the person (a join request). Only the
-- other side can accept. The company itself is always a manager and has no row.
CREATE TABLE IF NOT EXISTS company_members (
    company_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    person_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member', 'manager')),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
    requested_side TEXT NOT NULL CHECK (requested_side IN ('company', 'person')),
    requested_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at TIMESTAMPTZ,
    PRIMARY KEY (company_id, person_id),
    CHECK (company_id <> person_id)
);
CREATE INDEX IF NOT EXISTS company_members_person_idx ON company_members (person_id);

-- Tools a company makes. No cascade on tool_id: tools are hidden, never deleted.
CREATE TABLE IF NOT EXISTS company_tools (
    company_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
    tool_id UUID NOT NULL REFERENCES tools(id),
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted')),
    requested_side TEXT NOT NULL CHECK (requested_side IN ('company', 'tool')),
    requested_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    accepted_at TIMESTAMPTZ,
    PRIMARY KEY (company_id, tool_id)
);
CREATE INDEX IF NOT EXISTS company_tools_tool_idx ON company_tools (tool_id);

-- Only the Go backend (table owner) touches these. No policies: the Supabase
-- client in the browser can neither read nor write them.
ALTER TABLE company_verifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE company_verifications FROM PUBLIC, anon, authenticated;
ALTER TABLE company_members ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE company_members FROM PUBLIC, anon, authenticated;
ALTER TABLE company_tools ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE company_tools FROM PUBLIC, anon, authenticated;

-- The new notification types.
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('follow', 'post_star', 'post_comment', 'tool_approved', 'tool_rejected',
                  'company_member_request', 'company_member_accepted',
                  'company_tool_request', 'company_tool_accepted',
                  'company_verified', 'company_rejected'));

-- Verify after pasting (run these, do not trust the paste):
--
--   SELECT account_type, count(*) FROM profiles GROUP BY 1;                                              -- all 'person'
--   SELECT has_table_privilege('anon', 'public.company_verifications', 'select');                       -- must be false
--   SELECT relrowsecurity FROM pg_class WHERE oid = 'public.company_members'::regclass;                 -- must be true

-- +goose Down

DELETE FROM notifications WHERE type IN ('company_member_request', 'company_member_accepted',
  'company_tool_request', 'company_tool_accepted', 'company_verified', 'company_rejected');
ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('follow', 'post_star', 'post_comment', 'tool_approved', 'tool_rejected'));
DROP TABLE IF EXISTS company_tools;
DROP TABLE IF EXISTS company_members;
DROP TABLE IF EXISTS company_verifications;
DROP INDEX IF EXISTS profiles_company_idx;
ALTER TABLE profiles DROP CONSTRAINT IF EXISTS profiles_account_type_check;
ALTER TABLE profiles DROP COLUMN IF EXISTS company_verified_at;
ALTER TABLE profiles DROP COLUMN IF EXISTS account_type;
