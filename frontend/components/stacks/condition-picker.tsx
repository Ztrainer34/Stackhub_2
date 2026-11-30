"use client";

import { useState } from "react";
import { LayoutGrid, Plus, Search } from "lucide-react";

import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ToolLogo } from "@/components/tool-logo";
import { useCategoryAutocomplete } from "@/lib/queries/use-category-autocomplete";
import { useToolSuggestions } from "@/lib/queries/use-explore-stacks";
import type { Condition } from "@/lib/stacks/api";
import { toolSlug } from "@/lib/tool";

const CATEGORIES_SHOWN = 5;

type Props = {
  /** Slugs already picked, left out of the suggestions. */
  pickedTools: string[];
  /** Ids of the picked tools: a URL slug need not match the name's slug. */
  pickedToolIds: string[];
  pickedCategories: string[];
  disabled?: boolean;
  onPick: (condition: Condition) => void;
};

/**
 * "Add tool": one search box that offers subcategories ("Any CRM tool") and
 * tools. A subcategory row matches any visible tool in it, so "Lusha AND any
 * CRM tool" can be searched. Parent categories are not offered: too broad to
 * mean "this tool or an equivalent".
 */
export function ConditionPicker({
  pickedTools,
  pickedToolIds,
  pickedCategories,
  disabled,
  onPick,
}: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const { data: tools, isFetching: toolsLoading } = useToolSuggestions(query);
  const { data: categories, isFetching: catsLoading } = useCategoryAutocomplete(query.trim());

  const toolRows = (tools ?? []).filter(
    (t) => !pickedTools.includes(toolSlug(t.name) || t.id) && !pickedToolIds.includes(t.id)
  );
  const catRows = (categories ?? [])
    .filter((c) => !pickedCategories.includes(c.slug))
    .slice(0, CATEGORIES_SHOWN);
  const typed = query.trim().length > 0;
  const loading = toolsLoading || catsLoading;

  const pick = (condition: Condition) => {
    onPick(condition);
    setQuery("");
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed px-3 py-2 text-sm font-medium transition-colors hover:bg-muted/60 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Plus className="h-4 w-4" />
          Add tool
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-2">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            autoFocus
            aria-label="Search tools or categories"
            placeholder="Search tools or categories..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="h-8 pl-7 text-sm"
          />
        </div>

        <div className="mt-2 max-h-72 overflow-y-auto">
          {!typed && (
            <p className="px-2 py-3 text-xs text-muted-foreground">
              Type a tool (e.g. HubSpot) or a category (e.g. CRM).
            </p>
          )}

          {typed && catRows.length > 0 && (
            <div className="mb-1">
              <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Any tool in a category
              </p>
              {catRows.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() =>
                    pick({ kind: "category", slug: c.slug, id: c.id, name: c.name, parent_name: c.parent_name })
                  }
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                >
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-muted">
                    <LayoutGrid className="h-3.5 w-3.5" />
                  </span>
                  <span className="flex-1 truncate">Any {c.name} tool</span>
                  {c.parent_name && (
                    <span className="truncate text-xs text-muted-foreground">{c.parent_name}</span>
                  )}
                </button>
              ))}
            </div>
          )}

          {typed && toolRows.length > 0 && (
            <div>
              <p className="px-2 pb-1 pt-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                Tools
              </p>
              {toolRows.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() =>
                    pick({ kind: "tool", slug: toolSlug(t.name) || t.id, id: t.id, name: t.name, logo_url: t.logo_url ?? "" })
                  }
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                >
                  <ToolLogo name={t.name} logoUrl={t.logo_url} size="sm" />
                  <span className="truncate">{t.name}</span>
                </button>
              ))}
            </div>
          )}

          {typed && !loading && toolRows.length === 0 && catRows.length === 0 && (
            <p className="px-2 py-3 text-xs text-muted-foreground">No tool or category matches.</p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
