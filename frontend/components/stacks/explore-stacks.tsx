"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Filter, LayoutGrid, Layers, Search, X } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Pagination } from "@/components/pagination";
import { ToolLogo } from "@/components/tool-logo";
import { useExploreStacks, useResolvedConditions } from "@/lib/queries/use-explore-stacks";
import type { Condition } from "@/lib/stacks/api";
import { MAX_CONDITIONS, SHOW_SAVED_FOR_LATER } from "@/lib/stacks/config";
import {
  DEFAULT_FILTERS,
  LIST_OPTIONS,
  PROFILE_TYPE_OPTIONS,
  SIZE_OPTIONS,
  SORT_OPTIONS,
  exploreApiQuery,
  filtersToSearch,
  hasActiveFilters,
  matchHint,
  parseFilters,
  type ExploreFilters,
  type ExploreSort,
  type ListKey,
} from "@/lib/stacks/filters";
import { cn } from "@/lib/utils";
import { ConditionPicker } from "./condition-picker";
import { ExploreStackCard } from "./explore-stack-card";

const LOOK_IN = LIST_OPTIONS.filter((o) => o.key !== "saved" || SHOW_SAVED_FOR_LATER);

function Chip({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1.5 text-xs font-medium transition-colors",
        on ? "border-foreground bg-foreground text-background" : "bg-background hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border p-3">
      <h2 className="text-sm font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function LoadingGrid() {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <Skeleton key={i} className="h-48 w-full rounded-lg" />
      ))}
    </div>
  );
}

export function ExploreStacks() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const queryClient = useQueryClient();

  const filters = useMemo(
    () =>
      parseFilters(new URLSearchParams(searchParams.toString()), {
        savedAllowed: SHOW_SAVED_FOR_LATER,
      }),
    [searchParams]
  );
  const [searchInput, setSearchInput] = useState(filters.q);

  const { conditions, pending } = useResolvedConditions(filters.tools, filters.categories);
  const toolIds = conditions.flatMap((c) => (c.kind === "tool" ? [c.id] : []));
  const categoryIds = conditions.flatMap((c) => (c.kind === "category" ? [c.id] : []));
  const apiQuery = exploreApiQuery(filters, { toolIds, categoryIds });
  const { data, isLoading, isError, isPlaceholderData } = useExploreStacks(apiQuery, !pending);

  const stacks = data?.stacks ?? [];
  const totalCount = data?.total_count ?? 0;
  const totalPages = data?.total_pages ?? 0;
  const conditionCount = filters.tools.length + filters.categories.length;

  // A page past the last one (an old shared link) has no rows and no total, so
  // there would be nothing to page back with: go to the first page.
  const pastTheEnd =
    !isPlaceholderData && !!data && data.page > 1 && data.page === filters.page && data.stacks.length === 0;
  useEffect(() => {
    if (!pastTheEnd) return;
    const qs = filtersToSearch({ ...filters, page: 1 });
    router.replace(qs ? `/stacks?${qs}` : "/stacks", { scroll: false });
  }, [pastTheEnd, filters, router]);

  /** Any filter change goes back to page 1. */
  const update = (patch: Partial<ExploreFilters>) => {
    const next = { ...filters, page: 1, ...patch };
    const qs = filtersToSearch(next);
    router.push(qs ? `/stacks?${qs}` : "/stacks", { scroll: false });
  };

  const addCondition = (c: Condition) => {
    // Already resolved: no need to ask the API again for its slug.
    queryClient.setQueryData(["explore-condition", c.kind, c.slug], c);
    if (c.kind === "tool") update({ tools: [...filters.tools, c.slug] });
    else update({ categories: [...filters.categories, c.slug] });
  };

  const removeCondition = (c: Condition) => {
    if (c.kind === "tool") update({ tools: filters.tools.filter((s) => s !== c.slug) });
    else update({ categories: filters.categories.filter((s) => s !== c.slug) });
  };

  const toggleList = (key: ListKey) => {
    const on = filters.lists.includes(key);
    // At least one list stays selected.
    if (on && filters.lists.length === 1) return;
    update({ lists: on ? filters.lists.filter((l) => l !== key) : [...filters.lists, key] });
  };

  const clearAll = () => {
    setSearchInput("");
    update({ ...DEFAULT_FILTERS, sort: filters.sort });
  };

  return (
    <div className="container mx-auto max-w-6xl px-4 py-6">
      <div className="mb-6 flex items-center gap-3">
        <Layers className="h-7 w-7 text-primary" />
        <div>
          <h1 className="text-2xl font-bold">Explore stacks</h1>
          <p className="text-sm text-muted-foreground">Find GTM people by the tools they actually use</p>
        </div>
      </div>

      <div className="flex flex-col gap-6 md:flex-row">
        {/* Filters */}
        <aside className="w-full md:w-72 md:flex-shrink-0">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Filter className="h-4 w-4" />
                Filter by
              </h2>
              {hasActiveFilters(filters) && (
                <button type="button" onClick={clearAll} className="text-xs font-medium text-primary hover:underline">
                  Clear all
                </button>
              )}
            </div>

            <section className="space-y-3 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">Tools in stack</h2>
                <div role="group" aria-label="Match mode" className="flex rounded-md bg-muted p-0.5">
                  {(["all", "any"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      aria-pressed={filters.match === m}
                      onClick={() => update({ match: m })}
                      className={cn(
                        "rounded px-2.5 py-1 text-xs font-medium",
                        filters.match === m ? "bg-background shadow-sm" : "text-muted-foreground"
                      )}
                    >
                      {m === "all" ? "All" : "Any"}
                    </button>
                  ))}
                </div>
              </div>
              <p className="text-xs text-muted-foreground">{matchHint(filters.match)}</p>

              {conditions.length > 0 && (
                <ul className="space-y-1.5">
                  {conditions.map((c) => (
                    <li key={`${c.kind}:${c.slug}`} className="flex items-center gap-2">
                      {c.kind === "tool" ? (
                        <ToolLogo name={c.name} logoUrl={c.logo_url} size="sm" className="h-7 w-7" />
                      ) : (
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-muted">
                          <LayoutGrid className="h-3.5 w-3.5" />
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {c.kind === "tool" ? c.name : `Any ${c.name} tool`}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove ${c.name}`}
                        onClick={() => removeCondition(c)}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              <ConditionPicker
                pickedTools={filters.tools}
                pickedToolIds={toolIds}
                pickedCategories={filters.categories}
                disabled={conditionCount >= MAX_CONDITIONS}
                onPick={addCondition}
              />

              {LOOK_IN.length > 1 && (
                <div className="space-y-2 border-t pt-3">
                  <p className="text-xs font-semibold text-muted-foreground">Look in</p>
                  <div className="flex flex-wrap gap-1.5">
                    {LOOK_IN.map((o) => (
                      <Chip key={o.key} on={filters.lists.includes(o.key)} onClick={() => toggleList(o.key)}>
                        {o.label}
                      </Chip>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <Section title="Profile type">
              <div className="flex flex-wrap gap-1.5">
                {PROFILE_TYPE_OPTIONS.map((o) => (
                  <Chip key={o.value || "all"} on={filters.type === o.value} onClick={() => update({ type: o.value })}>
                    {o.label}
                  </Chip>
                ))}
              </div>
            </Section>

            <Section title="Stack size">
              <div className="flex flex-wrap gap-1.5">
                {SIZE_OPTIONS.map((o) => (
                  <Chip key={o.value || "any"} on={filters.size === o.value} onClick={() => update({ size: o.value })}>
                    {o.label}
                  </Chip>
                ))}
              </div>
            </Section>
          </div>
        </aside>

        {/* Results */}
        <div className="min-w-0 flex-1">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row">
            <form
              className="flex-1"
              onSubmit={(e) => {
                e.preventDefault();
                update({ q: searchInput.trim() });
              }}
            >
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  aria-label="Search people or tools"
                  placeholder="Search people or tools..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  className="pl-10"
                />
              </div>
            </form>
            <Select value={filters.sort} onValueChange={(v) => update({ sort: v as ExploreSort })}>
              <SelectTrigger className="w-full sm:w-48" aria-label="Sort by">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <p className="mb-4 text-sm text-muted-foreground">
            {data ? `${totalCount.toLocaleString()} ${totalCount === 1 ? "person" : "people"}` : " "}
          </p>

          {isError ? (
            <div className="rounded-lg border border-dashed py-12 text-center text-sm text-muted-foreground">
              Something went wrong. Try again in a moment.
            </div>
          ) : isLoading || pending ? (
            <LoadingGrid />
          ) : stacks.length > 0 ? (
            <div className={cn("transition-opacity", isPlaceholderData && "opacity-60")}>
              <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2 xl:grid-cols-3">
                {stacks.map((s) => (
                  <ExploreStackCard key={s.id} stack={s} />
                ))}
              </div>
              <Pagination
                currentPage={filters.page}
                totalPages={totalPages}
                totalCount={totalCount}
                onPageChange={(page) => update({ page })}
                itemName="people"
              />
            </div>
          ) : (
            <div className="rounded-lg border border-dashed px-6 py-12 text-center">
              <Layers className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
              <h3 className="mb-2 text-lg font-semibold">No one matches</h3>
              <p className="text-sm text-muted-foreground">
                {conditionCount > 1 && filters.match === "all"
                  ? 'Try "Any" instead of "All", or look in more stacks.'
                  : "Try fewer filters."}
              </p>
              {hasActiveFilters(filters) && (
                <button type="button" onClick={clearAll} className="mt-4 text-sm font-medium text-primary hover:underline">
                  Clear all filters
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
