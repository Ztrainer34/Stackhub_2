/**
 * Submits StackHub pages to IndexNow (Bing, Yandex, Seznam, Naver, Yep; not
 * Google). The backend already pings it on its own when a playbook is
 * published, unpublished, renamed or deleted; this script is for the first
 * full submission, and for pages the backend does not cover (tools, profiles,
 * rankings) after a big change.
 *
 * The key is the one in public/<key>.txt (not a secret: it is served at
 * https://stackhub.me/<key>.txt). The backend's INDEXNOW_KEY must be the same.
 *
 *   node scripts/indexnow-submit.mjs                       dry run: every URL in the live sitemap
 *   APPLY=1 node scripts/indexnow-submit.mjs               submit them
 *   URLS="https://stackhub.me/,https://stackhub.me/tools" APPLY=1 node scripts/indexnow-submit.mjs
 *                                                          submit only these
 *
 * Optional: SITE_URL (default https://stackhub.me), INDEXNOW_KEY (default: the key file).
 * Submit only pages that are new, changed or removed: resubmitting unchanged
 * pages does not help and can get the site throttled.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ENDPOINT = "https://api.indexnow.org/indexnow";
const MAX_PER_REQUEST = 10000;
const SITE_URL = (process.env.SITE_URL || "https://stackhub.me").replace(/\/+$/, "");
const APPLY = process.env.APPLY === "1";

const publicDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public");

function findKey() {
  if (process.env.INDEXNOW_KEY) return process.env.INDEXNOW_KEY;
  const keys = readdirSync(publicDir)
    .filter((f) => /^[a-f0-9]{32}\.txt$/.test(f))
    .filter((f) => readFileSync(join(publicDir, f), "utf8").trim() === f.slice(0, -4));
  if (keys.length !== 1) {
    throw new Error(`expected one IndexNow key file in public/, found ${keys.length}`);
  }
  return keys[0].slice(0, -4);
}

async function sitemapURLs() {
  const res = await fetch(`${SITE_URL}/sitemap.xml`);
  if (!res.ok) throw new Error(`sitemap: ${res.status} ${res.statusText}`);
  const xml = await res.text();
  const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) =>
    m[1].replace(/&amp;/g, "&"),
  );
  return [...new Set(urls)];
}

async function checkKeyFile(key) {
  const res = await fetch(`${SITE_URL}/${key}.txt`, { redirect: "manual" });
  const body = res.ok ? (await res.text()).trim() : "";
  if (body !== key) {
    throw new Error(
      `${SITE_URL}/${key}.txt answered ${res.status} without the key. Deploy the frontend first.`,
    );
  }
}

async function main() {
  const key = findKey();
  const host = new URL(SITE_URL).host;

  const urls = process.env.URLS
    ? process.env.URLS.split(",").map((u) => u.trim()).filter(Boolean)
    : await sitemapURLs();
  const offHost = urls.filter((u) => new URL(u).host !== host);
  if (offHost.length) throw new Error(`not on ${host}: ${offHost.slice(0, 5).join(", ")}`);
  if (!urls.length) throw new Error("no URLs to submit");

  console.log(`${urls.length} URL(s) on ${host}. Sample:`);
  for (const u of urls.slice(0, 10)) console.log(`  ${u}`);

  await checkKeyFile(key);
  console.log(`key file OK: ${SITE_URL}/${key}.txt`);

  if (!APPLY) {
    console.log("\nDry run: nothing sent. Run again with APPLY=1 to submit.");
    return;
  }

  for (let i = 0; i < urls.length; i += MAX_PER_REQUEST) {
    const urlList = urls.slice(i, i + MAX_PER_REQUEST);
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key, keyLocation: `${SITE_URL}/${key}.txt`, urlList }),
    });
    // 200 = accepted, 202 = accepted while the key is still being checked.
    if (res.status !== 200 && res.status !== 202) {
      throw new Error(`IndexNow answered ${res.status} ${res.statusText}: ${await res.text()}`);
    }
    console.log(`submitted ${urlList.length} URL(s): ${res.status}`);
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
