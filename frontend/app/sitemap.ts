import type { MetadataRoute } from "next";
import { listTools, toolHref } from "@/lib/tool";
import { listPublishedPosts } from "@/lib/post";
import { getCategoryTree, getRankingSummary } from "@/lib/rankings/queries";
import { parseRankingParams } from "@/lib/rankings/params";
import { categoryHref, subcategoryHref } from "@/lib/rankings/ranking";
import type { RankingScope } from "@/lib/rankings/types";
import { SITE_URL } from "@/lib/seo";
import { alternativesHref } from "@/lib/alternatives";

// Built when a crawler asks, not at build time: the build cannot reach the
// backend, and the list must follow new tools and posts. Crawlers read it a
// few times a day, and the API caches the public lists behind it.
export const dynamic = "force-dynamic";

/** The API's largest page size. */
const PAGE_SIZE = 100;
/** A safety stop, far above today's catalogue. */
const MAX_PAGES = 200;

type Entry = MetadataRoute.Sitemap[number];

const url = (path: string) => `${SITE_URL}${path}`;

/**
 * Visible tools only: GET /tools already leaves hidden tools out. A tool with
 * a category also lists its alternatives page: without one it has no similar
 * tools, and that page asks not to be indexed until somebody writes about it.
 */
async function toolEntries(): Promise<Entry[]> {
  const entries: Entry[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await listTools({ page, limit: PAGE_SIZE, sort: "name" });
    for (const tool of res.tools) {
      entries.push({ url: url(toolHref(tool)), lastModified: tool.updated_at, priority: 0.8 });
      if (tool.categories?.length) {
        entries.push({ url: url(alternativesHref(toolHref(tool))), priority: 0.6 });
      }
    }
    if (page >= res.total_pages || res.tools.length === 0) break;
  }
  return entries;
}

/**
 * Published playbooks and comparisons, and the profiles of their authors.
 * Test accounts are left out (showcase), like on every curated block.
 */
async function postAndProfileEntries(): Promise<Entry[]> {
  const posts: Entry[] = [];
  const authors = new Set<string>();
  for (let page = 1; page <= MAX_PAGES; page++) {
    const res = await listPublishedPosts({ page, limit: PAGE_SIZE, sort: "created", showcase: true });
    for (const post of res.posts) {
      posts.push({
        url: url(`/${post.author_username}/${post.slug}`),
        lastModified: post.last_publish || post.updated_at,
        priority: 0.7,
      });
      authors.add(post.author_username);
    }
    if (res.posts.length < PAGE_SIZE) break;
  }
  const profiles = [...authors].map((username) => ({ url: url(`/${username}`), priority: 0.5 }));
  return [...posts, ...profiles];
}

/** Ranking pages that rank at least one tool: the empty ones are noindex. */
async function rankingEntries(): Promise<Entry[]> {
  const tree = await getCategoryTree();
  const params = parseRankingParams({});
  const scopes: { scope: RankingScope; path: string }[] = tree.flatMap((category) => [
    { scope: { level: "category" as const, category }, path: categoryHref(category) },
    ...category.subcategories.map((sub) => ({
      scope: { level: "subcategory" as const, category, sub },
      path: subcategoryHref(category, sub),
    })),
  ]);
  const ranked = await Promise.all(
    scopes.map(async ({ scope, path }) => {
      const { totalRanked } = await getRankingSummary(scope, params);
      return totalRanked > 0 ? { url: url(path), priority: 0.8 } : null;
    }),
  );
  return ranked.filter((e): e is NonNullable<typeof e> => e !== null);
}

/** One failing section must not take the whole sitemap down. */
async function safely(section: string, load: () => Promise<Entry[]>): Promise<Entry[]> {
  try {
    return await load();
  } catch (err) {
    console.error(`Sitemap: ${section} unavailable:`, err);
    return [];
  }
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: Entry[] = [
    { url: url("/"), priority: 1 },
    { url: url("/rankings"), priority: 0.9 },
    { url: url("/tools"), priority: 0.8 },
    { url: url("/playbooks"), priority: 0.8 },
    { url: url("/categories"), priority: 0.6 },
    { url: url("/about"), priority: 0.5 },
  ];

  const sections = await Promise.all([
    safely("rankings", rankingEntries),
    safely("tools", toolEntries),
    safely("posts", postAndProfileEntries),
  ]);

  return [...fixed, ...sections.flat()];
}
