# Playbook categories (automatic first, author edit later)

Goal: categorise posts with the same categories as tools (Outbound, CRM, ...),
browse and filter `/playbooks` by them. No new field when creating a playbook.

## Decisions (agreed)

- A post's categories are **derived from its tools** by default. Nothing is stored.
- Tools change on an automatic post -> categories follow, for free (read-time derivation).
- An author may set categories later. Once set they are **kept**, even if the
  tools change. "Reset to automatic" deletes the override.
- Applies to all post types (playbook, comparison, alternatives).

## Core idea: one read path

Every listing, filter, facet and chip reads categories through a single SQL view,
`post_effective_categories (post_id, category_id, position, is_explicit)`:

1. If the post has at least one valid row in `post_categories` -> those rows
   (stage 2; in stage 1 the table does not exist and the view has only branch 2).
2. Else derived: for each tool in `post_tools` (tool `hidden_at IS NULL`), its
   main category (`tool_categories.position = 0`, category `retired_at IS NULL`),
   counted per category, top 3 by tool count then name, position = rank.

"Valid" = category not retired. If every explicit row is retired, fall back to derived.
Stage 2 only changes this view; the endpoints, UI and queries that read it do not change.

## Stage 1 - derived categories (no migration of data, no author UI)

**Migration** (`backend/db/migrations/<ts>_post_effective_categories.sql`): create
the view only (no table). Paste only the Up section into the Supabase SQL editor.

**Queries** (`backend/db/query.sql`, then regenerate sqlc via WSL, check `pkg/db` changed):
- `ListPublishedPosts`: add `use_category_filter` / `category_filter` (slug)
  with the same match rule as `GetToolsByCategory` (category slug OR parent slug).
  Use `sqlc.arg()` names, do not mix with `$n`.
- `GetPublishedPostTypeCounts`: add the same category filter so chip counts match the list.
- New `ListPostCategories(post_ids uuid[])`: id, name, slug, parent name/slug,
  position, post_id. Handler merges it into the list response (avoids json_agg
  typing as `interface{}`, see sqlc gotchas).
- New `GetPublishedPostCategoryFacets(excluded)`: categories with count of
  published, visible posts (same visibility rules as `GetPublishedPostToolFacets`,
  excluding `curation.ExcludedUsernames()` authors). Parents roll up their subcategories.
- Also return categories on the single-post response (`GetPost` / `GetUserPost`) for the chips.

**Backend**:
- `post/handler.go ListPublishedPosts`: read `category` query param, pass `excluded`
  as usual (never NULL), attach categories per post.
- New public route `GET /posts/category-facets` in the public group of `cmd/server/routes.go`
  (with `httpx.CachePublic`, like the tool facets), then
  `go test ./cmd/server -run TestRouteTable -update-routes`.
- Hidden tools stay hidden: derived branch filters `hidden_at IS NULL`.

**Frontend**:
- `lib/post.ts`: `category` param on `listPublishedPosts`, `getPostCategoryFacets`,
  `categories` on the post type.
- `lib/queries/use-browse-posts.ts`: add `category` to the query key and params;
  new `usePostCategoryFacets`.
- `app/playbooks/page.tsx` sidebar, order: Filter by (type), **Category**, Tools.
  - New Category block, `category` URL param, active-category chip next to the
    tool chip, page reset on change.
  - **Both Category and Tools show 4 rows by default** (today the Tools box
    shows about 8 in a 320px scroll area), sorted by post count, with a
    "Show more" / "Show less" toggle. Expanded, it shows the full list
    (scrollable, as now) and the "Filter..." search input; the input is hidden while
    collapsed, which saves more space.
  - The selected tool or category is always shown, even when it is not in the
    top 4 (pinned first), so an active filter never disappears.
  - Extract one `FacetList` component (rows, count badge, toggle, optional logo)
    and use it for both blocks, instead of copying the Tools markup.
  - On mobile the sidebar stacks above the results, so the shorter default
    matters most there.
  - Category facet fetch limit: 30, same as tools.
- `components/post-card.tsx` and the post page header: category chips (max 3).
- Optional follow-up: `/category/<slug>` pages list playbooks next to tools.

**Tests**:
- Go integration (local DB): derived picks main category, cap of 3, tie-break,
  hidden tool ignored, retired category ignored, post with no tools -> none, a
  tools change is reflected, filter by parent slug includes subcategories,
  excluded accounts left out of facets.
- Frontend tests for the URL param and `FacetList` (4 shown by default, toggle,
  selected item pinned when outside the top 4).
- Run `cmd/server/characterisation_integration_test.go` before and after (touches
  nothing it pins, but the list query changes).

## Stage 2 - author override

**Migration**: `post_categories (post_id uuid FK posts ON DELETE CASCADE,
category_id int FK categories, position smallint, PRIMARY KEY (post_id, category_id))`,
RLS on with no policies and no anon/authenticated grants (same hardening as the
newer tables), then replace the view with the explicit-first version.

**Backend**:
- `PUT /post/{id}/categories` body `{category_ids: [...]}` and
  `DELETE /post/{id}/categories` (reset), both in the required-auth group of `routes.go`
  (update golden). Author-only, same ownership check as `UpdatePostTools`.
- `postService.setCategories` in `service.go` (no `net/http`): pure validation first
  (1 to 3 ids, no duplicates, each exists, not retired, subcategory not parent;
  reuse the tool-category rules, see `maxToolCategories`), then a tx with
  `defer tx.Rollback`, delete + insert with position = array order. Returns the
  effective categories. Reset is a delete.
- Do NOT touch `create` or `setTools`: derived categories need no recompute.

**Frontend**:
- Categories control on the post edit screen (the one that calls `PUT /post/{id}/tools`):
  shows current categories with an "Automatic" label or an "Edited" label,
  picker reusing `AutocompleteCategory` and the tool form's category picker,
  "Reset to automatic" button. Mutation copies `useCreatePost` and invalidates
  `["browse-posts"]`, `["post-category-facets"]` and the post's own key.
- Optional: an "edit categories" shortcut on the published page for the author.

**Tests**: service validation (pure), integration for explicit-wins, tools change
keeps explicit, reset returns to derived, retired explicit falls back, non-author refused.

## Deploy

Stage 1: migration -> backend -> frontend. Stage 2: migration -> backend -> frontend again.
The backend before its migration 404s the listing (the view is missing), so keep the order.
Public responses are cached ~5 min, so changes take a few minutes to show.

## Open questions

1. Derived rule: main category of each tool only (planned, keeps tags tight) or all
   of each tool's categories (more tags, more noise)?
2. Level shown to readers: subcategory chips (e.g. "Cold email") with parent
   roll-up in the filter (planned), or parents only?
3. Should `SearchPost` (the main search) also accept a category filter? Left out of this plan.
