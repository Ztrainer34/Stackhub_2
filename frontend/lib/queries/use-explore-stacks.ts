"use client";

import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import {
  exploreStacks,
  resolveCategorySlug,
  resolveToolSlug,
  suggestTools,
  type Condition,
} from "@/lib/stacks/api";

/**
 * Turns the tool and category slugs from the URL into conditions (id, name,
 * logo). Slugs that do not resolve are left out. `pending` is true until every
 * slug has an answer, so the page does not search with half the conditions.
 */
export function useResolvedConditions(toolSlugs: string[], categorySlugs: string[]) {
  const results = useQueries({
    queries: [
      ...toolSlugs.map((slug) => ({
        queryKey: ["explore-condition", "tool", slug],
        queryFn: () => resolveToolSlug(slug),
        staleTime: 10 * 60_000,
      })),
      ...categorySlugs.map((slug) => ({
        queryKey: ["explore-condition", "category", slug],
        queryFn: () => resolveCategorySlug(slug),
        staleTime: 10 * 60_000,
      })),
    ],
  });
  const conditions = results
    .map((r) => r.data)
    .filter((c): c is Condition => !!c);
  const pending = results.some((r) => r.isPending);
  return { conditions, pending };
}

export function useExploreStacks(query: string, enabled: boolean) {
  return useQuery({
    queryKey: ["explore-stacks", query],
    queryFn: () => exploreStacks(query),
    enabled,
    staleTime: 30_000,
    // Keep the old cards while a filter change loads, instead of a skeleton flash.
    placeholderData: keepPreviousData,
  });
}

export function useToolSuggestions(query: string) {
  const q = query.trim();
  return useQuery({
    queryKey: ["explore-tool-suggestions", q],
    queryFn: () => suggestTools(q),
    enabled: q.length > 0,
    staleTime: 5 * 60_000,
  });
}
