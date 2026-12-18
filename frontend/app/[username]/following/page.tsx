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
  return { title: `People ${username} follows | StackHub`, robots: NOINDEX };
}

export default async function FollowingPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;

  return (
    <ProfileLayoutWrapper username={username}>
      <ConnectionsTabs username={username} active="following">
        <FollowList username={username} kind="following" />
      </ConnectionsTabs>
    </ProfileLayoutWrapper>
  );
}
