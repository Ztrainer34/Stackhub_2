/**
 * Corrects company details (vendors table): website, head office, founding
 * year, LinkedIn and X. Unlike apply-manual-fixes.mjs, it can replace a wrong
 * value or clear it (null), and it knows that one company record can be shared
 * by several tools.
 *
 * IN is JSON: [{
 *   "id": "<tool id>", "name": "<tool name>",
 *   "set":    { "website": "https://…", "x_profile": null, … },   null clears a field
 *   "expect": { "x_profile": "@old" },     optional: skip the entry if the live value differs
 *   "mode":   "own" | "copy" | "shared"    only needed when the record is shared:
 * }]
 *   own    the tool gets a new record of its own, holding only the fields in `set`
 *   copy   the same, starting from a copy of the shared record
 *   shared change the shared record, and so every tool that uses it
 * A record used by one tool is changed in place. A shared record without a mode
 * stops the run, listing the tools that would change.
 *
 *   IN=scripts/enrichment/<file>.json node scripts/fix-vendor-data.mjs            dry run
 *   APPLY=1 IN=… node scripts/fix-vendor-data.mjs                                 apply (writes a backup first)
 *   UNDO=scripts/enrichment/vendor-fix-backup-….json APPLY=1 node scripts/fix-vendor-data.mjs   put it back
 *
 * Needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const APPLY = process.env.APPLY === "1";
const { IN, UNDO } = process.env;
const FIELDS = ["website", "head_office", "year_of_foundation", "linkedin_profile", "x_profile"];

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}
if (Boolean(IN) === Boolean(UNDO)) {
  console.error("Set exactly one of IN (the corrections file) or UNDO (a backup written by a run).");
  process.exit(1);
}
const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});
const must = ({ data, error }, what) => {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
};
const chunks = (a, n = 150) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, (i + 1) * n));
async function rowsIn(table, cols, column, values) {
  const out = [];
  for (const part of chunks([...new Set(values)])) out.push(...must(await supabase.from(table).select(cols).in(column, part), table));
  return out;
}

// ------------------------------------------------------------------ UNDO
if (UNDO) {
  const { updated, created } = JSON.parse(readFileSync(UNDO, "utf8"));
  console.log(`===== ${APPLY ? "UNDOING" : "DRY RUN (undo)"}: restore ${updated.length} record(s), remove ${created.length} new record(s) =====`);
  if (!APPLY) process.exit(0);
  for (const c of created) {
    must(await supabase.from("tools").update({ vendor_id: c.previous_vendor_id }).eq("id", c.tool_id).eq("vendor_id", c.vendor_id), "relink tool");
    must(await supabase.from("vendors").delete().eq("id", c.vendor_id), "remove new record");
  }
  for (const u of updated) must(await supabase.from("vendors").update(u.before).eq("id", u.vendor_id), "restore record");
  console.log("Done.");
  process.exit(0);
}

// ------------------------------------------------------------------ CHECK
const entries = JSON.parse(readFileSync(IN, "utf8"));
const isHttp = (s) => { try { return ["http:", "https:"].includes(new URL(s).protocol); } catch { return false; } };
const RULES = {
  website: (v) => isHttp(v) || "must be an http(s) URL",
  head_office: (v) => (typeof v === "string" && v.trim() && v.length <= 80) || "must be 1-80 characters",
  year_of_foundation: (v) => (Number.isInteger(v) && v >= 1800 && v <= new Date().getFullYear()) || "must be a plausible year",
  linkedin_profile: (v) => /^https:\/\/([a-z]+\.)?linkedin\.com\/company\/[^\s/]+\/?$/i.test(v) || "must be https://www.linkedin.com/company/<slug>",
  x_profile: (v) => /^@[A-Za-z0-9_]{1,30}$/.test(v) || "must be @handle",
};
const problems = [];
for (const e of entries) {
  if (!e.id || !e.name || !e.set || !Object.keys(e.set).length) problems.push(`${e.name ?? e.id}: needs id, name and a non-empty set`);
  if (e.mode && !["own", "copy", "shared"].includes(e.mode)) problems.push(`${e.name}: mode must be own, copy or shared`);
  for (const k of Object.keys({ ...e.set, ...(e.expect ?? {}) })) if (!FIELDS.includes(k)) problems.push(`${e.name}: "${k}" is not a company field`);
  for (const [k, v] of Object.entries(e.set ?? {})) {
    if (v === null || !RULES[k]) continue;
    const ok = RULES[k](v);
    if (ok !== true) problems.push(`${e.name}: ${k} ${ok}`);
  }
}
if (new Set(entries.map((e) => e.id)).size !== entries.length) problems.push("a tool appears twice in the file");
if (problems.length) {
  console.error(`Nothing was changed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

const tools = new Map((await rowsIn("tools", "id,name,vendor_id", "id", entries.map((e) => e.id))).map((t) => [t.id, t]));
const vendorIds = [...new Set([...tools.values()].map((t) => t.vendor_id).filter(Boolean))];
const vendors = new Map((await rowsIn("vendors", ["id", "name", ...FIELDS].join(","), "id", vendorIds)).map((v) => [v.id, v]));
const users = new Map();
for (const t of await rowsIn("tools", "id,name,vendor_id", "vendor_id", vendorIds)) (users.get(t.vendor_id) ?? users.set(t.vendor_id, []).get(t.vendor_id)).push(t.name);

const same = (a, b) => (a ?? null) === (b ?? null) || String(a ?? "") === String(b ?? "");
const inPlace = new Map(); // vendor id -> { patch, names }
const fresh = []; // { tool, previous, row }
const skipped = [];
const lines = [];
for (const e of entries) {
  const tool = tools.get(e.id);
  if (!tool) { problems.push(`${e.name}: id ${e.id} not found`); continue; }
  if (tool.name.trim().toLowerCase() !== e.name.trim().toLowerCase()) { problems.push(`${e.name}: the tool is now called "${tool.name}"`); continue; }
  const v = tool.vendor_id ? vendors.get(tool.vendor_id) : null;
  const stale = Object.entries(e.expect ?? {}).filter(([k, want]) => !same(v?.[k], want));
  if (stale.length) { skipped.push(`${e.name}: ${stale.map(([k, want]) => `${k} is now "${v?.[k] ?? "(blank)"}", expected "${want ?? "(blank)"}"`).join("; ")}`); continue; }
  const sharers = v ? users.get(v.id) ?? [] : [];
  const diff = (base) => Object.entries(e.set).filter(([k, val]) => !same(base?.[k], val)).map(([k, val]) => `${k}: ${base?.[k] ?? "(blank)"} -> ${val ?? "(cleared)"}`);
  if (!v || (sharers.length > 1 && (e.mode === "own" || e.mode === "copy"))) {
    const base = v && e.mode === "copy" ? Object.fromEntries(FIELDS.map((k) => [k, v[k]])) : {};
    const row = { name: tool.name, ...base, ...Object.fromEntries(Object.entries(e.set).filter(([, val]) => val !== null)) };
    fresh.push({ tool, previous: v?.id ?? null, row });
    lines.push(`  ${tool.name}: NEW company record${v ? ` (leaves the one shared with ${sharers.filter((n) => n !== tool.name).join(", ")})` : ""}\n      ${FIELDS.filter((k) => row[k] != null).map((k) => `${k}: ${row[k]}`).join("\n      ")}`);
    continue;
  }
  if (sharers.length > 1 && e.mode !== "shared") {
    problems.push(`${e.name}: its company record is shared with ${sharers.filter((n) => n !== tool.name).join(", ")}. Give mode own, copy or shared.`);
    continue;
  }
  const d = diff(v);
  if (!d.length) { lines.push(`  ${tool.name}: already correct`); continue; }
  const slot = inPlace.get(v.id) ?? inPlace.set(v.id, { patch: {}, names: sharers }).get(v.id);
  for (const [k, val] of Object.entries(e.set)) {
    if (k in slot.patch && !same(slot.patch[k], val)) problems.push(`${e.name}: two entries set ${k} differently on the same record`);
    slot.patch[k] = val;
  }
  lines.push(`  ${tool.name}${sharers.length > 1 ? `  [shared with ${sharers.filter((n) => n !== tool.name).join(", ")}]` : ""}\n      ${d.join("\n      ")}`);
}
if (problems.length) {
  console.error(`Nothing was changed:\n  ${problems.join("\n  ")}`);
  process.exit(1);
}

console.log(`===== ${APPLY ? "APPLYING" : "DRY RUN"}: ${entries.length} tool(s) =====\n${lines.join("\n")}`);
if (skipped.length) console.log(`\nSkipped, changed on the site since the file was made:\n  ${skipped.join("\n  ")}`);
console.log(`\n${inPlace.size} record(s) to change, ${fresh.length} new record(s).`);
if (!APPLY) {
  console.log("Dry run only. Re-run with APPLY=1.");
  process.exit(0);
}

// ------------------------------------------------------------------ APPLY
const backup = `scripts/enrichment/vendor-fix-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
const record = {
  updated: [...inPlace.keys()].map((id) => ({ vendor_id: id, before: Object.fromEntries(Object.keys(inPlace.get(id).patch).map((k) => [k, vendors.get(id)[k] ?? null])) })),
  created: [],
};
const save = () => writeFileSync(backup, JSON.stringify(record, null, 2) + "\n");
save();
console.log(`Backup: ${backup}`);
for (const [id, { patch }] of inPlace) must(await supabase.from("vendors").update(patch).eq("id", id), `update ${id}`);
for (const f of fresh) {
  const { id } = must(await supabase.from("vendors").insert(f.row).select("id").single(), `new record for ${f.tool.name}`);
  record.created.push({ tool_id: f.tool.id, vendor_id: id, previous_vendor_id: f.previous });
  save(); // a run that stops half way can still be undone
  must(await supabase.from("tools").update({ vendor_id: id }).eq("id", f.tool.id), `link ${f.tool.name}`);
}
console.log(`Done. To undo: UNDO=${backup} APPLY=1 node scripts/fix-vendor-data.mjs`);
