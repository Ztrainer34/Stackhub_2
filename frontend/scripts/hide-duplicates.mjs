/**
 * Merges duplicate tools into the one being kept, then hides the other.
 *
 * Nothing about the tool itself is deleted: the duplicate gets hidden_at and
 * hidden_batch, so its page still loads. What moves is who points at it:
 * playbooks, stacks (current and old), saved-for-later, follows, key tools and
 * affiliate-link requests. Where someone already has the kept tool, the extra
 * link is just removed. Tool ownership is never moved (it is a permission):
 * owners are reported so you can grant it again by hand.
 *
 * IN is a JSON array of { keep: {id,name}, hide: {id,name} }. Both names must
 * still match the catalogue.
 *
 *   IN=scripts/enrichment/duplicates-2026-11-30.json node scripts/hide-duplicates.mjs   dry run
 *   APPLY=1 IN=... node scripts/hide-duplicates.mjs                                     apply
 *   UNDO=scripts/enrichment/duplicates-backup-....json node scripts/hide-duplicates.mjs  dry run
 *   APPLY=1 UNDO=... node scripts/hide-duplicates.mjs                                   undo
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const APPLY = process.env.APPLY === "1";
const { IN, UNDO } = process.env;
const BATCH = process.env.BATCH || "2026-11-duplicates";

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (Boolean(IN) === Boolean(UNDO)) {
  console.error("Set exactly one of IN (the duplicates file) or UNDO (a backup file).");
  process.exit(1);
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// table -> the column that, with tool_id, identifies a row.
const TABLES = {
  post_tools: "post_id",
  stack_items: "profile_id",
  old_stack_items: "profile_id",
  watchlist_items: "profile_id",
  tool_follows: "profile_id",
  key_tools: "profile_id",
  affiliate_link_requests: "profile_id",
};

const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};
const rowsFor = async (table, toolId) => {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const data = must(await supabase.from(table).select("*").eq("tool_id", toolId).order(TABLES[table]).range(from, from + 999), table);
    out.push(...data);
    if (data.length < 1000) return out;
  }
};
const remove = async (table, row) =>
  must(await supabase.from(table).delete().eq(TABLES[table], row[TABLES[table]]).eq("tool_id", row.tool_id), `delete from ${table}`);
const add = async (table, row) =>
  must(await supabase.from(table).upsert(row, { onConflict: `${TABLES[table]},tool_id`, ignoreDuplicates: true }), `insert into ${table}`);

// ------------------------------------------------------------------ UNDO
if (UNDO) {
  const backup = JSON.parse(readFileSync(UNDO, "utf8"));
  const added = backup.ops.filter((o) => o.do === "add").length;
  console.log(`===== ${APPLY ? "UNDOING" : "DRY RUN (undo)"} =====`);
  console.log(`Remove ${added} moved link(s), restore ${backup.ops.length - added} original link(s), unhide ${backup.hidden.length} tool(s).`);
  if (!APPLY) process.exit(0);
  for (const { do: kind, table, row } of [...backup.ops].reverse()) {
    if (kind === "add") await remove(table, row);
    else await add(table, row);
  }
  must(
    await supabase.from("tools").update({ hidden_at: null, hidden_batch: null }).in("id", backup.hidden.map((t) => t.id)).eq("hidden_batch", backup.batch),
    "unhide",
  );
  console.log("Done.");
  process.exit(0);
}

// ------------------------------------------------------------------ PLAN
const pairs = JSON.parse(readFileSync(IN, "utf8"));
const ids = pairs.flatMap((p) => [p.keep.id, p.hide.id]);
if (new Set(ids).size !== ids.length) {
  console.error("A tool appears twice in the file. Nothing was changed.");
  process.exit(1);
}
const tools = new Map(must(await supabase.from("tools").select("id,name,hidden_at").in("id", ids), "tools").map((t) => [t.id, t]));
const problems = [];
for (const { keep, hide } of pairs) {
  for (const side of [keep, hide]) {
    const t = tools.get(side.id);
    if (!t) problems.push(`${side.name} (${side.id}) not found`);
    else if (t.name.trim().toLowerCase() !== side.name.trim().toLowerCase()) problems.push(`${side.name} is now "${t.name}"`);
  }
  if (tools.get(keep.id)?.hidden_at) problems.push(`${keep.name}: the tool to keep is hidden`);
}
if (problems.length) {
  console.error(`Nothing was changed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

const ops = [];
const hidden = [];
console.log(`===== ${APPLY ? "APPLYING" : "DRY RUN"}: ${pairs.length} duplicate(s), batch "${BATCH}" =====`);
for (const { keep, hide } of pairs) {
  const notes = [];
  const drop = {};
  const kept = {};
  for (const table of Object.keys(TABLES)) {
    drop[table] = await rowsFor(table, hide.id);
    kept[table] = new Map((await rowsFor(table, keep.id)).map((r) => [r[TABLES[table]], r]));
  }
  for (const [table, key] of Object.entries(TABLES)) {
    let moved = 0;
    let already = 0;
    for (const row of drop[table]) {
      const who = row[key];
      // A tool is in the current stack or the old one, never both.
      const inCurrent = table === "old_stack_items" && (kept.stack_items.has(who) || drop.stack_items.some((r) => r.profile_id === who));
      if (kept[table].has(who) || inCurrent) already++;
      else {
        ops.push({ do: "add", table, row: { ...row, tool_id: keep.id } });
        if (table === "stack_items" && kept.old_stack_items.has(who)) ops.push({ do: "remove", table: "old_stack_items", row: kept.old_stack_items.get(who) });
        moved++;
      }
      ops.push({ do: "remove", table, row });
    }
    if (moved || already) notes.push(`${table}: ${moved} moved${already ? `, ${already} already had it` : ""}`);
  }
  const owners = must(await supabase.from("tool_owners").select("profile_id").eq("tool_id", hide.id), "tool_owners");
  if (owners.length) notes.push(`⚠ ${owners.length} owner(s) on the hidden tool: not moved`);
  if (tools.get(hide.id).hidden_at) notes.push("already hidden");
  else hidden.push({ id: hide.id, name: hide.name });
  console.log(`\n${hide.name}  ->  ${keep.name}`);
  console.log(`   ${notes.length ? notes.join("\n   ") : "nothing points at it"}`);
}
console.log(`\nTo hide: ${hidden.length} tool(s). Link changes: ${ops.length}.`);

if (!APPLY) {
  console.log("Dry run only. Re-run with APPLY=1 to do it.");
  process.exit(0);
}

// ------------------------------------------------------------------ APPLY
// Written first, so a run that fails half way can still be undone.
const record = `scripts/enrichment/duplicates-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(record, JSON.stringify({ batch: BATCH, hidden, ops }, null, 2) + "\n");
console.log(`Backup: ${record}`);
for (const { do: kind, table, row } of ops) {
  if (kind === "add") await add(table, row);
  else await remove(table, row);
}
must(
  await supabase.from("tools").update({ hidden_at: new Date().toISOString(), hidden_batch: BATCH }).in("id", hidden.map((t) => t.id)).is("hidden_at", null),
  "hide",
);
console.log(`Done. To undo: APPLY=1 UNDO=${record} node scripts/hide-duplicates.mjs`);
