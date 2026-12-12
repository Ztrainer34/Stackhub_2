import { useQuery } from "@tanstack/react-query";
import {
  listPublishedPosts,
  getPostToolFacets,
  getPostCategoryFacets,
} from "../post";

export function useBrowsePosts(params: {
  type: string;
  q: string;
  sort: string;
  tool: string;
  /** A category slug; empty = every category. */
  category?: string;
  page: number;
  limit?: number;
  /** Without the test accounts, for curated blocks. */
  showcase?: boolean;
}) {
  return useQuery({
    queryKey: [
      "browse-posts",
      params.type,
      params.q,
      params.sort,
      params.tool,
      params.category ?? "",
      params.page,
      params.limit ?? 20,
      params.showcase ?? false,
    ],
    queryFn: () => listPublishedPosts(params),
    staleTime: 30_000,
  });
}

export function usePostToolFacets(limit: number = 20) {
  return useQuery({
    queryKey: ["post-tool-facets", limit],
    queryFn: () => getPostToolFacets(limit),
    staleTime: 5 * 60_000,
  });
}

export function usePostCategoryFacets(limit: number = 30) {
  return useQuery({
    queryKey: ["post-category-facets", limit],
    queryFn: () => getPostCategoryFacets(limit),
    staleTime: 5 * 60_000,
  });
}
