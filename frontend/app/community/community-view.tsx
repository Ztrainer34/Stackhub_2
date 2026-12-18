"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Search } from "lucide-react";

import { PersonCard } from "@/components/community/person-card";
import { ToolPageCard } from "@/components/community/tool-page-card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { MOBILE_FIRST_SHOWN, uniqueById } from "@/lib/community/api";
import { HOME_ROUTES, SHOW_STACKS_LINKS } from "@/lib/home/config";
import { useCommunityPeople, useCommunityToolPages } from "@/lib/queries/use-community";
import { cn } from "@/lib/utils";
import { UserSearchResults } from "./community-search";

function PeopleSearch({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex w-full flex-col gap-2 md:w-[420px] md:items-end">
      <div className="relative w-full">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          placeholder="Search people by name"
          aria-label="Search people by name"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-12 rounded-xl pl-10 text-base md:text-[15px]"
        />
      </div>
      {SHOW_STACKS_LINKS && (
        <p className="text-[13px] text-muted-foreground">
          Looking for people who use specific tools?{" "}
          <Link href={HOME_ROUTES.stacks} className="font-medium text-foreground hover:underline">
            Explore stacks
          </Link>
        </p>
      )}
    </div>
  );
}

function PeopleGridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))] md:gap-4">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className={cn("h-56 w-full rounded-2xl", i >= MOBILE_FIRST_SHOWN && "hidden md:block")} />
      ))}
    </div>
  );
}

export default function CommunityView({ currentUserId }: { currentUserId: string }) {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  // Mobile shows the first 4 cards; the first "Show more" reveals the rest of
  // the page already loaded, the next ones fetch more.
  const [mobileExpanded, setMobileExpanded] = useState(false);

  useEffect(() => {
    const id = setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => clearTimeout(id);
  }, [query]);
  const isSearching = debouncedQuery.length > 0;

  const people = useCommunityPeople();
  const toolPages = useCommunityToolPages();
  // Pages can overlap when someone drops out between two fetches.
  const list = useMemo(() => uniqueById(people.data?.pages.flatMap((p) => p.people) ?? []), [people.data]);

  const hiddenOnMobile = !mobileExpanded && list.length > MOBILE_FIRST_SHOWN;
  const showMoreVisible = people.hasNextPage || hiddenOnMobile;

  const onShowMore = () => {
    const isDesktop = window.matchMedia("(min-width: 768px)").matches;
    if (!mobileExpanded) {
      setMobileExpanded(true);
      if (!isDesktop) return;
    }
    if (people.hasNextPage) people.fetchNextPage();
  };

  return (
    <main className="container mx-auto flex max-w-[1180px] flex-col gap-7 px-4 pb-16 pt-6 md:gap-10 md:px-6 md:pt-10">
      <section className="flex flex-wrap items-end justify-between gap-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[26px] font-bold tracking-tight md:text-[32px]">Community</h1>
          <p className="text-sm text-muted-foreground md:text-[15px]">
            Connect with creators, explore their stack and discover their playbooks
          </p>
        </div>
        <div className="hidden md:block">
          <PeopleSearch value={query} onChange={setQuery} />
        </div>
      </section>

      <section className="flex flex-col gap-4">
        {!isSearching && (
          <div className="flex flex-col gap-1">
            <h2 className="text-lg font-semibold md:text-xl">People you may be interested in</h2>
            <p className="text-[13px] text-muted-foreground md:text-sm">
              Most tools in common first. Only people with a public stack or a playbook.
            </p>
          </div>
        )}
        <div className="md:hidden">
          <PeopleSearch value={query} onChange={setQuery} />
        </div>

        {isSearching ? (
          <UserSearchResults query={debouncedQuery} currentUserId={currentUserId} />
        ) : people.isPending ? (
          <PeopleGridSkeleton />
        ) : people.isError ? (
          <p className="py-12 text-center text-muted-foreground">Could not load people. Try again in a moment.</p>
        ) : list.length === 0 ? (
          <p className="py-12 text-center text-muted-foreground">
            No suggestions yet. Add tools to your stack to find people who use the same ones.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[repeat(auto-fill,minmax(340px,1fr))] md:gap-4">
              {list.map((person, i) => (
                <div
                  key={person.id}
                  className={cn("flex", !mobileExpanded && i >= MOBILE_FIRST_SHOWN && "hidden md:flex")}
                >
                  <PersonCard person={person} />
                </div>
              ))}
            </div>
            {showMoreVisible && (
              <div className={cn("flex justify-center", !people.hasNextPage && "md:hidden")}>
                <Button
                  variant="outline"
                  onClick={onShowMore}
                  disabled={people.isFetchingNextPage}
                  className="h-11 w-full rounded-xl px-5 md:w-auto"
                >
                  {people.isFetchingNextPage ? "Loading..." : "Show more creators"}
                </Button>
              </div>
            )}
          </>
        )}
      </section>

      {!isSearching && toolPages.data && toolPages.data.length > 0 && (
        <section className="flex flex-col gap-3 md:gap-4">
          <h2 className="text-lg font-semibold md:text-xl">Tool pages</h2>
          <div className="-mx-4 flex gap-2.5 overflow-x-auto px-4 pb-1 md:mx-0 md:grid md:grid-cols-[repeat(auto-fill,minmax(260px,1fr))] md:gap-4 md:overflow-visible md:px-0">
            {toolPages.data.map((page) => (
              <ToolPageCard key={page.id} page={page} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}
