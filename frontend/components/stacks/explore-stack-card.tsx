import Link from "next/link";
import { BookOpen } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { ToolLogo } from "@/components/tool-logo";
import { UserAvatar } from "@/components/user-avatar";
import { formatUpdatedDate } from "@/lib/format-updated-date";
import type { ExploreStack } from "@/lib/stacks/api";
import { EXPLORE_LOGOS_SHOWN } from "@/lib/stacks/config";
import { LIST_LABELS } from "@/lib/stacks/filters";
import { cn } from "@/lib/utils";

/**
 * One person (or company page) in the results. Shows the list that matched
 * ("Matches in Old stack"), its tools with the matching ones first and ringed,
 * then playbooks and the last update of the active stack.
 */
export function ExploreStackCard({ stack }: { stack: ExploreStack }) {
  const shown = stack.tools.slice(0, EXPLORE_LOGOS_SHOWN);
  const extra = stack.shown_count - shown.length;
  const updated = formatUpdatedDate(stack.updated_at);

  return (
    <Link
      href={`/${stack.username}`}
      className="flex h-full flex-col gap-3 rounded-lg border bg-card p-4 shadow-sm transition-shadow hover:shadow-md"
    >
      <div className="flex min-w-0 items-start gap-3">
        <UserAvatar user={{ username: stack.username, avatar_url: stack.avatar_url }} size="md" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="truncate font-semibold">{stack.display_name || stack.username}</p>
            {stack.is_company && (
              <Badge variant="secondary" className="text-[11px]">
                Company page
              </Badge>
            )}
          </div>
          {stack.bio && <p className="line-clamp-2 text-sm text-muted-foreground">{stack.bio}</p>}
        </div>
      </div>

      {stack.matched_lists.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-muted-foreground">Matches in</span>
          {stack.matched_lists.map((l) => (
            <span key={l} className="rounded-md bg-blue-50 px-2 py-0.5 font-semibold text-blue-900">
              {LIST_LABELS[l]}
            </span>
          ))}
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-xs text-muted-foreground">
          {LIST_LABELS[stack.shown_list]} · {stack.shown_count}{" "}
          {stack.shown_count === 1 ? "tool" : "tools"}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {shown.map((t) => (
            <span key={t.id} title={t.name}>
              <ToolLogo
                name={t.name}
                logoUrl={t.logo_url}
                size="sm"
                className={cn(
                  "h-7 w-7",
                  t.hit && "ring-2 ring-foreground ring-offset-2 ring-offset-background"
                )}
              />
            </span>
          ))}
          {extra > 0 && (
            <span className="rounded-full bg-muted px-2 py-1 text-xs font-semibold text-muted-foreground">
              +{extra}
            </span>
          )}
        </div>
      </div>

      <div className="mt-auto flex items-center justify-between border-t pt-2.5 text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <BookOpen className="h-3.5 w-3.5" />
          {stack.post_count} {stack.post_count === 1 ? "playbook" : "playbooks"}
        </span>
        {updated && <span>Updated {updated}</span>}
      </div>
    </Link>
  );
}
