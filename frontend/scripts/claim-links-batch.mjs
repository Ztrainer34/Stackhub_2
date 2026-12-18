/**
 * Generates claim links for many EXISTING accounts at once (the batch version
 * of claim-link.mjs). Dry run unless APPLY=1.
 *
 * Input: a JSON file listing the accounts, either an array of usernames /
 * { id, user } objects, or the CRM's own shape { creators: [{ id, user, hold }] }.
 * Entries with an empty `user` or a non-empty `hold` are skipped.
 *
 * Output: scripts/enrichment/claim-links.json (gitignored), { <id>: <link> },
 * plus a printed summary. Treat that file like a password list: each link
 * hands over an account.
 *
 * Per account:
 *   - an admin is never given a link (same rule as claim-link.mjs);
 *   - an account whose claim was already completed is skipped;
 *   - an account with a live, unexpired, unclaimed token reuses it (running
 *     this twice never piles up tokens);
 *   - otherwise a new single-use token is created.
 *
 *   SUPABASE_URL="https://<ref>.supabase.co" \
 *   SUPABASE_SERVICE_ROLE_KEY="<service_role_key>" \
 *   IN=scripts/enrichment/crm-usernames.json \
 *   node scripts/claim-links-batch.mjs            # dry run
 *   APPLY=1 ... node scripts/claim-links-batch.mjs
 */

import { createClient } from "@supabase/supabase-js";
import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const SITE_URL = process.env.SITE_URL || "https://stackhub.me";
const EXPIRY_DAYS = Number(process.env.EXPIRY_DAYS || 30);
const IN = process.env.IN || "scripts/enrichment/crm-usernames.json";
const OUT = process.env.OUT || "scripts/enrichment/claim-links.json";
const APPLY = process.env.APPLY === "1";

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error("Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY env vars.");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

// --- input -----------------------------------------------------------------

const raw = JSON.parse(readFileSync(IN, "utf8"));
const list = Array.isArray(raw) ? raw : raw.creators;
if (!Array.isArray(list)) {
  console.error(`${IN}: expected an array or { creators: [...] }.`);
  process.exit(1);
}

const wanted = []; // { id, username }
const skippedInput = { noAccount: 0, hold: 0 };
for (const e of list) {
  const o = typeof e === "string" ? { id: e, user: e } : e;
  const username = String(o.user ?? "").trim().toLowerCase();
  if (!username) {
    skippedInput.noAccount++;
    continue;
  }
  if (o.hold) {
    skippedInput.hold++;
    continue;
  }
  wanted.push({ id: o.id ?? username, username });
}

// --- lookups (chunked: .in() puts the values in the URL) ---------------------

const chunks = (arr, n) =>
  Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

async function fetchAll(table, columns, column, values) {
  const rows = [];
  for (const part of chunks(values, 100)) {
    const { data, error } = await supabase.from(table).select(columns).in(column, part);
    if (error) {
      console.error(`Could not read ${table}:`, error.message);
      process.exit(1);
    }
    rows.push(...data);
  }
  return rows;
}

const profiles = await fetchAll(
  "profiles",
  "id, username",
  "username",
  [...new Set(wanted.map((w) => w.username))]
);
const profileByName = new Map(profiles.map((p) => [p.username.toLowerCase(), p]));
const ids = profiles.map((p) => p.id);

const admins = new Set(
  (await fetchAll("admins", "profile_id", "profile_id", ids)).map((a) => a.profile_id)
);
const claims = await fetchAll(
  "account_claims",
  "token, user_id, claimed_at, expires_at",
  "user_id",
  ids
);

const now = Date.now();
const claimedUsers = new Set(claims.filter((c) => c.claimed_at).map((c) => c.user_id));
const liveToken = new Map(); // user_id -> token (latest expiry wins)
for (const c of claims) {
  if (c.claimed_at || new Date(c.expires_at).getTime() <= now) continue;
  const cur = claims.find((x) => x.token === liveToken.get(c.user_id));
  if (!cur || new Date(c.expires_at) > new Date(cur.expires_at)) liveToken.set(c.user_id, c.token);
}

// --- plan --------------------------------------------------------------------

const plan = []; // { id, username, userId, token, isNew }
const skipped = { missing: [], admin: [], claimed: [] };
for (const w of wanted) {
  const p = profileByName.get(w.username);
  if (!p) skipped.missing.push(w.username);
  else if (admins.has(p.id)) skipped.admin.push(w.username);
  else if (claimedUsers.has(p.id)) skipped.claimed.push(w.username);
  else {
    const existing = liveToken.get(p.id);
    plan.push({
      id: w.id,
      username: p.username,
      userId: p.id,
      token: existing ?? randomBytes(24).toString("base64url"),
      isNew: !existing,
    });
  }
}

const fresh = plan.filter((p) => p.isNew);
console.log(`${list.length} entries in ${IN}`);
console.log(`  skipped: ${skippedInput.noAccount} without an account, ${skippedInput.hold} on hold`);
console.log(`  not found in profiles: ${skipped.missing.length}${skipped.missing.length ? " -> " + skipped.missing.join(", ") : ""}`);
console.log(`  admins (never given a link): ${skipped.admin.length}${skipped.admin.length ? " -> " + skipped.admin.join(", ") : ""}`);
console.log(`  already claimed: ${skipped.claimed.length}${skipped.claimed.length ? " -> " + skipped.claimed.join(", ") : ""}`);
console.log(`  links: ${plan.length} (${fresh.length} new tokens, ${plan.length - fresh.length} reusing a live one)`);

if (!APPLY) {
  console.log("\nDry run: nothing written. Re-run with APPLY=1 to create the tokens and the output file.");
  process.exit(0);
}

// --- write -------------------------------------------------------------------

const expiresAt = new Date(now + EXPIRY_DAYS * 864e5).toISOString();
for (const part of chunks(fresh, 100)) {
  const { error } = await supabase
    .from("account_claims")
    .insert(part.map((p) => ({ token: p.token, user_id: p.userId, expires_at: expiresAt })));
  if (error) {
    console.error("Could not create claim tokens:", error.message);
    console.error("No output file written. Tokens from earlier chunks (if any) are reused on the next run.");
    process.exit(1);
  }
}

const links = Object.fromEntries(
  plan.map((p) => [p.id, `${SITE_URL}/${p.username}?claim=${p.token}`])
);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, JSON.stringify(links, null, 2));
console.log(`\nWrote ${plan.length} links to ${OUT} (valid ${EXPIRY_DAYS} days for the new ones, single use).`);
