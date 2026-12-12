-- +goose Up
-- +goose StatementBegin
-- The categories of a post, worked out from its tools. Nothing is stored: when
-- an author changes the tools, the categories follow.
--
-- For each post: the MAIN category (position 0) of each of its tools, counted per
-- category, the 3 most common first (ties by name), position 0 = the first.
-- Hidden tools and retired categories are ignored, so a post whose tools are all
-- hidden simply has none.
--
-- Later, an author override (a post_categories table) will be read here first.
-- Every listing and filter reads this view and not the tables below it, so that
-- change will touch this view only.
--
-- Safe to run twice. Only a view: no data is changed.
--
-- PASTE ONLY THIS UP SECTION into the Supabase SQL editor. The Down section at
-- the bottom is plain SQL: pasted, it runs and undoes this.
CREATE OR REPLACE VIEW post_effective_categories WITH (security_invoker='on') AS
SELECT
  ranked.post_id,
  ranked.category_id,
  (ranked.rank - 1)::int AS position,
  false AS is_explicit
FROM (
  SELECT
    pt.post_id,
    tc.category_id,
    ROW_NUMBER() OVER (
      PARTITION BY pt.post_id
      ORDER BY COUNT(*) DESC, c.name ASC
    ) AS rank
  FROM post_tools pt
  JOIN tools t ON t.id = pt.tool_id AND t.hidden_at IS NULL
  JOIN tool_categories tc ON tc.tool_id = pt.tool_id AND tc.position = 0
  JOIN categories c ON c.id = tc.category_id AND c.retired_at IS NULL
  GROUP BY pt.post_id, tc.category_id, c.name
) ranked
WHERE ranked.rank <= 3;
-- +goose StatementEnd

-- +goose Down
-- +goose StatementBegin
DROP VIEW IF EXISTS post_effective_categories;
-- +goose StatementEnd
