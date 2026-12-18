-- name: GetProfile :one
SELECT
  id,
  username,
  display_name,
  bio,
  website,
  company,
  location,
  linkedin,
  twitter,
  avatar_url,
  created_at,
  updated_at
FROM
  public.profiles
WHERE
  id = $1;


-- name: GetProfileWithUsername :one
SELECT
  id,
  username,
  display_name,
  bio,
  website,
  company,
  location,
  linkedin,
  twitter,
  avatar_url,
  created_at,
  updated_at
FROM
  profiles
WHERE
  username = $1;

-- name: GetProfileWithUsernameAuthenticated :one
-- Same as GetProfileWithUsername plus whether the viewer already follows this
-- profile, so the profile page's Follow button renders in the right state on
-- the first paint instead of always starting at "Follow".
SELECT
  id,
  username,
  display_name,
  bio,
  website,
  company,
  location,
  linkedin,
  twitter,
  avatar_url,
  created_at,
  updated_at,
  EXISTS(
    SELECT 1 FROM user_follows uf
    WHERE uf.follower_id = sqlc.arg(viewer_id) AND uf.followee_id = profiles.id
  ) AS is_following
FROM
  profiles
WHERE
  username = sqlc.arg(username);

-- name: CreateProfile :one
INSERT INTO profiles (
  id,
  username,
  display_name
) VALUES (
  $1, $2, $3
) RETURNING id, username, display_name;

-- name: CheckUsernameAvailable :one
SELECT COUNT(*) = 0 as available
FROM profiles
WHERE username = $1;

-- name: UpdateProfile :exec
UPDATE profiles
SET
  username = COALESCE(sqlc.narg(username), username),
  bio = COALESCE(sqlc.narg(bio), bio),
  website = COALESCE(sqlc.narg(website), website),
  company = COALESCE(sqlc.narg(company), company),
  location = COALESCE(sqlc.narg(location), location),
  linkedin = COALESCE(sqlc.narg(linkedin), linkedin),
  twitter = COALESCE(sqlc.narg(twitter), twitter),
  updated_at = now()
WHERE id = $1;

-- name: GetPost :one
-- Visible to everyone once published; otherwise only to its author. viewer_id
-- is the zero UUID for anonymous callers, which matches no author.
SELECT *
FROM posts_with_tools_and_tickets
WHERE id = sqlc.arg(id) AND (is_published OR author_id = sqlc.arg(viewer_id));

-- name: GetPostContent :one
-- Same rule as GetPost. Unpublishing leaves `content` in place, so without the
-- check an unpublished post's text stayed readable by id.
SELECT id, content FROM posts
WHERE id = sqlc.arg(id) AND (is_published OR author_id = sqlc.arg(viewer_id))
LIMIT 1;

-- name: IsPostVisible :one
-- Whether a viewer may see — and so star or comment on — a post.
SELECT EXISTS (
  SELECT 1 FROM posts
  WHERE id = sqlc.arg(post_id) AND (is_published OR author_id = sqlc.arg(viewer_id))
);

-- name: GetPostDraftContent :one
SELECT id, draft_content FROM posts
WHERE id = $1 AND author_id = sqlc.arg(authenticated_id) LIMIT 1;

-- name: IsPostAuthor :one
SELECT EXISTS (
  SELECT 1 FROM posts
  WHERE id = sqlc.arg(post_id) AND author_id = sqlc.arg(author_id)
);

-- name: ListPosts :many
SELECT id, name, description FROM posts
ORDER BY name
LIMIT 5; -- FIXME

-- name: CreatePost :one
-- experience_level is optional; sqlc.narg gives a nullable parameter so an
-- unanswered dropdown stores NULL rather than an empty string that would fail
-- the CHECK constraint. subject_tool_id is set for alternatives posts only (a
-- CHECK constraint enforces it).
INSERT INTO posts (
  author_id, type, name, slug, description, experience_level, subject_tool_id
) VALUES (
  $1, $2, $3, $4, $5, sqlc.narg(experience_level), sqlc.narg(subject_tool_id)
)
RETURNING id, slug;

-- name: AddPostTools :copyfrom
INSERT INTO post_tools (post_id, tool_id)
VALUES ($1, $2);

-- name: GetUserPost :one
SELECT 
  *,
  sqlc.arg(is_authenticated)::boolean AND EXISTS(SELECT 1 FROM post_stars ps WHERE ps.post_id = pwt.id AND ps.liker_id = sqlc.arg(authenticated_id)) AS is_starred
FROM posts_with_tools_and_tickets pwt
WHERE author_username = $1 AND slug = $2 AND ((sqlc.arg(is_authenticated)::boolean AND author_id = sqlc.arg(authenticated_id)) OR is_published);

-- name: GetUserPostDirect :one
SELECT 
  *,
  sqlc.arg(is_authenticated)::boolean AND EXISTS(SELECT 1 FROM post_stars ps WHERE ps.post_id = pwt.id AND ps.liker_id = sqlc.arg(authenticated_id)) AS is_starred
FROM posts_with_tools_and_tickets pwt
WHERE author_username = $1 AND slug = $2 AND ((sqlc.arg(is_authenticated)::boolean AND author_id = sqlc.arg(authenticated_id)) OR is_published);

-- name: GetUserPostByOldSlug :one  
SELECT 
  p.*,
  sqlc.arg(is_authenticated)::boolean AND EXISTS(SELECT 1 FROM post_stars ps WHERE ps.post_id = p.id AND ps.liker_id = sqlc.arg(authenticated_id)) AS is_starred
FROM post_slug_history h
JOIN posts_with_tools_and_tickets p ON h.post_id = p.id
WHERE h.old_slug = $1 AND p.author_username = $2
  AND ((sqlc.arg(is_authenticated)::boolean AND p.author_id = sqlc.arg(authenticated_id)) OR p.is_published);

-- name: GetPostMetadataForUser :one
SELECT 
  EXISTS(SELECT 1 FROM post_stars WHERE post_id = $1 AND liker_id = $2) AS is_starred;

-- name: ListUserPosts :many
SELECT
  *,
  COUNT(*) OVER() AS total_count
FROM posts_with_tools
WHERE
  author_username = $1 AND ((sqlc.arg(is_authenticated)::boolean = true AND author_id = sqlc.arg(authenticated_id)) OR is_published)
  AND (sqlc.arg(use_post_filter)::boolean = false OR type = sqlc.arg(post_filter))
  -- Hide posts whose suggested tool is still pending or was rejected. They live
  -- in the dedicated "waiting for approval" / "rejected" tabs until approved.
  AND NOT EXISTS (
    SELECT 1 FROM tool_tickets tt
    WHERE tt.post_id = posts_with_tools.id AND tt.status IN ('pending', 'rejected')
  )
ORDER BY updated_at DESC
LIMIT $2 OFFSET $3;

-- name: ListUserPostsByApprovalStatus :many
-- Uses posts_with_tools_and_tickets (LEFT JOIN) so posts whose only tool is a
-- still-pending ticket are included. posts_with_tools INNER-JOINs post_tools and
-- would drop them entirely.
SELECT
  *,
  COUNT(*) OVER() AS total_count
FROM posts_with_tools_and_tickets
WHERE
  author_username = $1
  AND author_id = sqlc.arg(authenticated_id)
  AND (sqlc.arg(use_post_filter)::boolean = false OR type = sqlc.arg(post_filter))
  AND (
    sqlc.arg(approval_status)::text = 'all'
    OR
    (sqlc.arg(approval_status)::text = 'waiting'
      AND EXISTS (SELECT 1 FROM tool_tickets tt WHERE tt.post_id = posts_with_tools_and_tickets.id AND tt.status = 'pending'))
    OR
    (sqlc.arg(approval_status)::text = 'rejected'
      AND EXISTS (SELECT 1 FROM tool_tickets tt WHERE tt.post_id = posts_with_tools_and_tickets.id AND tt.status = 'rejected')
      AND NOT EXISTS (SELECT 1 FROM tool_tickets tt WHERE tt.post_id = posts_with_tools_and_tickets.id AND tt.status = 'pending'))
  )
ORDER BY updated_at DESC
LIMIT $2 OFFSET $3;

-- name: GetUserPostCounts :one
-- Owner-only counts for the profile status filters. Each category is mutually
-- exclusive: waiting = has a pending ticket; rejected = has a rejected ticket
-- and no pending; published/drafts = neither, split by publish state.
SELECT
  COUNT(*) FILTER (WHERE NOT sub.has_pending AND NOT sub.has_rejected AND sub.is_published)::int AS published,
  COUNT(*) FILTER (WHERE NOT sub.has_pending AND NOT sub.has_rejected AND NOT sub.is_published)::int AS drafts,
  COUNT(*) FILTER (WHERE sub.has_pending)::int AS waiting,
  COUNT(*) FILTER (WHERE sub.has_rejected AND NOT sub.has_pending)::int AS rejected
FROM (
  SELECT
    COALESCE(p.is_published, false) AS is_published,
    EXISTS (SELECT 1 FROM tool_tickets tt WHERE tt.post_id = p.id AND tt.status = 'pending') AS has_pending,
    EXISTS (SELECT 1 FROM tool_tickets tt WHERE tt.post_id = p.id AND tt.status = 'rejected') AS has_rejected
  FROM posts p
  WHERE p.author_id = sqlc.arg(author_id)
    AND (sqlc.arg(use_post_filter)::boolean = false OR p.type = sqlc.arg(post_filter))
) sub;

-- name: UpdatePost :exec
UPDATE posts
SET name = $2, description = $3, updated_at = now()
WHERE id = $1 AND author_id = $4;

-- name: RenamePostWithSlugHistory :exec
WITH old_post AS (
  SELECT p.id, p.slug, p.author_id
  FROM posts p
  WHERE p.id = $1 AND p.author_id = $2
),
post_update AS (
  UPDATE posts 
  SET name = $3, slug = $4, description = $5, updated_at = now()
  WHERE id = $1 AND author_id = $2
  RETURNING id, slug
),
history_insert AS (
  INSERT INTO post_slug_history (post_id, old_slug, current_slug)
  SELECT old_post.id, old_post.slug, post_update.slug
  FROM old_post, post_update
  WHERE old_post.slug != post_update.slug
  RETURNING post_id
)
-- Scoped to the rename having happened: without the EXISTS, a caller who does
-- not own the post still rewrote its history rows.
UPDATE post_slug_history AS h
SET current_slug = $4
WHERE h.post_id = $1 AND h.current_slug != $4
  AND EXISTS (SELECT 1 FROM post_update);

-- name: DeletePost :execrows
DELETE FROM posts
WHERE id = $1 AND author_id = $2;

-- name: SavePostDraft :execrows
UPDATE posts
SET draft_content = $2, draft_content_text = $3, updated_at = now(), last_draft_update = now()
WHERE id = $1 AND author_id = $4;

-- name: PublishPost :exec
UPDATE posts
SET content = draft_content, content_text = draft_content_text, is_published = true, updated_at = now(), last_publish = now()
WHERE id = $1 AND author_id = $2;

-- name: UnpublishPost :execrows
UPDATE posts
SET is_published = false, updated_at = now()
WHERE id = $1 AND author_id = $2;

-- name: SaveDraftAndPublishPost :execrows
UPDATE posts
SET draft_content = $2, draft_content_text = $3, content = $2, content_text = $3, is_published = true, updated_at = now(), last_publish = now(), last_draft_update = now()
WHERE id = $1 AND author_id = $4;

-- name: CreateCategoryIfNotExist :one
INSERT INTO categories (
  name
) VALUES (
  $1
)
ON CONFLICT(name) DO UPDATE
SET name = categories.name
RETURNING *;

-- name: StarPost :exec
INSERT INTO post_stars (
  post_id, liker_id
) VALUES (
  $1, $2
)
ON CONFLICT (post_id, liker_id) DO NOTHING;

-- name: UnstarPost :exec
DELETE FROM post_stars 
WHERE post_id = $1 
AND liker_id = $2;

-- name: ListUserStarredPosts :many
SELECT
  pwt.*,
  COALESCE((
    SELECT jsonb_agg(DISTINCT jsonb_build_object('id', c.id, 'name', c.name))
    FROM post_tools pt
    JOIN tool_categories tc ON tc.tool_id = pt.tool_id
    JOIN categories c ON c.id = tc.category_id
    WHERE pt.post_id = pwt.id
  ), '[]'::jsonb) AS categories,
  COUNT(*) OVER() AS total_count
FROM posts_with_tools pwt
JOIN post_stars ps ON pwt.id = ps.post_id
WHERE ps.liker_id = $1 AND pwt.is_published
ORDER BY pwt.updated_at DESC
LIMIT $2 OFFSET $3;

-- name: CreatePostComment :exec
INSERT INTO post_comments (post_id, commenter_id, content)
VALUES ($1, $2, $3);

-- name: ListPostComments :many
SELECT c.id, c.commenter_id, c.content, c.created_at FROM post_comments c
JOIN posts p ON c.post_id = p.id
WHERE c.post_id = $1 AND ((sqlc.arg(is_authenticated)::boolean = true AND p.author_id = sqlc.arg(authenticated_id)) OR p.is_published);

-- name: EditPostComment :exec
UPDATE post_comments
SET content = $2,
    updated_at = now()
WHERE id = $1 AND commenter_id = $2;

-- name: RemovePostComment :exec
DELETE FROM post_comments
WHERE id = $1 AND commenter_id = $2;

-- name: CreatePostMedia :exec
INSERT INTO post_medias (post_id, file_name, s3_key)
VALUES ($1, $2, $3);

-- name: CreateTool :one
INSERT INTO tools (
  name, description, logo_url
) VALUES (
  $1, $2, $3
)
RETURNING id, name, description, logo_url;

-- name: AssignCategoryToTool :exec
-- Adds one category after the tool's existing ones. A suggestion made before the
-- category restructure may name a retired category: it becomes its replacement,
-- or is dropped when it has none. An unknown id still fails on the foreign key.
INSERT INTO tool_categories (tool_id, category_id, position)
SELECT
  sqlc.arg(tool_id)::uuid,
  COALESCE(c.replaced_by, sqlc.arg(category_id)::int),
  (SELECT count(*) FROM tool_categories tc WHERE tc.tool_id = sqlc.arg(tool_id)::uuid)::int
FROM (SELECT sqlc.arg(category_id)::int AS id) u
LEFT JOIN categories c ON c.id = u.id
WHERE c.retired_at IS NULL OR c.replaced_by IS NOT NULL
ON CONFLICT DO NOTHING;

-- name: GetToolIDBySlug :one
-- Resolves a URL slug back to a tool id. The slug is the tool name lowercased
-- with every run of non-alphanumeric characters collapsed to '-'. Must stay in
-- sync with toolSlug() on the frontend.
--
-- Hidden tools still resolve (old links keep working). When names collide, a
-- visible tool wins over a hidden one, then the oldest wins — so a later copy
-- can never take over an established tool's URL.
SELECT id FROM tools
WHERE btrim(lower(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g')), '-') = $1
ORDER BY (hidden_at IS NOT NULL), created_at, id
LIMIT 1;

-- name: ToolSlugTaken :one
-- A new tool whose name gives the same slug as an existing one would share its
-- URL. Resolving a suggestion must link the existing tool instead.
SELECT EXISTS (
  SELECT 1 FROM tools
  WHERE btrim(lower(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g')), '-')
      = btrim(lower(regexp_replace(sqlc.arg(name)::text, '[^a-zA-Z0-9]+', '-', 'g')), '-')
);

-- name: AutocompleteTool :many
-- Typeahead for the post form and the admin ticket queue. Hidden tools are left
-- out unless include_hidden is set: the admin queue sets it so a suggestion for
-- a hidden tool is linked to that tool rather than duplicated. Linking does not
-- un-hide it.
SELECT id, name, description, logo_url, similarity(name, sqlc.arg(query)) AS sml,
  (hidden_at IS NOT NULL)::boolean AS is_hidden
FROM tools
WHERE (name % sqlc.arg(query) OR name ILIKE sqlc.arg(query) || '%')
  AND (sqlc.arg(include_hidden)::boolean OR hidden_at IS NULL)
ORDER BY
  CASE
    WHEN LOWER(name) = LOWER(sqlc.arg(query)) THEN 0           -- exact match first
    WHEN LOWER(name) LIKE LOWER(sqlc.arg(query)) || '%' THEN 1 -- prefix match second
    ELSE 2
  END,
  sml DESC,
  name
LIMIT sqlc.arg(page_limit);

-- name: GetFacetCounts :one
-- Tool names and profiles are indexed as written ('simple'), descriptions and
-- posts stemmed ('english'). The query must be built to match what it searches,
-- or a name like "Murmure" is looked up as "murmur" and never found.
WITH
  query AS (
    SELECT
      websearch_to_tsquery('english', $1) q,
      (websearch_to_tsquery('english', $1) || websearch_to_tsquery('simple', $1)) tool_q,
      websearch_to_tsquery('simple', $1) profile_q
  )
SELECT
  (SELECT COUNT(*) FROM posts, query WHERE posts.content_vector @@ query.q AND posts.is_published = true) AS post_count,
  (SELECT COUNT(*) FROM tools, query WHERE tools.vector @@ query.tool_q AND tools.hidden_at IS NULL) AS tool_count,
  (SELECT COUNT(*) FROM profiles, query WHERE profiles.vector @@ query.profile_q) AS profile_count;

-- name: SearchPost :many
SELECT 
  pwt.*,
  ts_rank_cd((SELECT content_vector FROM posts WHERE id = pwt.id), websearch_to_tsquery('english', $1)) AS rank,
  COUNT(*) OVER() AS total_count,
  -- User status
  sqlc.arg(is_authenticated)::boolean = true AND EXISTS(SELECT 1 FROM post_stars ps WHERE ps.post_id = pwt.id AND ps.liker_id = sqlc.arg(authenticated_id)) AS is_starred
FROM posts_with_tools pwt
WHERE 
  websearch_to_tsquery('english', $1) @@ (SELECT content_vector FROM posts WHERE id = pwt.id) AND ((sqlc.arg(is_authenticated)::boolean = true AND pwt.author_id = sqlc.arg(authenticated_id)) OR pwt.is_published)
ORDER BY 
  rank DESC
LIMIT $2 OFFSET $3;

-- name: SearchTool :many
SELECT
  *,
  sqlc.arg(is_authenticated)::boolean = true AND EXISTS(SELECT 1 FROM stack_items si WHERE si.profile_id = sqlc.arg(authenticated_id) AND si.tool_id = twd.id) AS is_in_stack,
  sqlc.arg(is_authenticated)::boolean = true AND EXISTS(SELECT 1 FROM watchlist_items wi WHERE wi.profile_id = sqlc.arg(authenticated_id) AND wi.tool_id = twd.id) AS is_in_watchlist,
  ts_rank_cd((SELECT vector FROM tools WHERE id = twd.id), (websearch_to_tsquery('english', $1) || websearch_to_tsquery('simple', $1))) AS rank,
  COUNT(*) OVER() AS total_count
FROM tools_with_details twd
WHERE (websearch_to_tsquery('english', $1) || websearch_to_tsquery('simple', $1)) @@ (SELECT vector FROM tools WHERE id = twd.id)
  AND NOT EXISTS (SELECT 1 FROM tools th WHERE th.id = twd.id AND th.hidden_at IS NOT NULL)
ORDER BY rank DESC
LIMIT $2 OFFSET $3;

-- name: SearchProfile :many
SELECT
  p.id,
  p.username,
  p.display_name,
  p.avatar_url,
  p.created_at,
  p.updated_at,
  ts_rank_cd(p.vector, websearch_to_tsquery('simple', $1)) AS rank,
  COUNT(*) OVER() AS total_count
FROM
  profiles p
WHERE
  websearch_to_tsquery('simple', $1) @@ p.vector
ORDER BY
  rank DESC
LIMIT $2 OFFSET $3;

-- name: GetTool :one
-- A hidden tool's page still loads; is_hidden tells the page to ask search
-- engines not to index it.
SELECT
  twd.*,
  EXISTS(SELECT 1 FROM tool_owners tow WHERE tow.tool_id = twd.id) AS is_claimed,
  EXISTS(SELECT 1 FROM tools th WHERE th.id = twd.id AND th.hidden_at IS NOT NULL) AS is_hidden,
  -- Tool page "In X active stacks" card. Active stack only, and without the
  -- excluded accounts: the same rule as the rankings, so the numbers match.
  (
    SELECT COUNT(*) FROM stack_items sc
    JOIN profiles scp ON scp.id = sc.profile_id
    WHERE sc.tool_id = twd.id AND scp.username <> ALL(sqlc.arg(excluded)::text[])
  )::int AS active_stack_count
FROM tools_with_details twd
WHERE twd.id = sqlc.arg(id);

-- name: GetToolAuthenticated :one
SELECT
  *,
  -- User status
  EXISTS(SELECT 1 FROM stack_items si WHERE si.profile_id = sqlc.arg(profile_id) AND si.tool_id = twd.id) AS is_in_stack,
  EXISTS(SELECT 1 FROM watchlist_items wi WHERE wi.profile_id = sqlc.arg(profile_id) AND wi.tool_id = twd.id) AS is_in_watchlist,
  EXISTS(SELECT 1 FROM old_stack_items oi WHERE oi.profile_id = sqlc.arg(profile_id) AND oi.tool_id = twd.id) AS is_in_old_stack,
  EXISTS(SELECT 1 FROM tool_follows tf WHERE tf.profile_id = sqlc.arg(profile_id) AND tf.tool_id = twd.id) AS is_followed,
  -- Page ownership: is_owner unlocks the inline editors, is_claimed hides the
  -- "Claim this page" call to action once somebody has taken the page over.
  EXISTS(SELECT 1 FROM tool_owners tow WHERE tow.profile_id = sqlc.arg(profile_id) AND tow.tool_id = twd.id) AS is_owner,
  EXISTS(SELECT 1 FROM tool_owners tow2 WHERE tow2.tool_id = twd.id) AS is_claimed,
  EXISTS(SELECT 1 FROM tools th WHERE th.id = twd.id AND th.hidden_at IS NOT NULL) AS is_hidden,
  (
    SELECT COUNT(*) FROM stack_items sc
    JOIN profiles scp ON scp.id = sc.profile_id
    WHERE sc.tool_id = twd.id AND scp.username <> ALL(sqlc.arg(excluded)::text[])
  )::int AS active_stack_count,
  -- The viewer already asked for an affiliate link for this tool.
  EXISTS(SELECT 1 FROM affiliate_link_requests ar WHERE ar.profile_id = sqlc.arg(profile_id) AND ar.tool_id = twd.id) AS is_affiliate_requested
FROM tools_with_details twd
WHERE twd.id = sqlc.arg(id);

-- name: ListToolStacks :many
-- People with the tool in their ACTIVE stack, for the "Stacks with {tool}"
-- block on the tool page, without the excluded accounts. People who published a
-- post using the tool come first, then the biggest stacks. `tools` is the start
-- of the person's active stack (visible tools only, plus this tool even if
-- hidden), this tool first; tool_count is how many there are in all.
WITH people AS (
  SELECT
    p.id, p.username, p.display_name, p.bio, p.avatar_url,
    EXISTS(
      SELECT 1 FROM posts po
      JOIN post_tools pt ON pt.post_id = po.id
      WHERE po.author_id = p.id AND po.is_published AND pt.tool_id = sqlc.arg(tool_id)::uuid
        AND NOT EXISTS (
          SELECT 1 FROM tool_tickets tt
          WHERE tt.post_id = po.id AND tt.status IN ('pending', 'rejected')
        )
    ) AS has_post,
    (
      SELECT COUNT(*) FROM stack_items s3
      JOIN tools t3 ON t3.id = s3.tool_id
      WHERE s3.profile_id = p.id AND (t3.hidden_at IS NULL OR t3.id = sqlc.arg(tool_id)::uuid)
    )::int AS tool_count,
    COUNT(*) OVER() AS total_count
  FROM stack_items si
  JOIN profiles p ON p.id = si.profile_id
  WHERE si.tool_id = sqlc.arg(tool_id)::uuid
    AND p.username <> ALL(sqlc.arg(excluded)::text[])
  ORDER BY has_post DESC, tool_count DESC, p.username
  LIMIT sqlc.arg(row_limit)
)
SELECT
  pe.id, pe.username, pe.display_name, pe.bio, pe.avatar_url, pe.tool_count,
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object('id', x.id, 'name', x.name, 'logo_url', x.logo_url)
      ORDER BY (x.id = sqlc.arg(tool_id)::uuid) DESC, x.name
    )
    FROM (
      SELECT t.id, t.name, t.logo_url
      FROM stack_items si2
      JOIN tools t ON t.id = si2.tool_id
      WHERE si2.profile_id = pe.id
        AND (t.hidden_at IS NULL OR t.id = sqlc.arg(tool_id)::uuid)
      ORDER BY (t.id = sqlc.arg(tool_id)::uuid) DESC, t.name
      LIMIT 6
    ) x
  ), '[]'::jsonb)::jsonb AS tools,
  pe.total_count
FROM people pe
ORDER BY pe.has_post DESC, pe.tool_count DESC, pe.username;

-- name: AddAffiliateLinkRequest :exec
INSERT INTO affiliate_link_requests (profile_id, tool_id)
VALUES ($1, $2)
ON CONFLICT (profile_id, tool_id) DO NOTHING;

-- name: RemoveAffiliateLinkRequest :exec
DELETE FROM affiliate_link_requests
WHERE profile_id = $1 AND tool_id = $2;

-- name: GetTopPosts :many
SELECT *
FROM posts_with_tools
WHERE is_published
ORDER BY updated_at DESC
LIMIT $1;

-- name: ListPublishedPosts :many
-- Public browse listing: published posts, optionally filtered by type and a
-- name/description search, with a selectable sort. Posts whose tool is still
-- pending (or was rejected) stay hidden, same as the profile listings.
SELECT
  pwt.*,
  COUNT(*) OVER() AS total_count
FROM posts_with_tools pwt
WHERE pwt.is_published
  AND (sqlc.arg(use_type_filter)::boolean = false OR pwt.type = sqlc.arg(type_filter))
  AND (
    sqlc.arg(search)::text = ''
    OR pwt.name ILIKE '%' || sqlc.arg(search)::text || '%'
    OR pwt.description ILIKE '%' || sqlc.arg(search)::text || '%'
  )
  AND (
    sqlc.arg(use_tool_filter)::boolean = false
    OR EXISTS (
      SELECT 1 FROM post_tools pt
      WHERE pt.post_id = pwt.id AND pt.tool_id = sqlc.arg(tool_filter)
    )
  )
  -- A category slug. A parent's slug includes its subcategories' posts, as on
  -- the category pages (GetToolsByCategory).
  AND (
    sqlc.arg(use_category_filter)::boolean = false
    OR EXISTS (
      SELECT 1 FROM post_effective_categories pec
      JOIN categories pc_c ON pc_c.id = pec.category_id
      LEFT JOIN categories pc_p ON pc_p.id = pc_c.parent_id
      WHERE pec.post_id = pwt.id
        AND (pc_c.slug = sqlc.arg(category_filter)::text OR pc_p.slug = sqlc.arg(category_filter)::text)
    )
  )
  -- Alternatives posts about one tool (the "Alternatives to X" page).
  AND (sqlc.narg(subject_filter)::uuid IS NULL OR pwt.subject_tool_id = sqlc.narg(subject_filter)::uuid)
  AND NOT EXISTS (
    SELECT 1 FROM tool_tickets tt
    WHERE tt.post_id = pwt.id AND tt.status IN ('pending', 'rejected')
  )
  -- Empty unless the caller asks for the showcase (no test accounts).
  AND pwt.author_username <> ALL(sqlc.arg(excluded)::text[])
ORDER BY
  CASE WHEN sqlc.arg(sort)::text = 'name' THEN pwt.name END ASC,
  CASE WHEN sqlc.arg(sort)::text = 'created' THEN pwt.created_at END DESC,
  CASE WHEN sqlc.arg(sort)::text = 'stars'
    THEN (SELECT COUNT(*) FROM post_stars ps WHERE ps.post_id = pwt.id) END DESC,
  pwt.updated_at DESC
LIMIT $1 OFFSET $2;

-- name: GetPublishedPostToolFacets :many
-- Tools used across published posts, with how many posts use each — the "Tools"
-- facet on the /playbooks browse page.
SELECT
  t.id,
  t.name,
  COALESCE(t.logo_url, '') AS logo_url,
  COUNT(DISTINCT pt.post_id)::int AS post_count
FROM tools t
JOIN post_tools pt ON pt.tool_id = t.id
JOIN posts p ON p.id = pt.post_id
WHERE p.is_published
  AND NOT EXISTS (
    SELECT 1 FROM tool_tickets tt
    WHERE tt.post_id = p.id AND tt.status IN ('pending', 'rejected')
  )
GROUP BY t.id, t.name, t.logo_url
ORDER BY post_count DESC, t.name ASC
LIMIT $1;

-- name: GetPublishedPostCategoryFacets :many
-- Parent categories with how many published posts fall under them (a post
-- counts once per parent, however many of its subcategories belong to it): the
-- "Category" facet on /playbooks. Same visibility rule as the list there, which
-- shows everyone, so the counts match it.
SELECT
  f.id,
  f.name,
  f.slug,
  COUNT(DISTINCT pec.post_id)::int AS post_count
FROM post_effective_categories pec
JOIN categories c ON c.id = pec.category_id
JOIN categories f ON f.id = COALESCE(c.parent_id, c.id)
JOIN posts p ON p.id = pec.post_id
WHERE p.is_published
  AND f.retired_at IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM tool_tickets tt
    WHERE tt.post_id = p.id AND tt.status IN ('pending', 'rejected')
  )
GROUP BY f.id, f.name, f.slug
ORDER BY post_count DESC, f.name ASC
LIMIT $1;

-- name: ListPostCategories :many
-- The categories of these posts, in order (position 0 = the main one). Merged
-- into the list and single-post responses by the handlers.
SELECT
  pec.post_id,
  c.id,
  c.name,
  c.slug,
  COALESCE(par.name, '') AS parent_name,
  COALESCE(par.slug, '') AS parent_slug,
  pec.position
FROM post_effective_categories pec
JOIN categories c ON c.id = pec.category_id
LEFT JOIN categories par ON par.id = c.parent_id
WHERE pec.post_id = ANY(sqlc.arg(post_ids)::uuid[])
ORDER BY pec.post_id, pec.position;

-- name: ListSimilarTools :many
-- The generated list on /tool/{slug}/alternatives: visible tools sharing a
-- subcategory with the tool, those sharing its MAIN subcategory (position 0)
-- first, then by how many active stacks hold them. Stack counts leave out the
-- excluded accounts, as on the tool page; playbook_count is published posts of
-- any type naming the tool, with the same rule as ListPublishedPosts.
WITH mine AS (
  -- Retired categories only linger on hidden tools and old tickets: never match on them.
  SELECT mtc.category_id, mtc.position FROM tool_categories mtc
  JOIN categories mc ON mc.id = mtc.category_id
  WHERE mtc.tool_id = sqlc.arg(tool_id)::uuid AND mc.retired_at IS NULL
)
SELECT
  t.id, t.name, t.description, COALESCE(t.logo_url, '') AS logo_url,
  bool_or(m.position = 0)::boolean AS shares_main_category,
  (
    SELECT COUNT(*) FROM stack_items si
    JOIN profiles sp ON sp.id = si.profile_id
    WHERE si.tool_id = t.id AND sp.username <> ALL(sqlc.arg(excluded)::text[])
  )::int AS stack_count,
  (
    SELECT COUNT(*) FROM post_tools pt
    JOIN posts p ON p.id = pt.post_id
    JOIN profiles pa ON pa.id = p.author_id
    WHERE pt.tool_id = t.id AND p.is_published
      AND pa.username <> ALL(sqlc.arg(excluded)::text[])
      AND NOT EXISTS (
        SELECT 1 FROM tool_tickets tt
        WHERE tt.post_id = p.id AND tt.status IN ('pending', 'rejected')
      )
  )::int AS playbook_count
FROM tools t
JOIN tool_categories tc ON tc.tool_id = t.id
JOIN mine m ON m.category_id = tc.category_id
WHERE t.id <> sqlc.arg(tool_id)::uuid
  AND t.hidden_at IS NULL
GROUP BY t.id, t.name, t.description, t.logo_url
ORDER BY shares_main_category DESC, stack_count DESC, playbook_count DESC, t.name ASC
LIMIT sqlc.arg(row_limit);

-- name: GetPublishedPostTypeCounts :one
-- Counts for the /playbooks filter chips. There is no combo_count any more:
-- the type was folded into 'playbook', so a combo column would now always
-- read zero.
SELECT
  COUNT(*)::int AS all_count,
  COUNT(*) FILTER (WHERE p.type = 'playbook')::int AS playbook_count,
  COUNT(*) FILTER (WHERE p.type = 'comparison')::int AS comparison_count,
  COUNT(*) FILTER (WHERE p.type = 'alternatives')::int AS alternatives_count
FROM posts p
JOIN profiles au ON au.id = p.author_id
WHERE p.is_published
  AND au.username <> ALL(sqlc.arg(excluded)::text[])
  AND NOT EXISTS (
    SELECT 1 FROM tool_tickets tt
    WHERE tt.post_id = p.id AND tt.status IN ('pending', 'rejected')
  )
  -- Same tool filter as ListPublishedPosts, so the chip counts match the list
  -- on /playbooks?tool= and on a tool page.
  AND (
    sqlc.arg(use_tool_filter)::boolean = false
    OR EXISTS (
      SELECT 1 FROM post_tools pt
      WHERE pt.post_id = p.id AND pt.tool_id = sqlc.arg(tool_filter)::uuid
    )
  )
  -- Same category filter as ListPublishedPosts.
  AND (
    sqlc.arg(use_category_filter)::boolean = false
    OR EXISTS (
      SELECT 1 FROM post_effective_categories pec
      JOIN categories pc_c ON pc_c.id = pec.category_id
      LEFT JOIN categories pc_p ON pc_p.id = pc_c.parent_id
      WHERE pec.post_id = p.id
        AND (pc_c.slug = sqlc.arg(category_filter)::text OR pc_p.slug = sqlc.arg(category_filter)::text)
    )
  );

-- name: GetTopCategories :many
-- Counts visible tools only, so a category whose tools are all hidden drops out.
-- parent_* is empty for a category that has no parent.
SELECT
  c.id,
  c.name,
  c.slug,
  COUNT(tc.tool_id) AS tool_count,
  c.sort_order,
  COALESCE(p.name, '') AS parent_name,
  COALESCE(p.slug, '') AS parent_slug,
  COALESCE(p.sort_order, 0) AS parent_sort_order
FROM
  categories c
LEFT JOIN
  categories p ON p.id = c.parent_id
LEFT JOIN
  tool_categories tc ON c.id = tc.category_id
    AND EXISTS (SELECT 1 FROM tools t WHERE t.id = tc.tool_id AND t.hidden_at IS NULL)
WHERE
  c.retired_at IS NULL
GROUP BY
  c.id, c.name, c.slug, c.sort_order, p.name, p.slug, p.sort_order
HAVING
  COUNT(tc.tool_id) > 0
ORDER BY 
  tool_count DESC, c.name ASC
LIMIT $1;

-- name: ListTools :many
-- Public browse listing for /tools: all visible tools, optional name/description
-- search and category (slug) filter, with a selectable sort.
SELECT
  twd.id, twd.name, twd.description, twd.logo_url, twd.created_at, twd.updated_at, twd.categories, twd.vendor,
  COUNT(*) OVER() AS total_count
FROM tools_with_details twd
WHERE NOT EXISTS (SELECT 1 FROM tools th WHERE th.id = twd.id AND th.hidden_at IS NOT NULL)
  AND (
    sqlc.arg(search)::text = ''
    OR twd.name ILIKE '%' || sqlc.arg(search)::text || '%'
    OR twd.description ILIKE '%' || sqlc.arg(search)::text || '%'
  )
  AND (
    sqlc.arg(category_slug)::text = ''
    OR EXISTS (
      SELECT 1 FROM tool_categories tc
      JOIN categories c ON tc.category_id = c.id
      LEFT JOIN categories p ON p.id = c.parent_id
      WHERE tc.tool_id = twd.id
        AND (
          c.slug = sqlc.arg(category_slug)::text
          OR p.slug = sqlc.arg(category_slug)::text
          -- a link to an old category keeps working
          OR EXISTS (
            SELECT 1 FROM categories o
            WHERE o.slug = sqlc.arg(category_slug)::text AND o.retired_at IS NOT NULL AND o.replaced_by = c.id
          )
        )
    )
)
ORDER BY
  CASE WHEN sqlc.arg(sort)::text = 'newest' THEN twd.created_at END DESC,
  CASE WHEN sqlc.arg(sort)::text = 'updated' THEN twd.updated_at END DESC,
  twd.name ASC
LIMIT $1 OFFSET $2;

-- name: GetToolsByCategory :many
SELECT
  *,
  COUNT(*) OVER() AS total_count
FROM tools_with_details twd
WHERE EXISTS (
  SELECT 1 
  FROM tool_categories tc2
  JOIN categories c2 ON tc2.category_id = c2.id
  LEFT JOIN categories p2 ON p2.id = c2.parent_id
  WHERE tc2.tool_id = twd.id AND (c2.slug = $1 OR p2.slug = $1)
)
AND NOT EXISTS (SELECT 1 FROM tools th WHERE th.id = twd.id AND th.hidden_at IS NOT NULL)
ORDER BY name
LIMIT $2 OFFSET $3;

-- name: GetCategoryBySlug :one
-- is_retired with an empty replaced_by_slug means the category went nowhere.
SELECT
  c.id, c.name, c.slug,
  COALESCE(p.name, '') AS parent_name,
  COALESCE(p.slug, '') AS parent_slug,
  (c.retired_at IS NOT NULL)::bool AS is_retired,
  COALESCE(n.slug, '') AS replaced_by_slug
FROM categories c
LEFT JOIN categories p ON p.id = c.parent_id
LEFT JOIN categories n ON n.id = c.replaced_by
WHERE c.slug = $1;

-- name: GetToolFromTicket :one
SELECT
  tt.tool_name AS name,
  tt.tool_description AS description,
  '' AS logo_url,
  tt.created_at,
  tt.created_at AS updated_at,
  -- Aggregate categories into JSON array from ticket categories
  COALESCE(
    jsonb_agg(
      DISTINCT jsonb_build_object(
        'id', c.id,
        'name', c.name
      )
    ) FILTER (WHERE c.id IS NOT NULL),
    '[]'::jsonb
  ) AS categories,
  -- No vendor for ticket tools
  NULL AS vendor
FROM
  tool_tickets tt
LEFT JOIN
  tool_ticket_categories ttc ON tt.id = ttc.ticket_id
LEFT JOIN
  categories c ON ttc.category_id = c.id
WHERE
  tt.id = $1
GROUP BY
  tt.id, tt.tool_name, tt.tool_description, tt.created_at;

-- name: CreateToolTicket :one
INSERT INTO tool_tickets (
  post_id, requested_by, tool_name, tool_description, tool_website
) VALUES (
  $1, $2, $3, $4, $5
)
RETURNING id;

-- name: CreateStandaloneToolTicket :one
-- A tool suggestion not tied to any playbook (from the /tools "Add tool" flow).
INSERT INTO tool_tickets (
  post_id, requested_by, tool_name, tool_description, tool_website
) VALUES (
  NULL, $1, $2, $3, $4
)
RETURNING id;

-- name: AddToolTicketCategories :copyfrom
INSERT INTO tool_ticket_categories (ticket_id, category_id)
VALUES ($1, $2);

-- name: ListToolTickets :many
SELECT
  tt.id,
  tt.post_id,
  tt.requested_by,
  tt.tool_name,
  tt.tool_description,
  tt.tool_website,
  tt.status,
  tt.rejection_reason,
  tt.resolved_tool_id,
  tt.resolved_by,
  tt.resolved_at,
  tt.created_at,
  tt.updated_at,
  p.name AS post_name,
  p.slug AS post_slug,
  requester.username AS requester_username,
  resolver.username AS resolver_username,
  COALESCE(
    jsonb_agg(
      DISTINCT jsonb_build_object(
        'id', c.id,
        'name', c.name
      )
    ) FILTER (WHERE c.id IS NOT NULL),
    '[]'::jsonb
  ) AS categories,
  COUNT(*) OVER() AS total_count
FROM
  tool_tickets tt
LEFT JOIN
  posts p ON tt.post_id = p.id
JOIN
  profiles requester ON tt.requested_by = requester.id
LEFT JOIN
  profiles resolver ON tt.resolved_by = resolver.id
LEFT JOIN
  tool_ticket_categories ttc ON tt.id = ttc.ticket_id
LEFT JOIN
  categories c ON ttc.category_id = c.id
WHERE
  (sqlc.arg(status)::text = '' OR tt.status = sqlc.arg(status)::text)
GROUP BY
  tt.id, p.name, p.slug, requester.username, resolver.username
ORDER BY
  tt.created_at DESC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: ToolExists :one
-- tool_tickets.resolved_tool_id has no foreign key, so resolving a ticket with
-- an existing tool checks this first.
SELECT EXISTS (SELECT 1 FROM tools WHERE id = $1);
-- name: GetToolTicket :one
SELECT
  tt.id,
  tt.post_id,
  tt.requested_by,
  tt.tool_name,
  tt.tool_description,
  tt.tool_website,
  tt.status,
  tt.rejection_reason,
  tt.resolved_tool_id,
  tt.resolved_by,
  tt.resolved_at,
  tt.created_at,
  tt.updated_at,
  p.name AS post_name,
  p.slug AS post_slug,
  requester.username AS requester_username,
  resolver.username AS resolver_username,
  COALESCE(
    json_agg(
      DISTINCT jsonb_build_object(
        'id', c.id,
        'name', c.name
      )
    ) FILTER (WHERE c.id IS NOT NULL),
    '[]'
  ) AS categories
FROM
  tool_tickets tt
LEFT JOIN
  posts p ON tt.post_id = p.id
JOIN
  profiles requester ON tt.requested_by = requester.id
LEFT JOIN
  profiles resolver ON tt.resolved_by = resolver.id
LEFT JOIN
  tool_ticket_categories ttc ON tt.id = ttc.ticket_id
LEFT JOIN
  categories c ON ttc.category_id = c.id
WHERE
  tt.id = $1
GROUP BY
  tt.id, p.name, p.slug, requester.username, resolver.username;

-- name: ResolveToolTicketWithExisting :execrows
UPDATE tool_tickets
SET
  status = 'resolved',
  resolved_tool_id = $2,
  resolved_by = $3,
  resolved_at = now(),
  updated_at = now()
-- "resolved" is final. Without this, rejecting a resolved ticket and resolving
-- it again re-sent the requester's "tool approved" email each cycle, and two
-- concurrent resolves both succeeded. Zero rows means the caller answers 409.
WHERE id = $1 AND status <> 'resolved';

-- name: ResolveToolTicketWithNew :execrows
UPDATE tool_tickets
SET
  status = 'resolved',
  resolved_tool_id = $2,
  resolved_by = $3,
  resolved_at = now(),
  updated_at = now()
-- "resolved" is final. Without this, rejecting a resolved ticket and resolving
-- it again re-sent the requester's "tool approved" email each cycle, and two
-- concurrent resolves both succeeded. Zero rows means the caller answers 409.
WHERE id = $1 AND status <> 'resolved';

-- name: RejectToolTicket :execrows
-- The reason is shown to the requester (notification and email) and to admins;
-- it is never selected by a requester-facing or public query.
UPDATE tool_tickets
SET
  status = 'rejected',
  rejection_reason = sqlc.arg(reason),
  resolved_by = sqlc.arg(resolved_by),
  resolved_at = now(),
  updated_at = now()
-- "resolved" is final. Without this, rejecting a resolved ticket and resolving
-- it again re-sent the requester's "tool approved" email each cycle, and two
-- concurrent resolves both succeeded. Zero rows means the caller answers 409.
WHERE id = sqlc.arg(id) AND status <> 'resolved';

-- name: LockToolTicketStatus :one
-- Rejecting reads the ticket's previous status to decide whether this is the
-- first rejection (notify) or a re-rejection (only the reason changes). FOR
-- UPDATE makes two concurrent rejects take turns, so only one sees "pending".
-- requester_exists: tool_tickets.requested_by has no foreign key, but a
-- notification's recipient does. Without this, a ticket whose requester's
-- profile was deleted could never be rejected (the notification insert fails
-- and aborts the transaction); such a rejection simply notifies nobody.
SELECT tt.status, tt.requested_by, tt.tool_name,
       EXISTS(SELECT 1 FROM profiles p WHERE p.id = tt.requested_by) AS requester_exists
FROM tool_tickets tt
WHERE tt.id = sqlc.arg(id)
FOR UPDATE OF tt;

-- name: AddPostToolSafe :exec
INSERT INTO post_tools (post_id, tool_id)
VALUES ($1, $2)
ON CONFLICT (post_id, tool_id) DO NOTHING;

-- name: GetPostTypeForToolEdit :one
-- FOR UPDATE so two concurrent tool edits cannot each remove a tool and leave
-- the post under its minimum. No row means it is not the caller's post.
SELECT type AS post_type, subject_tool_id FROM posts
WHERE id = sqlc.arg(post_id) AND author_id = sqlc.arg(author_id)
FOR UPDATE;

-- name: SetPostSubjectTool :exec
-- Changes an alternatives post's subject. Called inside setTools after the row
-- was locked by GetPostTypeForToolEdit and the author checked there.
UPDATE posts SET subject_tool_id = sqlc.arg(subject_tool_id), updated_at = now()
WHERE id = sqlc.arg(post_id) AND type = 'alternatives';

-- name: ListPostTicketsByID :many
-- The state of the suggestions an edit wants to keep, which may have changed
-- since the page loaded. Scoped to the post, so another post's ticket id is
-- simply not found.
SELECT id, status, resolved_tool_id FROM tool_tickets
WHERE post_id = sqlc.arg(post_id) AND id = ANY(sqlc.arg(ticket_ids)::uuid[]);

-- name: RemovePostToolsExcept :exec
DELETE FROM post_tools
WHERE post_id = sqlc.arg(post_id) AND NOT (tool_id = ANY(sqlc.arg(keep)::uuid[]));

-- name: WithdrawPostTicketsExcept :exec
-- A removed suggestion is deleted, not rejected: nobody reviewed it, and a
-- rejected ticket would file the post under the author's Rejected tab. Only
-- pending ones, so a decision already made stays on record.
DELETE FROM tool_tickets
WHERE post_id = sqlc.arg(post_id) AND status = 'pending'
  AND NOT (id = ANY(sqlc.arg(keep)::uuid[]));

-- name: ListToolTicketsForAlert :many
-- The admin "new tool suggested" digest. Pending only: a suggestion withdrawn
-- (deleted) or already decided before the digest went out is not news.
SELECT
  tt.id,
  tt.tool_name,
  COALESCE(tt.tool_description, '')::text AS tool_description,
  COALESCE(tt.tool_website, '')::text AS tool_website,
  requester.username AS requester_username,
  p.name AS post_name,
  COALESCE(array_agg(c.name ORDER BY c.name) FILTER (WHERE c.id IS NOT NULL), '{}')::text[] AS category_names
FROM tool_tickets tt
JOIN profiles requester ON tt.requested_by = requester.id
LEFT JOIN posts p ON tt.post_id = p.id
LEFT JOIN tool_ticket_categories ttc ON tt.id = ttc.ticket_id
LEFT JOIN categories c ON ttc.category_id = c.id
WHERE tt.id = ANY(sqlc.arg(ticket_ids)::uuid[])
  AND tt.status = 'pending'
GROUP BY tt.id, requester.username, p.name
ORDER BY tt.created_at;

-- name: AddToWatchlist :exec
INSERT INTO watchlist_items (profile_id, tool_id)
VALUES ($1, $2)
ON CONFLICT (profile_id, tool_id) DO NOTHING;

-- name: AddToStack :exec
INSERT INTO stack_items (profile_id, tool_id)
VALUES ($1, $2)
ON CONFLICT (profile_id, tool_id) DO NOTHING;

-- name: RemoveFromWatchlist :exec
DELETE FROM watchlist_items 
WHERE profile_id = $1 AND tool_id = $2;

-- name: RemoveFromStack :exec
DELETE FROM stack_items
WHERE profile_id = $1 AND tool_id = $2;

-- name: AddToOldStack :exec
INSERT INTO old_stack_items (profile_id, tool_id)
VALUES ($1, $2)
ON CONFLICT (profile_id, tool_id) DO NOTHING;

-- name: RemoveFromOldStack :exec
DELETE FROM old_stack_items
WHERE profile_id = $1 AND tool_id = $2;

-- name: FollowTool :exec
INSERT INTO tool_follows (profile_id, tool_id)
VALUES ($1, $2)
ON CONFLICT (profile_id, tool_id) DO NOTHING;

-- name: UnfollowTool :exec
DELETE FROM tool_follows
WHERE profile_id = $1 AND tool_id = $2;

-- name: ListUserFollowedTools :many
SELECT
  twd.id, twd.name, twd.description, twd.logo_url, twd.created_at, twd.updated_at, twd.categories, twd.vendor, tf.added_at
FROM tools_with_details twd
JOIN tool_follows tf ON tf.tool_id = twd.id
JOIN profiles p ON p.id = tf.profile_id
WHERE p.username = $1
ORDER BY twd.name;

-- name: ListUserStack :many
SELECT
  twd.id, twd.name, twd.description, twd.logo_url, twd.created_at, twd.updated_at, twd.categories, twd.vendor, si.added_at
FROM tools_with_details twd
JOIN stack_items si ON si.tool_id = twd.id
JOIN profiles p ON p.id = si.profile_id
WHERE p.username = $1
ORDER BY twd.name;

-- name: ListUserWatchlist :many
SELECT
  twd.id, twd.name, twd.description, twd.logo_url, twd.created_at, twd.updated_at, twd.categories, twd.vendor, wi.added_at
FROM tools_with_details twd
JOIN watchlist_items wi ON wi.tool_id = twd.id
JOIN profiles p ON p.id = wi.profile_id
WHERE p.username = $1
ORDER BY twd.name;

-- name: ListUserOldStack :many
SELECT
  twd.id, twd.name, twd.description, twd.logo_url, twd.created_at, twd.updated_at, twd.categories, twd.vendor, oi.added_at
FROM tools_with_details twd
JOIN old_stack_items oi ON oi.tool_id = twd.id
JOIN profiles p ON p.id = oi.profile_id
WHERE p.username = $1
ORDER BY twd.name;

-- name: ListUserKeyTools :many
SELECT
  twd.id, twd.name, twd.description, twd.logo_url, twd.created_at, twd.updated_at, twd.categories, twd.vendor
FROM tools_with_details twd
JOIN key_tools kt ON kt.tool_id = twd.id
JOIN profiles p ON p.id = kt.profile_id
WHERE p.username = $1
ORDER BY kt.position;

-- name: RemoveAllKeyTools :exec
DELETE FROM key_tools
WHERE profile_id = $1;

-- name: AddKeyTool :exec
INSERT INTO key_tools (profile_id, tool_id, position)
VALUES ($1, $2, $3)
ON CONFLICT (profile_id, tool_id) DO UPDATE SET position = EXCLUDED.position;

-- name: ListUserKeyPlaybooks :many
SELECT
  pwt.id, pwt.type, pwt.name, pwt.slug, pwt.description, pwt.updated_at, pwt.created_at, pwt.last_draft_update, pwt.last_publish, pwt.author_id, pwt.is_published, pwt.author_username, pwt.tools, pwt.subject_tool_id
FROM posts_with_tools pwt
JOIN key_playbooks kp ON kp.post_id = pwt.id
JOIN profiles p ON p.id = kp.profile_id
WHERE p.username = $1 AND pwt.is_published
ORDER BY kp.position;

-- name: RemoveAllKeyPlaybooks :exec
DELETE FROM key_playbooks
WHERE profile_id = $1;

-- name: AddKeyPlaybook :exec
INSERT INTO key_playbooks (profile_id, post_id, position)
SELECT $1, $2, $3
WHERE EXISTS (SELECT 1 FROM posts WHERE id = $2 AND author_id = $1)
ON CONFLICT (profile_id, post_id) DO UPDATE SET position = EXCLUDED.position;

-- name: AutocompleteCategory :many
-- Only categories a tool can be put in: not retired, and not a parent.
SELECT
  id,
  name,
  slug,
  similarity(name, $1) AS rank
FROM
  categories
WHERE
  (name % $1 OR name ILIKE $1 || '%')
  AND retired_at IS NULL
  AND NOT EXISTS (SELECT 1 FROM categories child WHERE child.parent_id = categories.id)
ORDER BY
  rank DESC, name ASC
LIMIT $2;

-- name: GetTopRecommendedUsers :many
WITH user_embedding AS (
  SELECT embedding FROM profiles WHERE id = $1
)
SELECT
  p.id,
  p.username,
  p.display_name,
  (1 - (user_embedding.embedding <=> p.embedding))::REAL AS cosine_similarity,
  COALESCE(
    (SELECT COUNT(*) 
     FROM posts 
     WHERE author_id = p.id 
     AND is_published = true), 
    0
  )::INTEGER AS post_count
FROM
  profiles p,
  user_embedding
WHERE
  p.id != $1 
  AND p.embedding IS NOT NULL 
  AND user_embedding.embedding IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM user_follows 
    WHERE follower_id = $1 AND followee_id = p.id
  )
ORDER BY
  cosine_similarity DESC
LIMIT $2;

-- name: GetCommunityPeople :many
-- "People you may be interested in" on /community. People only (not company
-- pages, not test accounts, not the viewer, not people the viewer follows),
-- and only people with content: at least one visible tool in their active
-- stack or one published playbook. Hidden tools never count.
-- common_count: visible tools in both the viewer's active stack and theirs.
-- common_tools: up to 3 of those; top_tools: up to 3 of their visible tools
-- (shown when nothing is in common). Both most-stacked tools first.
-- latest_post: their newest published post {name, slug}, or null.
-- Order: tools in common, then playbooks, then profile similarity, then name.
WITH
  viewer_tools AS (
    SELECT si.tool_id
    FROM stack_items si
    JOIN tools t ON t.id = si.tool_id AND t.hidden_at IS NULL
    WHERE si.profile_id = sqlc.arg(viewer_id)::uuid
  ),
  tool_pop AS (
    SELECT si.tool_id, COUNT(*)::int AS n FROM stack_items si GROUP BY si.tool_id
  ),
  visible_items AS (
    SELECT
      si.profile_id,
      t.id,
      t.name,
      COALESCE(t.logo_url, '') AS logo_url,
      COALESCE(tp.n, 0) AS pop,
      EXISTS (SELECT 1 FROM viewer_tools vt WHERE vt.tool_id = si.tool_id) AS common
    FROM stack_items si
    JOIN tools t ON t.id = si.tool_id AND t.hidden_at IS NULL
    LEFT JOIN tool_pop tp ON tp.tool_id = si.tool_id
  ),
  stack_stats AS (
    SELECT
      vi.profile_id,
      COUNT(*)::int AS tool_count,
      COUNT(*) FILTER (WHERE vi.common)::int AS common_count
    FROM visible_items vi
    GROUP BY vi.profile_id
  ),
  published AS (
    SELECT po.author_id, po.name, po.slug, COALESCE(po.last_publish, po.created_at) AS published_at
    FROM posts po
    WHERE po.is_published
      AND NOT EXISTS (
        SELECT 1 FROM tool_tickets tt
        WHERE tt.post_id = po.id AND tt.status IN ('pending', 'rejected')
      )
  ),
  post_stats AS (
    SELECT pu.author_id, COUNT(*)::int AS post_count FROM published pu GROUP BY pu.author_id
  ),
  base AS (
    SELECT
      p.id,
      p.username,
      p.display_name,
      p.avatar_url,
      COALESCE(ss.tool_count, 0)::int AS tool_count,
      COALESCE(ss.common_count, 0)::int AS common_count,
      COALESCE(ps.post_count, 0)::int AS post_count,
      COALESCE((
        SELECT (1 - (me.embedding <=> p.embedding))::real
        FROM profiles me
        WHERE me.id = sqlc.arg(viewer_id)::uuid
          AND me.embedding IS NOT NULL AND p.embedding IS NOT NULL
      ), -2)::real AS similarity
    FROM profiles p
    LEFT JOIN stack_stats ss ON ss.profile_id = p.id
    LEFT JOIN post_stats ps ON ps.author_id = p.id
    WHERE p.id <> sqlc.arg(viewer_id)::uuid
      AND NOT p.is_company
      AND p.username <> ALL(sqlc.arg(excluded)::text[])
      AND NOT EXISTS (
        SELECT 1 FROM user_follows uf
        WHERE uf.follower_id = sqlc.arg(viewer_id)::uuid AND uf.followee_id = p.id
      )
      AND (COALESCE(ss.tool_count, 0) > 0 OR COALESCE(ps.post_count, 0) > 0)
  )
SELECT
  b.id,
  b.username,
  b.display_name,
  b.avatar_url,
  b.tool_count,
  b.common_count,
  b.post_count,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'logo_url', x.logo_url) ORDER BY x.pop DESC, x.name ASC)
    FROM (
      SELECT vi.id, vi.name, vi.logo_url, vi.pop FROM visible_items vi
      WHERE vi.profile_id = b.id AND vi.common
      ORDER BY vi.pop DESC, vi.name ASC
      LIMIT 3
    ) x
  ), '[]'::jsonb)::jsonb AS common_tools,
  COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', y.id, 'name', y.name, 'logo_url', y.logo_url) ORDER BY y.pop DESC, y.name ASC)
    FROM (
      SELECT vi.id, vi.name, vi.logo_url, vi.pop FROM visible_items vi
      WHERE vi.profile_id = b.id
      ORDER BY vi.pop DESC, vi.name ASC
      LIMIT 3
    ) y
  ), '[]'::jsonb)::jsonb AS top_tools,
  COALESCE((
    SELECT jsonb_build_object('name', pu.name, 'slug', pu.slug)
    FROM published pu
    WHERE pu.author_id = b.id
    ORDER BY pu.published_at DESC
    LIMIT 1
  ), 'null'::jsonb)::jsonb AS latest_post,
  COUNT(*) OVER () AS total_count
FROM base b
ORDER BY b.common_count DESC, b.post_count DESC, b.similarity DESC, b.username ASC
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: GetCommunityToolPages :many
-- "Tool pages" on /community: company pages (profiles.is_company) with at
-- least one published playbook or one visible tool in their active stack.
-- Test accounts are left out. Most playbooks first.
WITH
  published AS (
    SELECT po.author_id, COUNT(*)::int AS post_count
    FROM posts po
    WHERE po.is_published
      AND NOT EXISTS (
        SELECT 1 FROM tool_tickets tt
        WHERE tt.post_id = po.id AND tt.status IN ('pending', 'rejected')
      )
    GROUP BY po.author_id
  ),
  stack_sizes AS (
    SELECT si.profile_id, COUNT(*)::int AS tool_count
    FROM stack_items si
    JOIN tools t ON t.id = si.tool_id AND t.hidden_at IS NULL
    GROUP BY si.profile_id
  )
SELECT
  p.id,
  p.username,
  p.display_name,
  p.avatar_url,
  COALESCE(pu.post_count, 0)::int AS post_count,
  EXISTS (
    SELECT 1 FROM user_follows uf
    WHERE uf.follower_id = sqlc.arg(viewer_id)::uuid AND uf.followee_id = p.id
  ) AS is_following
FROM profiles p
LEFT JOIN published pu ON pu.author_id = p.id
LEFT JOIN stack_sizes ss ON ss.profile_id = p.id
WHERE p.is_company
  AND p.id <> sqlc.arg(viewer_id)::uuid
  AND p.username <> ALL(sqlc.arg(excluded)::text[])
  AND (COALESCE(pu.post_count, 0) > 0 OR COALESCE(ss.tool_count, 0) > 0)
ORDER BY COALESCE(pu.post_count, 0) DESC, p.username ASC
LIMIT sqlc.arg(page_limit);

-- name: GetTopRecommendedTools :many
WITH user_embedding AS (
  SELECT embedding FROM profiles WHERE id = $1
)
SELECT
  twd.*,
  (1 - (user_embedding.embedding <=> t.embedding))::REAL AS cosine_similarity
FROM
  tools_with_details twd
  JOIN tools t ON twd.id = t.id,
  user_embedding
WHERE
  t.embedding IS NOT NULL
  AND t.hidden_at IS NULL
  AND user_embedding.embedding IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM stack_items si
    WHERE si.profile_id = $1 AND si.tool_id = t.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM watchlist_items wi
    WHERE wi.profile_id = $1 AND wi.tool_id = t.id
  )
ORDER BY
  cosine_similarity DESC
LIMIT $2;

-- name: GetTopRecommendedPosts :many
WITH user_embedding AS (
  SELECT embedding FROM profiles WHERE id = $1
)
SELECT
  pwt.*,
  (1 - (user_embedding.embedding <=> p.embedding))::REAL AS cosine_similarity,
  sqlc.arg(is_authenticated)::boolean AND EXISTS(SELECT 1 FROM post_stars ps WHERE ps.post_id = pwt.id AND ps.liker_id = $1) AS is_starred
FROM
  posts_with_tools_and_tickets pwt
  JOIN posts p ON pwt.id = p.id,
  user_embedding
WHERE
  p.embedding IS NOT NULL 
  AND user_embedding.embedding IS NOT NULL
  AND p.is_published = true
  AND p.author_id != $1
  AND NOT EXISTS (
    SELECT 1 FROM post_stars ps 
    WHERE ps.post_id = p.id AND ps.liker_id = $1
  )
ORDER BY
  cosine_similarity DESC
LIMIT $2;

-- name: FollowUser :execrows
-- Returns 0 when already following, so the caller only notifies on a new follow.
INSERT INTO user_follows (follower_id, followee_id)
VALUES ($1, $2)
ON CONFLICT (follower_id, followee_id) DO NOTHING;

-- name: UnfollowUser :exec
DELETE FROM user_follows
WHERE follower_id = $1 AND followee_id = $2;

-- name: IsFollowing :one
SELECT EXISTS(
  SELECT 1 FROM user_follows
  WHERE follower_id = $1 AND followee_id = $2
) AS is_following;

-- name: GetUserStats :one
SELECT
  (SELECT COUNT(*) FROM posts WHERE author_id = $1 AND is_published = true)::int AS post_count,
  (SELECT COUNT(*) FROM user_follows WHERE followee_id = $1)::int AS follower_count,
  (SELECT COUNT(*) FROM user_follows WHERE follower_id = $1)::int AS following_count,
  (SELECT COUNT(*) FROM tool_follows WHERE profile_id = $1)::int AS tools_followed_count;

-- name: ListFollowers :many
SELECT
  p.id,
  p.username,
  p.display_name,
  p.bio,
  p.avatar_url,
  (sqlc.arg(is_authenticated)::bool AND EXISTS(
    SELECT 1 FROM user_follows uf2
    WHERE uf2.follower_id = sqlc.arg(viewer_id) AND uf2.followee_id = p.id
  )) AS is_following,
  COUNT(*) OVER() AS total_count
FROM user_follows uf
JOIN profiles p ON p.id = uf.follower_id
WHERE uf.followee_id = sqlc.arg(target_id)
ORDER BY p.username
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: ListFollowing :many
SELECT
  p.id,
  p.username,
  p.display_name,
  p.bio,
  p.avatar_url,
  (sqlc.arg(is_authenticated)::bool AND EXISTS(
    SELECT 1 FROM user_follows uf2
    WHERE uf2.follower_id = sqlc.arg(viewer_id) AND uf2.followee_id = p.id
  )) AS is_following,
  COUNT(*) OVER() AS total_count
FROM user_follows uf
JOIN profiles p ON p.id = uf.followee_id
WHERE uf.follower_id = sqlc.arg(target_id)
ORDER BY p.username
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CreateNotification :execrows
-- At most one notification per (recipient, actor, type, entity) per hour; the
-- caller emails only when a row was inserted. entity_id is NULL for follows
-- and standalone tool suggestions, and `entity_id = $4` is never true for
-- NULL, so the dedup used to pass every time — one email per request.
INSERT INTO notifications (recipient_id, actor_id, type, entity_id, entity_type, title, message)
SELECT $1, $2, $3, $4, $5, $6, $7
WHERE NOT EXISTS (
  SELECT 1 FROM notifications
  WHERE recipient_id = $1
  AND actor_id IS NOT DISTINCT FROM $2
  AND type = $3
  AND entity_id IS NOT DISTINCT FROM $4
  AND created_at > NOW() - INTERVAL '1 hour'
);

-- name: GetEmailHashByUsername :one
-- Only for the server-side Gravatar proxy. The hash is an unsalted SHA-256 of
-- the email, so it must never be sent to a client.
SELECT email_hash FROM profiles WHERE username = $1;

-- name: GetUserEmail :one
SELECT email::text FROM auth.users WHERE id = $1;

-- name: GetUserNotifications :many
SELECT 
  n.id,
  n.recipient_id,
  n.actor_id,
  n.type,
  n.entity_id,
  n.entity_type,
  n.title,
  n.message,
  n.is_read,
  n.created_at,
  actor.username as actor_username,
  actor.display_name as actor_display_name
FROM notifications n
LEFT JOIN profiles actor ON n.actor_id = actor.id
WHERE n.recipient_id = $1
ORDER BY n.created_at DESC
LIMIT $2 OFFSET $3;

-- name: MarkNotificationRead :exec
UPDATE notifications 
SET is_read = true 
WHERE id = $1 AND recipient_id = $2;

-- name: MarkAllNotificationsRead :exec
UPDATE notifications 
SET is_read = true 
WHERE recipient_id = $1 AND is_read = false;

-- name: GetUnreadNotificationCount :one
SELECT COUNT(*)::INTEGER as count
FROM notifications 
WHERE recipient_id = $1 AND is_read = false;

-- name: DeleteNotification :exec
DELETE FROM notifications 
WHERE id = $1 AND recipient_id = $2;
-- name: GetUserFeed :many
-- Activity feed, ranked by how much each event has to do with the viewer:
--   tier 0  about you        — unread stars, comments, new followers, tool approvals
--   tier 1  people you follow  — they published a playbook or comparison
--   tier 2  tools in your stack — someone published about one
--   tier 3  other followed tools — watchlist, plus anything followed by hand
--   tier 4  discovery filler   — recent playbooks, and ONLY for a viewer who
--                                follows nobody and no tools, so an established
--                                account never sees strangers in its feed
--
-- Tiers 2 and 3 are how "a watchlist tool carries half the weight of a stack
-- tool" is expressed: both are followed, but a post about something you
-- actually run always outranks a post about something you are only watching.
-- Tools in the old stack are absent entirely — archiving unfollows them.
--
-- Recency outranks the tiers. Events from the last 3 days form a "fresh" band
-- that sorts above everything older, and the tiers order events *within* each
-- band. Tier alone used to decide absolutely, which let a three-week-old post
-- from someone you follow sit above a post from this morning about a tool you
-- run — the feed read as stale even when the site was busy.
--
-- The tiers still matter, which is the point of banding rather than sorting by
-- time alone: among today's events you still see people you follow before
-- watchlist chatter. Only once an event ages out of the band does recency stop
-- protecting it.
--
-- Within a band and tier the newest event wins. Every branch carries an event_key so a
-- post matching several reasons appears once, keeping its strongest reason —
-- which is also what makes a post about both a stack tool and a watchlist tool
-- rank as a stack post.
--
-- Deliberately absent: "someone you follow started following X". Adding a tool
-- to a stack auto-follows it, so those rows were the highest-volume and least
-- informative thing in the feed, and they named tools the viewer had no
-- relationship with.
WITH followed_users AS (
  SELECT followee_id FROM user_follows WHERE follower_id = sqlc.arg(viewer_id)
), followed_tools AS (
  SELECT tool_id FROM tool_follows WHERE profile_id = sqlc.arg(viewer_id)
), stack_tools AS (
  SELECT tool_id FROM stack_items WHERE profile_id = sqlc.arg(viewer_id)
), follows_anything AS (
  SELECT (EXISTS(SELECT 1 FROM followed_users)
       OR EXISTS(SELECT 1 FROM followed_tools)) AS yes
), events AS (
  -- Tier 0 — things that happened to you. Unread only: once you have seen a
  -- notification it stops pinning the top of the feed, and the notifications
  -- page still holds the full history.
  SELECT 'notification'::text AS kind, n.type AS reason, 0 AS tier,
         'notification:' || n.id::text AS event_key,
         n.created_at AS occurred_at, n.actor_id AS actor_id,
         CASE WHEN n.entity_type = 'post' THEN n.entity_id END AS post_id,
         NULL::uuid AS tool_id,
         n.message AS notification_message
  FROM notifications n
  WHERE n.recipient_id = sqlc.arg(viewer_id)
    AND NOT COALESCE(n.is_read, false)

  UNION ALL
  -- Tier 1 — a playbook published by someone the viewer follows.
  SELECT 'post', 'following_user', 1, 'post:' || p.id::text,
         p.last_publish, p.author_id, p.id, NULL::uuid, NULL::text
  FROM posts p
  WHERE p.is_published AND p.last_publish IS NOT NULL
    AND p.author_id IN (SELECT followee_id FROM followed_users)

  UNION ALL
  -- Tier 2 — a playbook about a tool in the viewer's ACTIVE STACK.
  SELECT 'post', 'stack_tool', 2, 'post:' || p.id::text,
         p.last_publish, p.author_id, p.id, pt.tool_id, NULL::text
  FROM posts p
  JOIN post_tools pt ON pt.post_id = p.id
  WHERE p.is_published AND p.last_publish IS NOT NULL
    AND pt.tool_id IN (SELECT tool_id FROM followed_tools)
    AND pt.tool_id IN (SELECT tool_id FROM stack_tools)

  UNION ALL
  -- Tier 3 — a playbook about a followed tool that is NOT in the stack: the
  -- watchlist, plus any tool followed by hand from its page. Half the weight of
  -- tier 2 in the sense that matters — it never outranks it.
  SELECT 'post', 'watchlist_tool', 3, 'post:' || p.id::text,
         p.last_publish, p.author_id, p.id, pt.tool_id, NULL::text
  FROM posts p
  JOIN post_tools pt ON pt.post_id = p.id
  WHERE p.is_published AND p.last_publish IS NOT NULL
    AND pt.tool_id IN (SELECT tool_id FROM followed_tools)
    AND pt.tool_id NOT IN (SELECT tool_id FROM stack_tools)

  UNION ALL
  -- Tier 4 — recent playbooks, so a brand-new account still sees something.
  -- Suppressed the moment the viewer follows anyone or any tool: this branch is
  -- what used to put strangers' posts in an established account's feed.
  SELECT 'post', 'latest', 4, 'post:' || p.id::text,
         p.last_publish, p.author_id, p.id, NULL::uuid, NULL::text
  FROM posts p
  WHERE p.is_published AND p.last_publish IS NOT NULL
    AND NOT (SELECT yes FROM follows_anything)
), ranked AS (
  SELECT e.*, ROW_NUMBER() OVER (
      PARTITION BY e.event_key ORDER BY e.tier
    ) AS rn
  FROM events e
)
SELECT
  r.kind, r.reason, r.tier, r.occurred_at,
  r.event_key::text AS event_key,
  r.actor_id, actor.username AS actor_username,
  -- sqlc infers a UNION column's type and nullability from the FIRST branch
  -- only. Read straight from `r`, post_id came out as interface{} (a UUID then
  -- serialises as a byte array) and notification_message as a non-null string
  -- (every post row is NULL there, so the scan fails and /feed 500s).
  --   post_id: taken from the LEFT JOIN, which sqlc knows is nullable. Same
  --     value, except a notification about a since-deleted post now gives
  --     NULL rather than a dangling id; the frontend only uses it in a key.
  --   notification_message: sqlc v1.21 cannot be talked out of `string` here
  --     (NULLIF comes out as bool, COALESCE as string). A CASE is typed
  --     interface{}, which pgx fills with a string or nil, so the JSON is
  --     still a string or null. Values unchanged: post rows were NULL already.
  p.id AS post_id,
  p.name AS post_name, p.slug AS post_slug, p.type AS post_type, p.description AS post_description,
  r.tool_id, t.name AS tool_name, t.logo_url AS tool_logo_url,
  CASE WHEN r.kind = 'notification' THEN r.notification_message END AS notification_message,
  COUNT(*) OVER() AS total_count
FROM ranked r
-- LEFT JOIN: a tool-approved notification has no actor (the resolver is not
-- named), so its actor_username is NULL and the client shows "StackHub".
LEFT JOIN profiles actor ON actor.id = r.actor_id
LEFT JOIN posts p ON p.id = r.post_id
LEFT JOIN tools t ON t.id = r.tool_id
WHERE r.rn = 1
  -- A feed is what other people did; your own activity is not news to you.
  -- Only a tool-approved or tool-rejected notification may have no actor: any
  -- other row without one (its actor deleted) is still left out, as it was
  -- before the LEFT JOIN. An explicit allowlist, never "any notification".
  AND (r.actor_id <> sqlc.arg(viewer_id)::uuid
       OR (r.actor_id IS NULL AND r.reason IN ('tool_approved', 'tool_rejected')))
-- 0 for the last 3 days, 1 for everything older: the outermost sort key, so a
-- fresh event of any tier outranks a stale one of every tier.
-- event_key breaks ties so LIMIT/OFFSET pages are stable; it is unique per row (deduped by rn = 1).
ORDER BY (r.occurred_at < now() - interval '3 days')::int, r.tier, r.occurred_at DESC, r.event_key
LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset);

-- name: SetProfileAvatar :exec
-- Pass NULL to clear the uploaded picture and fall back to Gravatar.
UPDATE profiles
SET avatar_url = sqlc.narg(avatar_url), updated_at = now()
WHERE id = $1;

-- name: SetProfileFocusAreas :exec
-- Stores the GTM focus areas picked during onboarding and marks the multi-step
-- flow as finished so it is not shown again.
UPDATE profiles
SET focus_areas = sqlc.arg(focus_areas)::text[],
    onboarding_completed_at = now(),
    updated_at = now()
WHERE id = sqlc.arg(profile_id);

-- name: GetToolsByNames :many
-- Resolves a fixed list of catalog names (the onboarding "popular tools" grid)
-- to real tools, so the tiles can show the stored logo.
SELECT id, name, logo_url
FROM tools
WHERE lower(name) = ANY(sqlc.arg(names)::text[])
  AND hidden_at IS NULL
ORDER BY name;

-- name: GetToolsByCategoryKeywords :many
-- Loose match of tools whose categories look like one of the chosen onboarding
-- focus areas. Requires a logo so every onboarding tile renders properly.
SELECT DISTINCT t.id, t.name, t.logo_url
FROM tools t
JOIN tool_categories tc ON tc.tool_id = t.id
JOIN categories c ON c.id = tc.category_id
WHERE c.name ILIKE ANY(sqlc.arg(patterns)::text[])
  AND t.hidden_at IS NULL
  AND t.logo_url IS NOT NULL
  AND t.logo_url <> ''
ORDER BY t.name
LIMIT sqlc.arg(lim);

-- name: IsToolOwner :one
-- Gate for every tool-page edit. Ownership is granted out of band (see
-- scripts/grant-tool-owner.mjs), never through the API.
SELECT EXISTS(
  SELECT 1 FROM tool_owners WHERE tool_id = $1 AND profile_id = $2
) AS is_owner;

-- name: IsAdmin :one
-- Gate for every /admin route (RequireAdmin) and the is_admin flag on GET /me.
-- Admins are granted out of band (scripts/grant-admin.mjs), never through the API.
SELECT EXISTS(SELECT 1 FROM admins WHERE profile_id = sqlc.arg(profile_id)) AS is_admin;

-- name: ListToolOwners :many
SELECT p.id, p.username, p.display_name, p.avatar_url, tow.granted_at
FROM tool_owners tow
JOIN profiles p ON p.id = tow.profile_id
WHERE tow.tool_id = $1
ORDER BY tow.granted_at;

-- name: ListOwnedTools :many
SELECT t.id, t.name, t.logo_url
FROM tool_owners tow
JOIN tools t ON t.id = tow.tool_id
WHERE tow.profile_id = $1
ORDER BY t.name;

-- name: UpdateToolPageContent :exec
-- Partial update: a NULL argument leaves the stored value alone, so each of the
-- page's edit icons can save just its own field.
UPDATE tools
SET description      = COALESCE($2, description),
    description_rich = COALESCE($3, description_rich),
    logo_url         = COALESCE($4, logo_url),
    updated_at       = now()
WHERE id = $1;

-- name: GetToolVendorID :one
SELECT vendor_id FROM tools WHERE id = $1;

-- name: CountToolsUsingVendor :one
-- A vendors row can be shared between tools. A page owner may only edit a row
-- no other tool uses; otherwise they would rewrite another tool's vendor card.
SELECT COUNT(*) FROM tools WHERE vendor_id = $1;

-- name: CreateVendorForTool :one
-- Tools imported without vendor details have no vendors row at all; the owner
-- filling in the vendor card is what creates one.
INSERT INTO vendors (name)
SELECT t.name FROM tools t WHERE t.id = $1
RETURNING vendors.id;

-- name: SetToolVendor :exec
UPDATE tools SET vendor_id = $2, updated_at = now() WHERE id = $1;

-- name: UpdateVendorDetails :exec
-- The vendor card is edited as one form, so blanks are written through —
-- clearing a field the owner emptied is the point.
UPDATE vendors
SET website            = $2,
    x_profile          = $3,
    linkedin_profile   = $4,
    head_office        = $5,
    year_of_foundation = $6
WHERE id = $1;

-- name: DeleteToolCategories :exec
DELETE FROM tool_categories WHERE tool_id = $1;

-- name: AddToolCategories :exec
-- Keeps the order given: the first id is the tool's main category. A retired
-- category becomes its replacement, or is dropped when it has none.
INSERT INTO tool_categories (tool_id, category_id, position)
SELECT
  sqlc.arg(tool_id)::uuid,
  COALESCE(c.replaced_by, u.id),
  array_position(sqlc.arg(category_ids)::int[], u.id) - 1
FROM (SELECT unnest(sqlc.arg(category_ids)::int[]) AS id) u
LEFT JOIN categories c ON c.id = u.id
WHERE c.retired_at IS NULL OR c.replaced_by IS NOT NULL
ORDER BY 3
ON CONFLICT DO NOTHING;

-- name: GetTrendingPlaybooksForUser :many
-- Personalised "Trending playbooks" for the dashboard, ranked by how close a
-- playbook's tools sit to the viewer's own tool graph:
--
--   tier 1  a tool in the viewer's active stack
--   tier 2  a tool the viewer follows (watchlist plus manual follows)
--   tier 3  a tool appearing in a playbook the viewer starred
--   tier 4  a tool used by someone the viewer follows, in one of their playbooks
--
-- A playbook matching several tiers keeps its STRONGEST (lowest) one, via
-- MIN(tier) — so a post about a stack tool never sinks to tier 4 merely because
-- someone the viewer follows also uses that tool. Within a tier the most
-- recently published wins.
--
-- Posts the viewer already starred are excluded: this section exists to surface
-- things they have not seen, and a starred post is already saved. is_starred is
-- therefore always false, and is kept only so the JSON shape matches the other
-- post listings the frontend consumes.
--
-- This replaces an embedding cosine-similarity ranking that returned NOTHING at
-- all when a viewer's profile embedding was still null — a silently empty
-- section for every new account.
WITH
  stack_tools AS (
    SELECT tool_id FROM stack_items WHERE profile_id = sqlc.arg(viewer_id)
  ),
  followed_tools AS (
    SELECT tool_id FROM tool_follows WHERE profile_id = sqlc.arg(viewer_id)
  ),
  starred_tools AS (
    SELECT DISTINCT pt.tool_id
    FROM post_stars ps
    JOIN post_tools pt ON pt.post_id = ps.post_id
    WHERE ps.liker_id = sqlc.arg(viewer_id)
  ),
  followed_people_tools AS (
    SELECT DISTINCT pt.tool_id
    FROM user_follows uf
    JOIN posts fp ON fp.author_id = uf.followee_id AND fp.is_published
    JOIN post_tools pt ON pt.post_id = fp.id
    WHERE uf.follower_id = sqlc.arg(viewer_id)
  ),
  candidates AS (
    SELECT pt.post_id, 1 AS tier FROM post_tools pt
      WHERE pt.tool_id IN (SELECT tool_id FROM stack_tools)
    UNION ALL
    SELECT pt.post_id, 2 FROM post_tools pt
      WHERE pt.tool_id IN (SELECT tool_id FROM followed_tools)
    UNION ALL
    SELECT pt.post_id, 3 FROM post_tools pt
      WHERE pt.tool_id IN (SELECT tool_id FROM starred_tools)
    UNION ALL
    SELECT pt.post_id, 4 FROM post_tools pt
      WHERE pt.tool_id IN (SELECT tool_id FROM followed_people_tools)
  ),
  ranked AS (
    SELECT post_id, MIN(tier) AS tier FROM candidates GROUP BY post_id
  )
SELECT
  pwt.id, pwt.type, pwt.name, pwt.slug, pwt.description,
  pwt.updated_at, pwt.created_at, pwt.last_draft_update, pwt.last_publish,
  pwt.author_id, pwt.is_published, pwt.author_username, pwt.tools,
  r.tier::int AS tier,
  false AS is_starred
FROM ranked r
JOIN posts_with_tools_and_tickets pwt ON pwt.id = r.post_id
JOIN posts p ON p.id = r.post_id
WHERE p.is_published
  AND p.last_publish IS NOT NULL
  AND p.author_id <> sqlc.arg(viewer_id)
  AND NOT EXISTS (
    SELECT 1 FROM post_stars ps
    WHERE ps.post_id = p.id AND ps.liker_id = sqlc.arg(viewer_id)
  )
ORDER BY r.tier, p.last_publish DESC
LIMIT sqlc.arg(page_limit);

-- name: GetPopularTools :many
-- Tools "rising this week", for the dashboard shelf.
--
-- The weekly signal is how many playbooks published in the last 7 days mention
-- the tool — people writing about it right now. Stack membership CANNOT provide
-- this: stack_items is (profile_id, tool_id) with no timestamp, so there is no
-- way to know when a tool was added to anyone's stack. Publishing activity is
-- the only "this week" the schema can actually answer.
--
-- All-time stack count breaks ties, so a quiet week falls back to the tools
-- most people run rather than emptying the shelf. Name breaks the remaining
-- ties, keeping the order stable between loads instead of shuffling.
SELECT
  twd.id, twd.name, twd.description, twd.logo_url,
  twd.created_at, twd.updated_at, twd.categories, twd.vendor,
  COUNT(DISTINCT si.profile_id) AS stack_count,
  COUNT(DISTINCT recent.post_id) AS recent_mentions
FROM tools_with_details twd
LEFT JOIN stack_items si ON si.tool_id = twd.id
LEFT JOIN (
  SELECT pt.tool_id, pt.post_id
  FROM post_tools pt
  JOIN posts p ON p.id = pt.post_id
  WHERE p.is_published
    AND p.last_publish IS NOT NULL
    AND p.last_publish >= now() - interval '7 days'
) recent ON recent.tool_id = twd.id
WHERE NOT EXISTS (SELECT 1 FROM tools th WHERE th.id = twd.id AND th.hidden_at IS NOT NULL)
GROUP BY twd.id, twd.name, twd.description, twd.logo_url,
         twd.created_at, twd.updated_at, twd.categories, twd.vendor
ORDER BY recent_mentions DESC, stack_count DESC, twd.name ASC
LIMIT sqlc.arg(page_limit);

-- Rankings and the logged-out homepage.
--
-- Every query below takes `excluded`: the usernames of test accounts
-- (curation.ExcludedUsernames). They are left out of every count and list, as
-- author, stack owner, saver and starrer. It must never be NULL: x <> ALL(NULL)
-- is NULL, which would filter every row out.
--
-- "Published" means p.is_published and no tool ticket still pending or rejected,
-- as in ListPublishedPosts. Only visible tools (hidden_at IS NULL) are ranked.

-- name: GetRankingTools :many
-- Visible tools with at least one active stack, with the counts the rankings
-- table shows. Each count has its own CTE so the joins cannot multiply rows.
-- categories lists the tool's current subcategories, main one first.
WITH
  stack_counts AS (
    SELECT si.tool_id, COUNT(DISTINCT si.profile_id)::int AS stacks
    FROM stack_items si
    JOIN profiles p ON p.id = si.profile_id
    WHERE p.username <> ALL(sqlc.arg(excluded)::text[])
    GROUP BY si.tool_id
  ),
  playbook_counts AS (
    SELECT pt.tool_id, COUNT(DISTINCT po.id)::int AS playbooks
    FROM post_tools pt
    JOIN posts po ON po.id = pt.post_id
    JOIN profiles p ON p.id = po.author_id
    WHERE po.is_published
      AND p.username <> ALL(sqlc.arg(excluded)::text[])
      AND NOT EXISTS (
        SELECT 1 FROM tool_tickets tt
        WHERE tt.post_id = po.id AND tt.status IN ('pending', 'rejected')
      )
    GROUP BY pt.tool_id
  ),
  saved_counts AS (
    SELECT wi.tool_id, COUNT(DISTINCT wi.profile_id)::int AS saved
    FROM watchlist_items wi
    JOIN profiles p ON p.id = wi.profile_id
    WHERE p.username <> ALL(sqlc.arg(excluded)::text[])
    GROUP BY wi.tool_id
  )
SELECT
  t.id,
  t.name,
  COALESCE(t.logo_url, '') AS logo_url,
  sc.stacks,
  COALESCE(pc.playbooks, 0)::int AS playbooks,
  COALESCE(wc.saved, 0)::int AS saved,
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object('name', c.name, 'slug', c.slug, 'parent_name', par.name, 'parent_slug', par.slug)
      ORDER BY tc.position, c.id)
    FROM tool_categories tc
    JOIN categories c ON c.id = tc.category_id AND c.retired_at IS NULL
    JOIN categories par ON par.id = c.parent_id
    WHERE tc.tool_id = t.id
  ), '[]'::jsonb)::jsonb AS categories
FROM tools t
JOIN stack_counts sc ON sc.tool_id = t.id
LEFT JOIN playbook_counts pc ON pc.tool_id = t.id
LEFT JOIN saved_counts wc ON wc.tool_id = t.id
WHERE t.hidden_at IS NULL
ORDER BY sc.stacks DESC, t.name ASC;

-- name: GetRankingStackCounts :many
-- How many different people (not excluded) have at least one visible tool of a
-- scope in their active stack. scope_slug '' is everything; otherwise a parent
-- category's slug (its subcategories' tools included) or a subcategory's slug.
-- A UNION takes its column types from the first branch, hence the cast.
WITH scope_tools AS (
  SELECT ''::text AS scope_slug, t.id AS tool_id
  FROM tools t
  WHERE t.hidden_at IS NULL
  UNION ALL
  SELECT c.slug, tc.tool_id
  FROM tool_categories tc
  JOIN categories c ON c.id = tc.category_id AND c.retired_at IS NULL AND c.parent_id IS NOT NULL
  JOIN tools t ON t.id = tc.tool_id AND t.hidden_at IS NULL
  UNION ALL
  SELECT par.slug, tc.tool_id
  FROM tool_categories tc
  JOIN categories c ON c.id = tc.category_id AND c.retired_at IS NULL
  JOIN categories par ON par.id = c.parent_id AND par.retired_at IS NULL
  JOIN tools t ON t.id = tc.tool_id AND t.hidden_at IS NULL
)
SELECT
  st.scope_slug,
  COUNT(DISTINCT si.profile_id)::int AS stacks
FROM scope_tools st
JOIN stack_items si ON si.tool_id = st.tool_id
JOIN profiles p ON p.id = si.profile_id
WHERE p.username <> ALL(sqlc.arg(excluded)::text[])
GROUP BY st.scope_slug;

-- name: GetRankingUsedBy :many
-- Up to 3 people per tool who have it in their active stack, for the "Used by"
-- avatars. Order: people the viewer follows, people with a published post using
-- the tool, claimed accounts, most followers, then username. Only whether an
-- account was claimed is read from account_claims: its tokens are credentials.
-- Followers are counted once per person, not once per tool and person.
WITH follower_counts AS (
  SELECT f.followee_id, COUNT(*) AS followers
  FROM user_follows f
  GROUP BY f.followee_id
),
candidates AS (
  SELECT
    si.tool_id,
    p.id AS profile_id,
    p.username,
    p.display_name,
    p.avatar_url,
    (
      sqlc.arg(is_authenticated)::boolean
      AND EXISTS (
        SELECT 1 FROM user_follows uf
        WHERE uf.follower_id = sqlc.arg(viewer_id)::uuid AND uf.followee_id = p.id
      )
    ) AS followed_by_viewer,
    EXISTS (
      SELECT 1
      FROM post_tools pt
      JOIN posts po ON po.id = pt.post_id
      WHERE pt.tool_id = si.tool_id
        AND po.author_id = p.id
        AND po.is_published
        AND NOT EXISTS (
          SELECT 1 FROM tool_tickets tt
          WHERE tt.post_id = po.id AND tt.status IN ('pending', 'rejected')
        )
    ) AS has_post,
    EXISTS (
      SELECT 1 FROM account_claims ac
      WHERE ac.user_id = p.id AND ac.claimed_at IS NOT NULL
    ) AS is_claimed,
    COALESCE(fc.followers, 0) AS follower_count
  FROM stack_items si
  JOIN profiles p ON p.id = si.profile_id
  JOIN tools t ON t.id = si.tool_id AND t.hidden_at IS NULL
  LEFT JOIN follower_counts fc ON fc.followee_id = p.id
  WHERE si.tool_id = ANY(sqlc.arg(tool_ids)::uuid[])
    AND p.username <> ALL(sqlc.arg(excluded)::text[])
),
ranked AS (
  SELECT
    c.*,
    row_number() OVER (
      PARTITION BY c.tool_id
      ORDER BY c.followed_by_viewer DESC, c.has_post DESC, c.is_claimed DESC, c.follower_count DESC, c.username ASC
    ) AS rn
  FROM candidates c
)
SELECT r.tool_id, r.username, r.display_name, r.avatar_url
FROM ranked r
WHERE r.rn <= 3
ORDER BY r.tool_id, r.rn;

-- name: GetFeaturedStacks :many
-- People and company pages with at least min_tools visible tools in their active
-- stack, for the homepage. Ordered: with a published post first, claimed
-- accounts, most followers, biggest stack, username. tools is the 6 tools most
-- other (non-excluded) stacks hold.
WITH
  follower_counts AS (
    SELECT f.followee_id, COUNT(*) AS followers
    FROM user_follows f
    GROUP BY f.followee_id
  ),
  stack_sizes AS (
    SELECT si.profile_id, COUNT(*)::int AS tool_count
    FROM stack_items si
    JOIN tools t ON t.id = si.tool_id AND t.hidden_at IS NULL
    GROUP BY si.profile_id
  ),
  tool_holders AS (
    SELECT si.tool_id, COUNT(DISTINCT si.profile_id) AS holders
    FROM stack_items si
    JOIN profiles hp ON hp.id = si.profile_id
    WHERE hp.username <> ALL(sqlc.arg(excluded)::text[])
    GROUP BY si.tool_id
  ),
  base AS (
    SELECT
      p.id,
      p.username,
      p.display_name,
      p.bio,
      p.avatar_url,
      ss.tool_count,
      (
        SELECT COUNT(*)::int FROM posts po
        WHERE po.author_id = p.id
          AND po.is_published
          AND NOT EXISTS (
            SELECT 1 FROM tool_tickets tt
            WHERE tt.post_id = po.id AND tt.status IN ('pending', 'rejected')
          )
      ) AS post_count,
      EXISTS (
        SELECT 1 FROM account_claims ac
        WHERE ac.user_id = p.id AND ac.claimed_at IS NOT NULL
      ) AS is_claimed,
      COALESCE(fc.followers, 0) AS follower_count
    FROM profiles p
    JOIN stack_sizes ss ON ss.profile_id = p.id
    LEFT JOIN follower_counts fc ON fc.followee_id = p.id
    WHERE p.username <> ALL(sqlc.arg(excluded)::text[])
      AND ss.tool_count >= sqlc.arg(min_tools)::int
  )
SELECT
  b.id,
  b.username,
  b.display_name,
  b.bio,
  b.avatar_url,
  b.tool_count,
  b.post_count,
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object('id', x.id, 'name', x.name, 'logo_url', x.logo_url)
      ORDER BY x.holders DESC, x.name ASC)
    FROM (
      SELECT t.id, t.name, COALESCE(t.logo_url, '') AS logo_url, COALESCE(th.holders, 0) AS holders
      FROM stack_items si2
      JOIN tools t ON t.id = si2.tool_id AND t.hidden_at IS NULL
      LEFT JOIN tool_holders th ON th.tool_id = t.id
      WHERE si2.profile_id = b.id
      ORDER BY COALESCE(th.holders, 0) DESC, t.name ASC
      LIMIT 6
    ) x
  ), '[]'::jsonb)::jsonb AS tools
FROM base b
ORDER BY (b.post_count > 0) DESC, b.is_claimed DESC, b.follower_count DESC, b.tool_count DESC, b.username ASC
LIMIT sqlc.arg(page_limit);

-- name: ExploreStacks :many
-- Explore stacks (/stacks). One row per person or company page, with the total
-- for pagination. A "condition" is a tool (tool_ids) or any visible tool in a
-- subcategory (category_ids). With conditions, a profile matches when ONE of
-- the searched lists (lists: active, saved = watchlist, old) meets them: all of
-- them (match_all) or at least one. matched_lists names those lists, in the
-- order active, saved, old. Without conditions, everyone with a visible tool in
-- their active stack matches. tool_count is the active stack (visible tools);
-- tools is the first matched list (or the active stack): matching tools first
-- (hit = true), visible tools only plus hidden ones that match, at most 6;
-- shown_count counts that list the same way.
-- updated_at is the last tool added to the active stack (removals do not count).
-- sort: match (default), playbooks, updated, size.
-- The page is cut in `paged` first, so shown_count and tools are computed only
-- for the rows returned.
WITH
  items AS (
    SELECT si.profile_id, 'active'::text AS list, si.tool_id FROM stack_items si
    UNION ALL
    SELECT wi.profile_id, 'saved'::text AS list, wi.tool_id FROM watchlist_items wi
    UNION ALL
    SELECT oi.profile_id, 'old'::text AS list, oi.tool_id FROM old_stack_items oi
  ),
  hits AS (
    SELECT
      i.profile_id,
      i.list,
      i.tool_id,
      (i.tool_id = ANY(sqlc.arg(tool_ids)::uuid[])) AS tool_hit,
      t.hidden_at IS NULL AS visible
    FROM items i
    JOIN tools t ON t.id = i.tool_id
  ),
  list_scores AS (
    SELECT c.profile_id, c.list, COUNT(DISTINCT c.cond)::int AS met
    FROM (
      SELECT h.profile_id, h.list, h.tool_id::text AS cond
      FROM hits h
      WHERE h.tool_hit
      UNION ALL
      SELECT h.profile_id, h.list, 'category:' || tc.category_id::text AS cond
      FROM hits h
      JOIN tool_categories tc ON tc.tool_id = h.tool_id
      WHERE h.visible AND tc.category_id = ANY(sqlc.arg(category_ids)::int[])
    ) c
    WHERE c.list = ANY(sqlc.arg(lists)::text[])
    GROUP BY c.profile_id, c.list
  ),
  matched AS (
    SELECT
      ls.profile_id,
      MAX(ls.met)::int AS best_met,
      array_agg(ls.list ORDER BY CASE ls.list WHEN 'active' THEN 0 WHEN 'saved' THEN 1 ELSE 2 END)::text[] AS lists
    FROM list_scores ls
    WHERE cardinality(sqlc.arg(tool_ids)::uuid[]) + cardinality(sqlc.arg(category_ids)::int[]) > 0
      AND CASE WHEN sqlc.arg(match_all)::boolean
            THEN ls.met = cardinality(sqlc.arg(tool_ids)::uuid[]) + cardinality(sqlc.arg(category_ids)::int[])
            ELSE ls.met >= 1
          END
    GROUP BY ls.profile_id
  ),
  stack_sizes AS (
    SELECT si.profile_id, COUNT(*)::int AS tool_count, MAX(si.added_at)::timestamptz AS updated_at
    FROM stack_items si
    JOIN tools t ON t.id = si.tool_id AND t.hidden_at IS NULL
    GROUP BY si.profile_id
  ),
  base AS (
    SELECT
      p.id,
      p.username,
      p.display_name,
      p.bio,
      p.avatar_url,
      p.is_company,
      COALESCE(ss.tool_count, 0)::int AS tool_count,
      ss.updated_at,
      (
        SELECT COUNT(*)::int FROM posts po
        WHERE po.author_id = p.id
          AND po.is_published
          AND NOT EXISTS (
            SELECT 1 FROM tool_tickets tt
            WHERE tt.post_id = po.id AND tt.status IN ('pending', 'rejected')
          )
      ) AS post_count,
      COALESCE(m.lists, '{}'::text[])::text[] AS matched_lists,
      COALESCE(m.best_met, 0)::int AS best_met
    FROM profiles p
    LEFT JOIN stack_sizes ss ON ss.profile_id = p.id
    LEFT JOIN matched m ON m.profile_id = p.id
    WHERE p.username <> ALL(sqlc.arg(excluded)::text[])
      AND CASE WHEN cardinality(sqlc.arg(tool_ids)::uuid[]) + cardinality(sqlc.arg(category_ids)::int[]) = 0
            THEN COALESCE(ss.tool_count, 0) >= 1
            ELSE m.profile_id IS NOT NULL
          END
      AND (sqlc.arg(profile_type)::text = ''
           OR (sqlc.arg(profile_type)::text = 'company' AND p.is_company)
           OR (sqlc.arg(profile_type)::text = 'person' AND NOT p.is_company))
      AND COALESCE(ss.tool_count, 0) BETWEEN sqlc.arg(min_tools)::int AND sqlc.arg(max_tools)::int
      AND (sqlc.arg(search)::text = ''
           OR p.username ILIKE '%' || sqlc.arg(search)::text || '%'
           OR p.display_name ILIKE '%' || sqlc.arg(search)::text || '%'
           OR EXISTS (
             SELECT 1 FROM stack_items s4
             JOIN tools t4 ON t4.id = s4.tool_id AND t4.hidden_at IS NULL
             WHERE s4.profile_id = p.id AND t4.name ILIKE '%' || sqlc.arg(search)::text || '%'
           ))
  ),
  paged AS (
    SELECT
      b.*,
      COALESCE(b.matched_lists[1], 'active')::text AS shown_list,
      COUNT(*) OVER () AS total_count
    FROM base b
    ORDER BY
      CASE WHEN sqlc.arg(sort)::text = 'playbooks' THEN b.post_count END DESC NULLS LAST,
      CASE WHEN sqlc.arg(sort)::text = 'updated' THEN b.updated_at END DESC NULLS LAST,
      CASE WHEN sqlc.arg(sort)::text = 'size' THEN b.tool_count END DESC NULLS LAST,
      b.best_met DESC,
      cardinality(b.matched_lists) DESC,
      b.post_count DESC,
      b.tool_count DESC,
      b.username ASC
    LIMIT sqlc.arg(page_limit) OFFSET sqlc.arg(page_offset)
  ),
  -- The shown list of each returned row, read in one pass. The card columns
  -- below scan only this: scanning all of `hits` once per card made a request
  -- cost rows x all list items.
  shown AS (
    SELECT h.profile_id, h.tool_id, h.tool_hit, h.visible
    FROM paged pg
    JOIN hits h ON h.profile_id = pg.id AND h.list = pg.shown_list
  )
SELECT
  s.id,
  s.username,
  s.display_name,
  s.bio,
  s.avatar_url,
  s.is_company,
  s.tool_count,
  s.updated_at,
  s.post_count,
  s.matched_lists,
  s.shown_list,
  (
    SELECT COUNT(*)::int FROM shown h2
    WHERE h2.profile_id = s.id AND (h2.visible OR h2.tool_hit)
  ) AS shown_count,
  COALESCE((
    SELECT jsonb_agg(
      jsonb_build_object('id', x.id, 'name', x.name, 'logo_url', x.logo_url, 'hit', x.hit)
      ORDER BY x.hit DESC, x.name ASC)
    FROM (
      SELECT t5.id, t5.name, COALESCE(t5.logo_url, '') AS logo_url, hx.hit
      FROM shown h5
      JOIN tools t5 ON t5.id = h5.tool_id
      CROSS JOIN LATERAL (
        SELECT (h5.tool_hit OR (h5.visible AND EXISTS (
          SELECT 1 FROM tool_categories tc5
          WHERE tc5.tool_id = h5.tool_id AND tc5.category_id = ANY(sqlc.arg(category_ids)::int[])
        ))) AS hit
      ) hx
      WHERE h5.profile_id = s.id AND (h5.visible OR hx.hit)
      ORDER BY hx.hit DESC, t5.name ASC
      LIMIT 6
    ) x
  ), '[]'::jsonb)::jsonb AS tools,
  s.total_count
FROM paged s
ORDER BY
  CASE WHEN sqlc.arg(sort)::text = 'playbooks' THEN s.post_count END DESC NULLS LAST,
  CASE WHEN sqlc.arg(sort)::text = 'updated' THEN s.updated_at END DESC NULLS LAST,
  CASE WHEN sqlc.arg(sort)::text = 'size' THEN s.tool_count END DESC NULLS LAST,
  s.best_met DESC,
  cardinality(s.matched_lists) DESC,
  s.post_count DESC,
  s.tool_count DESC,
  s.username ASC;

-- name: GetTrendingPosts :many
-- Published playbooks and comparisons with the most stars in the last `days`
-- days, then the most recently published. Stars from before post_stars.created_at
-- existed are undated (NULL) and never count. An author's star on their own post
-- does not count either, or anyone could star themselves onto the homepage.
-- Excluded authors and excluded starrers are ignored.
SELECT pwt.*
FROM posts_with_tools pwt
JOIN profiles au ON au.id = pwt.author_id
WHERE pwt.is_published
  AND au.username <> ALL(sqlc.arg(excluded)::text[])
  AND NOT EXISTS (
    SELECT 1 FROM tool_tickets tt
    WHERE tt.post_id = pwt.id AND tt.status IN ('pending', 'rejected')
  )
ORDER BY
  (
    SELECT COUNT(*)
    FROM post_stars ps
    JOIN profiles lk ON lk.id = ps.liker_id
    WHERE ps.post_id = pwt.id
      AND ps.created_at >= now() - make_interval(days => sqlc.arg(days)::int)
      AND ps.liker_id <> pwt.author_id
      AND lk.username <> ALL(sqlc.arg(excluded)::text[])
  ) DESC,
  pwt.last_publish DESC NULLS LAST,
  pwt.id ASC
LIMIT sqlc.arg(page_limit);
