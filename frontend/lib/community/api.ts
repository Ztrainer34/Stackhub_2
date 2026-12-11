import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchApiAuthenticated } from "@/lib/api";

export type CommunityTool = {
  id: string;
  name: string;
  logo_url: string;
};

/** One card in "People you may be interested in". */
export type CommunityPerson = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  /** Visible tools in their active stack. */
  tool_count: number;
  /** Published playbooks (and comparisons). */
  post_count: number;
  /** Visible tools in both the viewer's active stack and theirs. */
  common_count: number;
  /** Up to 3 of the tools in common, most stacked first. */
  common_tools: CommunityTool[];
  /** Up to 3 of their tools, shown when nothing is in common. */
  top_tools: CommunityTool[];
  /** Their newest published playbook; null when they have none. */
  latest_post: { name: string; slug: string } | null;
};

export type CommunityPeopleResponse = {
  people: CommunityPerson[];
  total_count: number;
  total_pages: number;
  page: number;
};

/** A company page in "Tool pages". */
export type CommunityToolPage = {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string;
  post_count: number;
  is_following: boolean;
};

/** Cards in the first page: 3 rows of 3 on desktop. Mobile shows the first MOBILE_FIRST_SHOWN. */
export const COMMUNITY_PAGE_SIZE = 9;
export const MOBILE_FIRST_SHOWN = 4;

export async function getCommunityPeople(
  supabase: SupabaseClient,
  page: number,
  limit: number = COMMUNITY_PAGE_SIZE
): Promise<CommunityPeopleResponse> {
  const resp = await fetchApiAuthenticated(supabase, `/community/people?page=${page}&limit=${limit}`);
  if (!resp.ok) throw new Error("Could not load people");
  return (await resp.json()) as CommunityPeopleResponse;
}

export async function getCommunityToolPages(supabase: SupabaseClient): Promise<CommunityToolPage[]> {
  const resp = await fetchApiAuthenticated(supabase, "/community/tool-pages");
  if (!resp.ok) throw new Error("Could not load tool pages");
  return (await resp.json()) as CommunityToolPage[];
}

/**
 * The tools block of a person card: tools in common when there are any,
 * otherwise their top tools. null when there is nothing to show.
 */
export function cardTools(p: Pick<CommunityPerson, "common_count" | "common_tools" | "top_tools">): {
  label: string;
  tools: CommunityTool[];
  extra: number;
} | null {
  if (p.common_count > 0 && p.common_tools.length > 0) {
    return {
      label: `${p.common_count} ${p.common_count === 1 ? "tool" : "tools"} in common with you`,
      tools: p.common_tools,
      extra: Math.max(0, p.common_count - p.common_tools.length),
    };
  }
  if (p.top_tools.length > 0) {
    return { label: "Top tools", tools: p.top_tools, extra: 0 };
  }
  return null;
}

export function playbooksLabel(n: number): string {
  return n === 1 ? "playbook" : "playbooks";
}

/**
 * Keeps the first occurrence of each id, in order. Pages can overlap when a
 * followed person drops out of the list between two fetches.
 */
export function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
