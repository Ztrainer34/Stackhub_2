// Explore stacks: the filters live in the URL so a search can be shared.
//
//   /stacks?tool=lusha,hubspot&category=crm&match=any&in=active,old
//          &type=company&size=6-15&sort=size&q=revops&page=2
//
// Tools and categories are slugs in the URL (readable, shareable). The page
// resolves them to ids before calling GET /stacks/explore.

import { EXPLORE_PAGE_SIZE, MAX_CONDITIONS } from "./config";

export type ListKey = "active" | "saved" | "old";
export type MatchMode = "all" | "any";
export type ProfileType = "" | "person" | "company";
export type StackSize = "" | "1-5" | "6-15" | "16+";
export type ExploreSort = "match" | "playbooks" | "updated" | "size";

export type ExploreFilters = {
  tools: string[];
  categories: string[];
  match: MatchMode;
  lists: ListKey[];
  type: ProfileType;
  size: StackSize;
  sort: ExploreSort;
  q: string;
  page: number;
};

/** Display order of the lists, and their labels. */
export const LIST_OPTIONS: { key: ListKey; label: string }[] = [
  { key: "active", label: "Active stack" },
  { key: "saved", label: "Saved for later" },
  { key: "old", label: "Old stack" },
];

export const LIST_LABELS: Record<ListKey, string> = {
  active: "Active stack",
  saved: "Saved for later",
  old: "Old stack",
};

export const PROFILE_TYPE_OPTIONS: { value: ProfileType; label: string }[] = [
  { value: "", label: "All" },
  { value: "person", label: "People" },
  { value: "company", label: "Company pages" },
];

export const SIZE_OPTIONS: { value: StackSize; label: string }[] = [
  { value: "", label: "Any" },
  { value: "1-5", label: "1-5 tools" },
  { value: "6-15", label: "6-15 tools" },
  { value: "16+", label: "16+ tools" },
];

export const SORT_OPTIONS: { value: ExploreSort; label: string }[] = [
  { value: "match", label: "Best match" },
  { value: "playbooks", label: "Most playbooks" },
  { value: "updated", label: "Recently updated" },
  { value: "size", label: "Biggest stack" },
];

const SIZES = new Set<string>(["1-5", "6-15", "16+"]);
const SORTS = new Set<string>(["match", "playbooks", "updated", "size"]);
const DEFAULT_LISTS: ListKey[] = ["active"];

function splitSlugs(raw: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const slug = part.trim().toLowerCase();
    if (slug && !out.includes(slug)) out.push(slug);
  }
  return out;
}

/**
 * Reads the filters from the URL. Unknown values fall back to the defaults.
 * "saved" is dropped unless the Saved for later list is public.
 */
export function parseFilters(
  params: URLSearchParams,
  opts: { savedAllowed: boolean }
): ExploreFilters {
  const tools = splitSlugs(params.get("tool")).slice(0, MAX_CONDITIONS);
  const categories = splitSlugs(params.get("category")).slice(
    0,
    MAX_CONDITIONS - tools.length
  );

  const wanted = new Set(splitSlugs(params.get("in")));
  let lists = LIST_OPTIONS.map((o) => o.key).filter(
    (k) => wanted.has(k) && (k !== "saved" || opts.savedAllowed)
  );
  if (lists.length === 0) lists = [...DEFAULT_LISTS];

  const type = params.get("type");
  const size = params.get("size") ?? "";
  const sort = params.get("sort") ?? "";
  const page = parseInt(params.get("page") ?? "1", 10);

  return {
    tools,
    categories,
    match: params.get("match") === "any" ? "any" : "all",
    lists,
    type: type === "person" || type === "company" ? type : "",
    size: SIZES.has(size) ? (size as StackSize) : "",
    sort: SORTS.has(sort) ? (sort as ExploreSort) : "match",
    q: (params.get("q") ?? "").trim(),
    page: Number.isFinite(page) && page >= 1 ? page : 1,
  };
}

/** The page URL's query string for these filters. Defaults are left out. */
export function filtersToSearch(f: ExploreFilters): string {
  const p = new URLSearchParams();
  if (f.tools.length) p.set("tool", f.tools.join(","));
  if (f.categories.length) p.set("category", f.categories.join(","));
  if (f.match === "any") p.set("match", "any");
  const lists = LIST_OPTIONS.map((o) => o.key).filter((k) => f.lists.includes(k));
  if (lists.join(",") !== DEFAULT_LISTS.join(",")) p.set("in", lists.join(","));
  if (f.type) p.set("type", f.type);
  if (f.size) p.set("size", f.size);
  if (f.sort !== "match") p.set("sort", f.sort);
  if (f.q) p.set("q", f.q);
  if (f.page > 1) p.set("page", String(f.page));
  // URLSearchParams encodes the commas; keep them readable.
  return p.toString().replace(/%2C/g, ",");
}

/** The GET /stacks/explore query string, with tools and categories as ids. */
export function exploreApiQuery(
  f: ExploreFilters,
  ids: { toolIds: string[]; categoryIds: number[] }
): string {
  const p = new URLSearchParams();
  if (ids.toolIds.length) p.set("tool", ids.toolIds.join(","));
  if (ids.categoryIds.length) p.set("category", ids.categoryIds.join(","));
  p.set("match", f.match);
  p.set("in", f.lists.join(","));
  if (f.type) p.set("type", f.type);
  if (f.size) p.set("size", f.size);
  p.set("sort", f.sort);
  if (f.q) p.set("q", f.q);
  p.set("page", String(f.page));
  p.set("limit", String(EXPLORE_PAGE_SIZE));
  return p.toString();
}

/** Any filter other than the defaults (used for "Clear all" and the empty state). */
export function hasActiveFilters(f: ExploreFilters): boolean {
  return (
    f.tools.length > 0 ||
    f.categories.length > 0 ||
    f.match !== "all" ||
    f.lists.join(",") !== DEFAULT_LISTS.join(",") ||
    f.type !== "" ||
    f.size !== "" ||
    f.q !== ""
  );
}

export const DEFAULT_FILTERS: ExploreFilters = {
  tools: [],
  categories: [],
  match: "all",
  lists: [...DEFAULT_LISTS],
  type: "",
  size: "",
  sort: "match",
  q: "",
  page: 1,
};

/** One line under the "Tools in stack" title. */
export function matchHint(match: MatchMode): string {
  return match === "all"
    ? "One stack must have every tool below."
    : "One stack must have at least one tool below.";
}
