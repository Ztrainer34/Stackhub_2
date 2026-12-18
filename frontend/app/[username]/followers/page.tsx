import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
import ProfileLayoutWrapper from "../profile-layout-wrapper";
import ConnectionsTabs from "../connections-tabs";
import FollowList from "../follow-list";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  return { title: `${username}'s followers | StackHub`, robots: NOINDEX };
}

export default async function FollowersPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;

  return (
    <ProfileLayoutWrapper username={username}>
      <ConnectionsTabs username={username} active="followers">
        <FollowList username={username} kind="followers" />
      </ConnectionsTabs>
    </ProfileLayoutWrapper>
  );
}
