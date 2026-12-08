import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { NOINDEX } from "@/lib/seo";
import { getUserFromUsername } from "@/lib/user";
import ProfileLayoutWrapper from "../profile-layout-wrapper";
import FollowList from "../follow-list";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  return { title: `${username}'s team | StackHub`, robots: NOINDEX };
}

/**
 * A company page's team: the accepted members, in the followers list's layout.
 * Only company pages have one; a person's /team is a 404.
 */
export default async function TeamPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const user = await getUserFromUsername(username).catch(() => null);
  if (!user || user.account_type !== "company") {
    notFound();
  }

  return (
    <ProfileLayoutWrapper username={username}>
      <h2 className="mb-6 border-b pb-3 text-sm font-medium">Team</h2>
      <FollowList username={username} kind="team" />
    </ProfileLayoutWrapper>
  );
}
