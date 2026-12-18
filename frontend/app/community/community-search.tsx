"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { UserAvatar } from "@/components/user-avatar";
import { FollowButton } from "@/components/follow-button";
import Link from "next/link";
import { useSearch } from "@/lib/queries/use-search";
import type { User } from "@/lib/user";

/**
 * Results of "Search people by name" on /community, shown in place of the
 * recommendations while a search is typed.
 */
export function UserSearchResults({
  query,
  currentUserId,
}: {
  query: string;
  currentUserId?: string;
}) {
  const { data, isLoading, error } = useSearch(query, "profile", 1);

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-48 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <p className="text-muted-foreground text-center py-12">
        Could not search people.
      </p>
    );
  }

  const users = (data?.data ?? []) as User[];

  if (users.length === 0) {
    return (
      <p className="text-muted-foreground text-center py-12">
        No people found for &ldquo;{query}&rdquo;.
      </p>
    );
  }

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:gap-4 lg:grid-cols-4">
      {users.map((user) => (
        <SearchUserCard
          key={user.id}
          user={user}
          isSelf={currentUserId === user.id}
        />
      ))}
    </div>
  );
}

function SearchUserCard({ user, isSelf }: { user: User; isSelf: boolean }) {
  return (
    <Card className="border border-border/50 h-full">
      <CardContent className="p-6 text-center h-full">
        <div className="flex flex-col items-center h-full">
          <UserAvatar user={user} size="lg" />

          <div className="space-y-2 mt-4 flex-1">
            <Link
              href={`/${user.username}`}
              className="font-semibold text-foreground hover:underline block"
            >
              {user.display_name || user.username}
            </Link>
            <p className="text-sm text-muted-foreground">@{user.username}</p>
          </div>

          {!isSelf && (
            <div className="mt-4 w-full">
              <FollowButton
                userId={user.id}
                variant="outline"
                followingVariant="default"
                showIcon={false}
                className="w-full"
              />
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
