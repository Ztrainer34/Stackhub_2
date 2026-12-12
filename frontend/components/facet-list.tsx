"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export interface FacetItem {
  id: string;
  label: string;
  count: number;
}

/** How many rows a facet shows until the visitor asks for more. */
export const COLLAPSED_FACET_ROWS = 4;

/**
 * The rows to draw. Collapsed: the first `limit` (the list arrives sorted by
 * count), except that the selected item is always shown, first, so an active
 * filter never disappears. Expanded: everything that matches the search.
 */
export function visibleFacets<T extends FacetItem>(
  items: T[],
  options: {
    selectedId?: string;
    expanded: boolean;
    search?: string;
    limit?: number;
  }
): T[] {
  const { selectedId, expanded, search = "", limit = COLLAPSED_FACET_ROWS } = options;

  if (expanded) {
    const needle = search.trim().toLowerCase();
    return needle
      ? items.filter((item) => item.label.toLowerCase().includes(needle))
      : items;
  }

  const selected = items.find((item) => item.id === selectedId);
  if (!selected) return items.slice(0, limit);

  const others = items.filter((item) => item.id !== selected.id);
  return [selected, ...others.slice(0, Math.max(limit - 1, 0))];
}

interface FacetListProps<T extends FacetItem> {
  items: T[];
  /** The selected item's id; "" = none. */
  selectedId: string;
  /** Called with the item's id, or "" to clear the selection. */
  onSelect: (id: string) => void;
  /** Placeholder of the search box, shown while expanded. */
  searchPlaceholder: string;
  emptyText: string;
  /** Something drawn before the label, such as a tool logo. */
  renderLeading?: (item: T) => ReactNode;
  limit?: number;
}

/**
 * A filter list of the /playbooks sidebar: a few rows by default, a toggle for
 * the rest, and a search box once it is open.
 */
export function FacetList<T extends FacetItem>({
  items,
  selectedId,
  onSelect,
  searchPlaceholder,
  emptyText,
  renderLeading,
  limit = COLLAPSED_FACET_ROWS,
}: FacetListProps<T>) {
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");

  const rows = visibleFacets(items, { selectedId, expanded, search, limit });
  const canExpand = items.length > limit;

  return (
    <div className="border rounded-lg overflow-hidden">
      {expanded && (
        <div className="p-2 border-b">
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input
              placeholder={searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-7 h-8 text-sm"
            />
          </div>
        </div>
      )}
      <div className={cn("divide-y", expanded && "max-h-[320px] overflow-y-auto")}>
        {rows.length === 0 ? (
          <p className="px-3 py-3 text-xs text-muted-foreground">{emptyText}</p>
        ) : (
          rows.map((item) => {
            const active = selectedId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => onSelect(active ? "" : item.id)}
                className={cn(
                  "w-full flex items-center gap-2 px-3 py-2 text-sm transition-colors",
                  active
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                )}
              >
                {renderLeading?.(item)}
                <span className="flex-1 text-left truncate">{item.label}</span>
                <Badge variant="secondary" className="text-xs">
                  {item.count}
                </Badge>
              </button>
            );
          })
        )}
      </div>
      {canExpand && (
        <button
          type="button"
          onClick={() => {
            setExpanded((open) => !open);
            setSearch("");
          }}
          className="w-full flex items-center justify-center gap-1 px-3 py-2 text-xs text-muted-foreground border-t hover:bg-muted/60 hover:text-foreground transition-colors"
        >
          {expanded ? (
            <>
              Show less <ChevronUp className="w-3.5 h-3.5" />
            </>
          ) : (
            <>
              Show {items.length - limit} more <ChevronDown className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      )}
    </div>
  );
}
