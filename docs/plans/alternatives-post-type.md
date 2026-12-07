# Plan: "Alternatives" post type + per-tool alternatives page

Status: draft, not started. Date: 2026-12-02.

## Goal

- Users can write a third post type, **Alternatives** ("Alternatives to X"),
  next to Playbooks and Comparisons.
- Every visible tool gets a page `/tool/{slug}/alternatives` that targets the
  search "alternatives to {tool}": a generated list of similar tools, plus the
  user-written alternatives posts and the playbooks for those tools (the part
  G2/Capterra cannot copy).

## Decisions

| Question | Decision | Why |
|---|---|---|
| Reuse `combo`? | No. New value `'alternatives'` in `posts.type`. | `combo` was folded into playbook in `20261005120000`; reviving the word revives the confusion. |
| New table? | No. One new column `posts.subject_tool_id`. | Drafts, publish, stars, search, IndexNow, listings all come for free from `posts`. |
| Is the subject also in `post_tools`? | **Yes.** | Existing listings by tool (tool page, search, `/posts?tool=`) then find the post with no query changes. |
| Can the subject be a tool suggestion (ticket)? | **No**, it must be a catalog tool. | The post feeds `/tool/{slug}/alternatives`; a suggestion has no page. The *alternatives* may be suggestions, as today. |
| Tool count | subject + at least 2 alternatives, so total ≥ 3, max 10 (`maxPostTools`). | One alternative is a comparison. |
| Hidden subject tool | Allowed (posts keep pointing at hidden tools); its alternatives page stays `noindex` like the tool page. | Same rule as hidden tools elsewhere. |

## Phase 1 — the post type (backend)

1. **Migration** `backend/db/migrations/2026120xxxxxxx_alternatives_post_type.sql`
   - Widen the type CHECK to `('playbook', 'comparison', 'alternatives')`
     (drop and re-add the constraint, as the combo migration did).
   - `ALTER TABLE posts ADD COLUMN subject_tool_id UUID REFERENCES tools(id)`
     (no cascade: tools are hidden, never deleted).
   - `CHECK ((type = 'alternatives') = (subject_tool_id IS NOT NULL))`.
   - Index on `subject_tool_id` (partial, `WHERE subject_tool_id IS NOT NULL`).
   - `CREATE OR REPLACE VIEW posts_with_tools` and `posts_with_tools_and_tickets`
     appending `subject_tool_id` **as the last column** (Postgres only allows
     appending). Copy the current definitions from `schema.generated.sql`.
   - Down section: reverse it (and refuse if any `alternatives` post exists, or
     reclassify them as comparisons; decide when writing).
2. **`query.sql`**
   - `CreatePost`: take `subject_tool_id` (nullable, `sqlc.narg`).
   - `GetPost` / list queries: return `subject_tool_id` (+ subject name/slug for
     the card title), check generated `…Row` structs after regenerating.
   - Post counts (line ~639) and the tool-page counts: add
     `alternatives_count`.
   - New `ListAlternativesPostsForTool(tool_id, excluded)`: published
     alternatives posts whose `subject_tool_id = tool_id`, excluding
     `curation.ExcludedUsernames()` authors.
   - New `ListSimilarTools(tool_id, limit)`: visible tools (`hidden_at IS NULL`)
     sharing the tool's main subcategory (fall back to any of its subcategories),
     ranked by stack count, with playbook count and stack count per tool.
   - Regenerate with sqlc in WSL; confirm `pkg/db` actually changed.
3. **`internal/post/service.go`**
   - `checkToolCount`: new `"alternatives"` case, total ≥ 3.
   - `validateNewPost`: for `alternatives`, require `SubjectToolID`, require it
     to be in `form.Tools` (add it if missing), and reject it for other types.
   - `create`: pass `subject_tool_id`; a FK violation (23503) → `apperr.Invalid`.
   - `setTools`: the subject cannot be removed; optionally accept a new
     `SubjectToolID` in `UpdatePostToolsForm` to change it.
   - Unit tests in `service_test.go` (table already exists: add rows), and
     integration rows in `tools_integration_test.go`.
4. **Endpoint** `GET /tools/{id}/alternatives` (public, `httpx.CachePublic`):
   `{ tool, similar_tools[], posts[] }`. Register in `routes.go`, run
   `go test ./cmd/server -run TestRouteTable -update-routes`, review the golden diff.
5. Run `cmd/server/characterisation_integration_test.go` before and after
   (it pins create post).

## Phase 2 — frontend

1. `lib/post.ts`: `PostType` gains `"alternatives"`; labels; `alternatives_count`.
2. `app/new/form.tsx`: third radio "Alternatives". When chosen, ask
   **"Alternatives to which tool?"** first (catalog autocomplete only, no
   suggestion), then the alternatives picker (min 2, suggestions allowed).
   Zod rule + `tests/app/new-post-form.test.ts`.
3. `lib/post-details.ts` (min tools), `components/post-card.tsx` (badge, shows
   "Alternatives to X"), `lib/seo.ts` (title "N alternatives to X (tested by
   …)", description), filter chips on `app/playbooks/page.tsx`, profile tabs
   (`user-info-tabs.tsx`, `profile-content.tsx`).
4. Tool page `tool-page-playbooks.tsx`: Alternatives tab, plus a link
   "See alternatives to {tool}" to the new page.
5. New page `app/tool/[id]/alternatives/page.tsx` (server component):
   - H1 "Alternatives to {tool}", short intro.
   - Generated list: each alternative with logo, main category, "N playbooks ·
     in N stacks", linking to its tool page and its top playbook.
   - "Written by the community": the alternatives posts for this tool.
   - Comparisons that include the tool ("{tool} vs …").
   - Metadata via `lib/seo.ts`; `noindex` if the tool is hidden **or** the page
     has fewer than ~3 similar tools and no posts (thin page).
   - JSON-LD `ItemList` of the alternatives (helps GEO / rich results).
6. `app/sitemap.ts`: add `/tool/{slug}/alternatives` for indexable ones.
7. Pre-flight: `npx tsc --noEmit`, `npx next lint`, `npm run build`, unit tests.

## Phase 3 — SEO follow-through (after deploy)

- `frontend/scripts/indexnow-submit.mjs` run for the new alternatives URLs.
- The post handlers already ping IndexNow for new public posts; check the
  alternatives type goes through the same path (it should: same handler).
- Later, with keyword data: pick which tools deserve a hand-written intro.

## Deploy order

migration → backend → frontend (backend before the migration would 500 on the
new column; the migration alone is safe for the old backend because the new
column is nullable and the views only gain a trailing column).

## Decided with Max (2026-12-02)

1. **Title is free.** Once the subject is picked, the form pre-fills the title
   with "Alternatives to {X}" (and keeps it in sync if the subject changes),
   until the author types in the field; after that it is theirs. The subject is
   also shown on cards and on the post page as a small label (the same pill
   style as the Playbook/Comparison type label in `post-card.tsx`, e.g.
   "Alternatives to HubSpot"), so it stays visible even if the title is changed.
2. **Generated list: up to 10 tools.**
3. **Both:** an alternatives post shows on the subject's tool page and on each
   alternative's tool page (free, since every tool is in `post_tools`).
