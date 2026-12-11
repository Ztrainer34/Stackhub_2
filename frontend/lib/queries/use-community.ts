"use client";

import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { createClient } from "@/utils/supabase/client";
import { COMMUNITY_PAGE_SIZE, getCommunityPeople, getCommunityToolPages } from "@/lib/community/api";

// Following someone does NOT refetch these lists on purpose: people the viewer
// follows are left out of the recommendations, so a refetch would make the card
// vanish right after the click. staleTime Infinity and gcTime 0 keep the list
// fixed while the page is open and drop it on leaving, so a person followed
// here does not come back with a "Follow" button on the next visit.

export function useCommunityPeople() {
  return useInfiniteQuery({
    queryKey: ["community-people"],
    queryFn: ({ pageParam }) => getCommunityPeople(createClient(), pageParam, COMMUNITY_PAGE_SIZE),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.total_pages ? last.page + 1 : undefined),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}

export function useCommunityToolPages() {
  return useQuery({
    queryKey: ["community-tool-pages"],
    queryFn: () => getCommunityToolPages(createClient()),
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}
