/**
 * Adds categories to a few tools, after the ones they already have.
 * Unlike import-categories.mjs it changes nothing else: no other tool, no
 * category is retired, nothing existing is removed or reordered.
 *
 * IN is JSON: [{ "id": "<tool id>", "name": "<tool name>", "categories": ["Subcategory", …] }]
 * Each category must be an existing, active subcategory (matched by name). A tool
 * may have at most 3; the first one it has stays its main one.
 *
 *   IN=scripts/enrichment/<file>.json node scripts/add-tool-categories.mjs            dry run
 *   APPLY=1 IN=… node scripts/add-tool-categories.mjs                                 add
 *   UNDO=scripts/enrichment/categories-added-….json APPLY=1 node scripts/add-tool-categories.mjs   remove what a run added
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const APPLY = process.env.APPLY === "1";
const { IN, UNDO } = process.env;
const MAX_CATEGORIES = 3; // maxToolCategories in the backend

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (Boolean(IN) === Boolean(UNDO)) {
  console.error("Set exactly one of IN (the categories file) or UNDO (a record written by a run).");
  process.exit(1);
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};

if (UNDO) {
  const { added } = JSON.parse(readFileSync(UNDO, "utf8"));
  console.log(`===== ${APPLY ? "UNDOING" : "DRY RUN (undo)"}: ${added.length} link(s) =====`);
  if (!APPLY) process.exit(0);
  for (const { tool_id, category_id } of added) {
    must(await supabase.from("tool_categories").delete().eq("tool_id", tool_id).eq("category_id", category_id), "remove link");
  }
  console.log("Done.");
  process.exit(0);
}

const wanted = JSON.parse(readFileSync(IN, "utf8"));
const categories = must(await supabase.from("categories").select("id,name,parent_id,retired_at"), "categories");
const tools = must(await supabase.from("tools").select("id,name").in("id", wanted.map((w) => w.id)), "tools");
const links = must(await supabase.from("tool_categories").select("tool_id,category_id,position").in("tool_id", wanted.map((w) => w.id)), "tool_categories");
const lower = (s) => String(s).trim().toLowerCase();

const problems = [];
const plan = [];
for (const w of wanted) {
  const tool = tools.find((t) => t.id === w.id);
  if (!tool) { problems.push(`${w.name}: id ${w.id} not found`); continue; }
  if (lower(tool.name) !== lower(w.name)) { problems.push(`${w.name}: the tool is now called "${tool.name}"`); continue; }
  const have = links.filter((l) => l.tool_id === w.id);
  let next = have.reduce((m, l) => Math.max(m, l.position ?? 0), -1) + 1;
  const adds = [];
  for (const name of w.categories) {
    const matches = categories.filter((c) => lower(c.name) === lower(name));
    const usable = matches.filter((c) => c.parent_id != null && !c.retired_at);
    if (usable.length !== 1) { problems.push(`${w.name}: "${name}" is ${matches.length ? "not a single active subcategory" : "not a category"}`); continue; }
    if (have.some((l) => l.category_id === usable[0].id) || adds.some((a) => a.category_id === usable[0].id)) continue;
    adds.push({ tool_id: w.id, category_id: usable[0].id, position: next++, name: usable[0].name });
  }
  if (have.length + adds.length > MAX_CATEGORIES) problems.push(`${w.name}: would have ${have.length + adds.length} categories (maximum ${MAX_CATEGORIES})`);
  plan.push({ tool, have: have.length, adds });
}
if (problems.length) {
  console.error(`Nothing was changed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

console.log(`===== ${APPLY ? "APPLYING" : "DRY RUN"} =====`);
for (const { tool, have, adds } of plan) {
  console.log(`  ${tool.name}: has ${have}, adds ${adds.length ? adds.map((a) => `${a.name} (#${a.position + 1})`).join(", ") : "nothing"}`);
}
const added = plan.flatMap((p) => p.adds.map(({ tool_id, category_id, position }) => ({ tool_id, category_id, position })));
if (!APPLY) {
  console.log(`\nDry run only. ${added.length} link(s) would be added. Re-run with APPLY=1.`);
  process.exit(0);
}

const record = `scripts/enrichment/categories-added-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
writeFileSync(record, JSON.stringify({ added }, null, 2) + "\n");
if (added.length) must(await supabase.from("tool_categories").upsert(added, { onConflict: "tool_id,category_id" }), "add links");
console.log(`\nDone: ${added.length} link(s) added. To undo: UNDO=${record} APPLY=1 node scripts/add-tool-categories.mjs`);
