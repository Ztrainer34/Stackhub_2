import Link from "next/link";

import { FollowButton } from "@/components/follow-button";
import { UserAvatar } from "@/components/user-avatar";
import { playbooksLabel, type CommunityToolPage } from "@/lib/community/api";

/** A company page in "Tool pages". Scrolls sideways on mobile, grid on desktop. */
export function ToolPageCard({ page }: { page: CommunityToolPage }) {
  const name = page.display_name || page.username;
  return (
    <article className="flex w-[248px] shrink-0 items-center gap-3 rounded-2xl border bg-card p-3.5 md:w-auto md:p-4">
      <Link href={`/${page.username}`} tabIndex={-1} aria-hidden="true">
        <UserAvatar
          user={{ username: page.username, avatar_url: page.avatar_url }}
          size="md"
          className="h-11 w-11 rounded-xl text-base font-semibold [&>span]:rounded-xl"
        />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          <Link href={`/${page.username}`} className="truncate font-semibold hover:underline">
            {name}
          </Link>
          <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-semibold text-foreground/80">
            Tool
          </span>
        </div>
        {page.post_count > 0 && (
          <span className="text-[13px] text-muted-foreground">
            {page.post_count} {playbooksLabel(page.post_count)}
          </span>
        )}
      </div>
      <FollowButton
        userId={page.id}
        initialFollowing={page.is_following}
        variant="outline"
        followingVariant="default"
        showIcon={false}
        className="h-9 shrink-0 px-3.5 text-[13px] font-semibold"
      />
    </article>
  );
}
