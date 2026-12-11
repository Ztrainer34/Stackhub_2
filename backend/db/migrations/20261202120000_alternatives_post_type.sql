-- +goose Up

-- A third post type, "alternatives": "Alternatives to X". It answers a
-- different search than a comparison ("alternatives to X" vs "X vs Y"), so it
-- gets its own type rather than reusing the retired "combo" value.
--
-- An alternatives post names ONE subject tool, the X being replaced. The
-- subject is also one of the post's tools in post_tools, so every listing by
-- tool finds the post with no change; subject_tool_id only says which of them
-- is X. It must be a catalog tool (never a pending suggestion), because the
-- per-tool alternatives page is built from it.
--
-- Idempotent (integration tests apply it inside their transaction).

-- 1. Widen the type constraint.
ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_type_check;

ALTER TABLE posts
    ADD CONSTRAINT posts_type_check
    CHECK (type IN ('playbook', 'comparison', 'alternatives'));

-- 2. The subject. No ON DELETE: tools are hidden, never deleted.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS subject_tool_id UUID REFERENCES tools(id);

-- An alternatives post always has a subject; no other type ever has one.
ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_subject_tool_check;
ALTER TABLE posts
    ADD CONSTRAINT posts_subject_tool_check
    CHECK ((type = 'alternatives') = (subject_tool_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS posts_subject_tool_id_idx ON posts (subject_tool_id)
    WHERE subject_tool_id IS NOT NULL;

-- 3. Expose it through the two post views. Appending a column at the end is
--    all CREATE OR REPLACE VIEW allows; the existing columns are unchanged, so
--    grants and the old backend keep working.
CREATE OR REPLACE VIEW posts_with_tools WITH (security_invoker='on') AS
    SELECT p.id,
        p.type,
        p.name,
        p.slug,
        p.description,
        p.updated_at,
        p.created_at,
        p.last_draft_update,
        p.last_publish,
        p.author_id,
        p.is_published,
        u.username AS author_username,
        json_agg(json_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url)) AS tools,
        p.subject_tool_id
    FROM (((posts p
        JOIN profiles u ON ((p.author_id = u.id)))
        JOIN post_tools pt ON ((p.id = pt.post_id)))
        JOIN tools t ON ((t.id = pt.tool_id)))
    GROUP BY p.id, u.username, p.type, p.name, p.slug, p.description, p.updated_at, p.author_id, p.is_published;

CREATE OR REPLACE VIEW posts_with_tools_and_tickets WITH (security_invoker='on') AS
    SELECT p.id,
        p.type,
        p.name,
        p.slug,
        p.description,
        p.updated_at,
        p.created_at,
        p.last_draft_update,
        p.last_publish,
        p.author_id,
        p.is_published,
        u.username AS author_username,
        COALESCE(jsonb_agg(jsonb_build_object('id', combined.id, 'name', combined.name, 'logo_url', combined.logo_url, 'is_ticket', combined.is_ticket)), '[]'::jsonb) AS tools,
        p.subject_tool_id
    FROM ((posts p
        JOIN profiles u ON ((p.author_id = u.id)))
        LEFT JOIN ( SELECT pt.post_id,
                (t.id)::text AS id,
                t.name,
                COALESCE(t.logo_url, ''::text) AS logo_url,
                false AS is_ticket
            FROM (post_tools pt
                JOIN tools t ON ((t.id = pt.tool_id)))
            UNION ALL
            SELECT tt.post_id,
                (tt.id)::text AS id,
                tt.tool_name AS name,
                ''::text AS logo_url,
                true AS is_ticket
            FROM tool_tickets tt
            WHERE (tt.status = 'pending'::text)) combined ON ((combined.post_id = p.id)))
    GROUP BY p.id, u.username, p.type, p.name, p.slug, p.description, p.updated_at, p.author_id, p.is_published;

-- +goose Down

-- Alternatives posts become comparisons (the closest type: several tools
-- weighed against each other). Which tool was the subject is lost. The
-- subject check goes first, or the UPDATE would violate it.
ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_subject_tool_check;
UPDATE posts SET type = 'comparison' WHERE type = 'alternatives';

-- A view cannot lose a column through CREATE OR REPLACE, so drop and recreate
-- both without it.
DROP VIEW posts_with_tools;
DROP VIEW posts_with_tools_and_tickets;

CREATE VIEW posts_with_tools WITH (security_invoker='on') AS
    SELECT p.id,
        p.type,
        p.name,
        p.slug,
        p.description,
        p.updated_at,
        p.created_at,
        p.last_draft_update,
        p.last_publish,
        p.author_id,
        p.is_published,
        u.username AS author_username,
        json_agg(json_build_object('id', t.id, 'name', t.name, 'logo_url', t.logo_url)) AS tools
    FROM (((posts p
        JOIN profiles u ON ((p.author_id = u.id)))
        JOIN post_tools pt ON ((p.id = pt.post_id)))
        JOIN tools t ON ((t.id = pt.tool_id)))
    GROUP BY p.id, u.username, p.type, p.name, p.slug, p.description, p.updated_at, p.author_id, p.is_published;

CREATE VIEW posts_with_tools_and_tickets WITH (security_invoker='on') AS
    SELECT p.id,
        p.type,
        p.name,
        p.slug,
        p.description,
        p.updated_at,
        p.created_at,
        p.last_draft_update,
        p.last_publish,
        p.author_id,
        p.is_published,
        u.username AS author_username,
        COALESCE(jsonb_agg(jsonb_build_object('id', combined.id, 'name', combined.name, 'logo_url', combined.logo_url, 'is_ticket', combined.is_ticket)), '[]'::jsonb) AS tools
    FROM ((posts p
        JOIN profiles u ON ((p.author_id = u.id)))
        LEFT JOIN ( SELECT pt.post_id,
                (t.id)::text AS id,
                t.name,
                COALESCE(t.logo_url, ''::text) AS logo_url,
                false AS is_ticket
            FROM (post_tools pt
                JOIN tools t ON ((t.id = pt.tool_id)))
            UNION ALL
            SELECT tt.post_id,
                (tt.id)::text AS id,
                tt.tool_name AS name,
                ''::text AS logo_url,
                true AS is_ticket
            FROM tool_tickets tt
            WHERE (tt.status = 'pending'::text)) combined ON ((combined.post_id = p.id)))
    GROUP BY p.id, u.username, p.type, p.name, p.slug, p.description, p.updated_at, p.author_id, p.is_published;

DROP INDEX IF EXISTS posts_subject_tool_id_idx;
ALTER TABLE posts DROP COLUMN IF EXISTS subject_tool_id;

ALTER TABLE posts DROP CONSTRAINT IF EXISTS posts_type_check;

ALTER TABLE posts
    ADD CONSTRAINT posts_type_check
    CHECK (type IN ('playbook', 'comparison'));
