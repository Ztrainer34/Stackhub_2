import Link from "next/link";

import { FollowButton } from "@/components/follow-button";
import { ToolLogo } from "@/components/tool-logo";
import { UserAvatar } from "@/components/user-avatar";
import { cardTools, playbooksLabel, type CommunityPerson } from "@/lib/community/api";

/**
 * One person in "People you may be interested in": who they are, the tools
 * they share with the viewer (or their top tools), their latest playbook if
 * they have one, then stack size and playbook count. The footer is pinned to
 * the bottom so cards in a row line up whatever they hold.
 */
export function PersonCard({ person }: { person: CommunityPerson }) {
  const name = person.display_name || person.username;
  const tools = cardTools(person);
  const latest = person.post_count > 0 ? person.latest_post : null;

  return (
    <article className="flex h-full w-full flex-col gap-4 rounded-2xl border bg-card p-4 md:p-5">
      <div className="flex items-center gap-3">
        <Link href={`/${person.username}`} tabIndex={-1} aria-hidden="true">
          <UserAvatar
            user={{ username: person.username, avatar_url: person.avatar_url }}
            size="md"
            className="h-12 w-12 text-lg"
          />
        </Link>
        <div className="flex min-w-0 flex-1 flex-col">
          <Link href={`/${person.username}`} className="truncate font-semibold hover:underline">
            {name}
          </Link>
          <span className="truncate text-[13px] text-muted-foreground">@{person.username}</span>
        </div>
        <FollowButton
          userId={person.id}
          variant="outline"
          followingVariant="default"
          showIcon={false}
          className="h-9 shrink-0 px-3.5 text-[13px] font-semibold"
        />
      </div>

      {tools && (
        <div className="flex flex-col gap-2">
          <span className="text-[13px] font-medium">{tools.label}</span>
          <div className="flex flex-wrap gap-1.5">
            {tools.tools.map((t) => (
              <span
                key={t.id}
                className="inline-flex items-center gap-1.5 rounded-lg border py-1 pl-1 pr-2 text-[13px] text-foreground/80"
              >
                <ToolLogo name={t.name} logoUrl={t.logo_url} size="sm" className="h-[18px] w-[18px] rounded text-[9px]" />
                {t.name}
              </span>
            ))}
            {tools.extra > 0 && (
              <span className="inline-flex items-center rounded-lg bg-muted px-2 py-1 text-[13px] text-muted-foreground">
                +{tools.extra}
              </span>
            )}
          </div>
        </div>
      )}

      {latest && (
        <Link
          href={`/${person.username}/${latest.slug}`}
          className="flex flex-col gap-1 rounded-xl bg-muted/50 px-3.5 py-3 transition-colors hover:bg-muted"
        >
          <span className="text-xs text-muted-foreground">Latest playbook</span>
          <span className="line-clamp-2 text-sm font-medium leading-snug">{latest.name}</span>
        </Link>
      )}

      <div className="mt-auto flex gap-4 border-t pt-3 text-[13px] text-muted-foreground">
        <span>
          <strong className="font-semibold text-foreground">{person.tool_count}</strong> tools in stack
        </span>
        {person.post_count > 0 && (
          <span>
            <strong className="font-semibold text-foreground">{person.post_count}</strong>{" "}
            {playbooksLabel(person.post_count)}
          </span>
        )}
      </div>
    </article>
  );
}
