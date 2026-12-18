/**
 * Permanently deletes test accounts and test playbooks listed in a file.
 *
 * IN is JSON:
 *   {
 *     "accounts":  ["username", …],              whole accounts to delete
 *     "keep":      ["username", …],              their drafts are listed, never deleted
 *     "playbooks": [{ "id", "name", "author" }]  single playbooks to delete
 *   }
 *
 * Playbooks are deleted first (see below), after their post_medias rows, which
 * do not cascade (the stored files stay). Deleting the auth user then takes the
 * profile with it, and the profile's cascades take stacks, saved-for-later,
 * follows, stars and comments.
 *
 * Before deleting, everything about to go is written to a backup file in
 * scripts/enrichment/. It is a record of the content, not a one-command undo:
 * a deleted account cannot be signed into again.
 *
 * Refuses an account that is an admin or owns a tool page.
 *
 *   IN=scripts/enrichment/<file>.json node scripts/delete-users.mjs          dry run
 *   APPLY=1 IN=… node scripts/delete-users.mjs                              delete
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const APPLY = process.env.APPLY === "1";
const { IN } = process.env;

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (!IN) {
  console.error("Set IN to the JSON file listing what to delete.");
  process.exit(1);
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const { accounts = [], keep = [], playbooks = [] } = JSON.parse(readFileSync(IN, "utf8"));
const lower = (s) => String(s).trim().toLowerCase();

/** Every row of `table` whose `column` is one of `values` (all rows if no column). */
async function rows(table, column, values) {
  if (column && !values.length) return [];
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = supabase.from(table).select("*");
    if (column) q = q.in(column, values);
    const { data, error } = await q.range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
async function remove(table, column, values) {
  if (!values.length) return;
  const { error } = await supabase.from(table).delete().in(column, values);
  if (error) throw new Error(`delete from ${table}: ${error.message}`);
}

// ---------------------------------------------------------------- who and what
const profiles = await rows("profiles");
const byName = new Map(profiles.map((p) => [lower(p.username), p]));
const names = new Map(profiles.map((p) => [p.id, p.username]));

const both = accounts.filter((a) => keep.map(lower).includes(lower(a)));
if (both.length) {
  console.error(`Listed both to delete and to keep: ${both.join(", ")}. Nothing was changed.`);
  process.exit(1);
}

const missing = accounts.filter((a) => !byName.has(lower(a)));
const found = accounts.map((a) => byName.get(lower(a))).filter(Boolean);
const privileged = new Set([
  ...(await rows("admins", "profile_id", found.map((p) => p.id))).map((r) => r.profile_id),
  ...(await rows("tool_owners", "profile_id", found.map((p) => p.id))).map((r) => r.profile_id),
]);
const targets = found.filter((p) => !privileged.has(p.id));
const targetIds = targets.map((p) => p.id);

// Single playbooks: the id is what is deleted, the name and author are what was reviewed.
const listed = await rows("posts", "id", playbooks.map((p) => p.id));
const listedById = new Map(listed.map((p) => [p.id, p]));
const mismatched = playbooks.filter((want) => {
  const post = listedById.get(want.id);
  return post && (post.name !== want.name || lower(names.get(post.author_id)) !== lower(want.author));
});
if (mismatched.length) {
  console.error("These playbooks no longer match the file (renamed or another author). Nothing was changed:");
  for (const m of mismatched) console.error(`  ${m.author}: "${m.name}" (${m.id})`);
  process.exit(1);
}
const gone = playbooks.filter((p) => !listedById.has(p.id));

const accountPosts = await rows("posts", "author_id", targetIds);
const allPosts = [...new Map([...accountPosts, ...listed].map((p) => [p.id, p])).values()];
const postIds = allPosts.map((p) => p.id);
const media = await rows("post_medias", "post_id", postIds);

const owned = {};
for (const [table, column] of [
  ["stack_items", "profile_id"],
  ["old_stack_items", "profile_id"],
  ["watchlist_items", "profile_id"],
  ["tool_follows", "profile_id"],
  ["key_tools", "profile_id"],
  ["key_playbooks", "profile_id"],
  ["user_follows", "follower_id"],
  ["post_stars", "liker_id"],
  ["post_comments", "commenter_id"],
]) {
  owned[table] = await rows(table, column, targetIds);
  owned[table].column = column;
}

// ---------------------------------------------------------------- report
console.log(`===== ${APPLY ? "DELETING" : "DRY RUN"} =====\n`);
console.log(`Accounts to delete: ${targets.length}`);
for (const p of targets) {
  const posts = accountPosts.filter((x) => x.author_id === p.id);
  const extras = Object.entries(owned)
    .map(([table, list]) => [table, list.filter((r) => r[list.column] === p.id).length])
    .filter(([, n]) => n)
    .map(([table, n]) => `${n} ${table}`);
  console.log(`  ${p.username}: ${posts.filter((x) => x.is_published).length} published, ${posts.filter((x) => !x.is_published).length} draft(s)${extras.length ? `, ${extras.join(", ")}` : ""}`);
  for (const x of posts) console.log(`      ${x.is_published ? "published" : "draft    "}  "${x.name}"`);
}
if (privileged.size) console.log(`\n  ⚠ Skipped (admin or tool owner): ${[...privileged].map((id) => names.get(id)).join(", ")}`);
if (missing.length) console.log(`\n  Not found: ${missing.join(", ")}`);

console.log(`\nSingle playbooks to delete: ${listed.length}${gone.length ? ` (${gone.length} already gone)` : ""}`);
for (const p of listed) console.log(`  ${names.get(p.author_id)}: "${p.name}"`);

const keptIds = keep.map((k) => byName.get(lower(k))?.id).filter(Boolean);
const doomed = new Set(postIds);
const left = (await rows("posts", "author_id", keptIds)).filter((p) => !doomed.has(p.id));
if (left.length) {
  console.log(`\nStaying on the kept accounts (not in the file): ${left.length}`);
  for (const p of left) console.log(`  ${names.get(p.author_id)}: "${p.name}"${p.is_published ? "" : "  [draft]"}`);
}
console.log(`\nTotal: ${targets.length} account(s), ${postIds.length} playbook(s) including drafts, ${media.length} image record(s).`);

if (!APPLY) {
  console.log("\nDry run only. Nothing was deleted. Re-run with APPLY=1 to delete.");
  process.exit(0);
}

// ---------------------------------------------------------------- delete
const backup = `scripts/enrichment/deleted-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(
  backup,
  JSON.stringify(
    {
      profiles: targets,
      posts: allPosts,
      post_medias: media,
      post_tools: await rows("post_tools", "post_id", postIds),
      comments_on_these_posts: await rows("post_comments", "post_id", postIds),
      stars_on_these_posts: await rows("post_stars", "post_id", postIds),
      owned: Object.fromEntries(Object.entries(owned).map(([table, list]) => [table, [...list]])),
    },
    null,
    2,
  ) + "\n",
);
console.log(`\nBackup: ${backup}`);

// The accounts' own playbooks go here too, not by cascade: the post_tools delete
// trigger names its tables without "public.", so it fails inside the auth
// service and deleteUser answers "Database error deleting user".
await remove("post_medias", "post_id", postIds);
await remove("posts", "id", postIds);
console.log(`  ✓ ${postIds.length} playbook(s)`);

let done = 0;
for (const p of targets) {
  const { error } = await supabase.auth.admin.deleteUser(p.id);
  if (error) {
    console.error(`  ✗ ${p.username}: ${error.message}`);
    continue;
  }
  console.log(`  ✓ ${p.username}`);
  done++;
}
console.log(`\nDone. Deleted ${done}/${targets.length} accounts.`);
