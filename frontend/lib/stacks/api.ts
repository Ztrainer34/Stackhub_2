import { fetchApi } from "@/lib/api";
import { apiPath } from "@/lib/api-path";
import type { ListKey } from "./filters";

export type ExploreTool = {
  id: string;
  name: string;
  logo_url: string;
  /** Matches one of the searched tools or categories. */
  hit: boolean;
};

export type ExploreStack = {
  id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string;
  is_company: boolean;
  /** Visible tools in the active stack. */
  tool_count: number;
  post_count: number;
  /** Last tool added to the active stack; null when unknown. */
  updated_at: string | null;
  /** The searched lists that met the conditions; empty without conditions. */
  matched_lists: ListKey[];
  /** The list the card shows: the first matched one, else the active stack. */
  shown_list: ListKey;
  shown_count: number;
  tools: ExploreTool[];
};

export type ExploreResponse = {
  stacks: ExploreStack[];
  total_count: number;
  total_pages: number;
  page: number;
};

export async function exploreStacks(query: string): Promise<ExploreResponse> {
  const resp = await fetchApi(`/stacks/explore?${query}`);
  if (!resp.ok) throw new Error("Failed to explore stacks");
  return (await resp.json()) as ExploreResponse;
}

/** A tool picked as a condition. */
export type ConditionTool = { kind: "tool"; slug: string; id: string; name: string; logo_url: string };
/** "Any tool in a subcategory". */
export type ConditionCategory = {
  kind: "category";
  slug: string;
  id: number;
  name: string;
  parent_name?: string;
};
export type Condition = ConditionTool | ConditionCategory;

/** Resolves a tool slug from the URL. Null when it does not exist. */
export async function resolveToolSlug(slug: string): Promise<ConditionTool | null> {
  const resp = await fetchApi(apiPath`/tool/${slug}`);
  if (!resp.ok) return null;
  const tool = (await resp.json()) as { id: string; name: string; logo_url: string | null };
  return { kind: "tool", slug, id: tool.id, name: tool.name, logo_url: tool.logo_url ?? "" };
}

/**
 * Resolves a category slug from the URL. Null when it does not exist, is
 * retired, or a parent category (the search matches subcategories only).
 */
export async function resolveCategorySlug(slug: string): Promise<ConditionCategory | null> {
  const resp = await fetchApi(apiPath`/category/${slug}`);
  if (!resp.ok) return null;
  const cat = (await resp.json()) as {
    id: number;
    name: string;
    slug: string;
    parent_name?: string;
    parent_slug?: string;
    is_retired?: boolean;
  };
  if (cat.is_retired || !cat.parent_slug) return null;
  return { kind: "category", slug: cat.slug, id: cat.id, name: cat.name, parent_name: cat.parent_name };
}

export type ToolSuggestion = { id: string; name: string; logo_url: string | null };

/** Typeahead for the "Add tool" picker (visible tools only). */
export async function suggestTools(query: string): Promise<ToolSuggestion[]> {
  const resp = await fetchApi(`/tool/autocomplete?q=${encodeURIComponent(query)}&limit=8`);
  if (!resp.ok) throw new Error("Failed to search tools");
  return ((await resp.json()) as ToolSuggestion[] | null) ?? [];
}
