import type { Metadata } from "next";
import { Suspense } from "react";
import { getUserFromUsername } from "@/lib/user";
import { DEFAULT_OG_IMAGE } from "@/lib/og";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";
import { profileDescription, profileName, profileTitle } from "@/lib/seo";
import ProfileContent from "./profile-content";
import ProfileLayoutWrapper from "./profile-layout-wrapper";
import { ClaimAccountDialog } from "@/components/claim-account-dialog";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string }>;
}): Promise<Metadata> {
  const { username } = await params;
  try {
    const user = await getUserFromUsername(username);
    const title = profileTitle(profileName(user));
    const description = profileDescription(user);
    // Every tab (?tab=...) is the same profile.
    const url = `/${user.username}`;
    return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: { title, description, url, type: "profile", images: [DEFAULT_OG_IMAGE] },
    };
  } catch {
    return NOT_FOUND_METADATA;
  }
}

export default async function UserPage({
  params,
  searchParams,
}: {
  params: Promise<{ username: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const { username } = await params;
  const { tab } = await searchParams;
  // Overview is hidden until there is enough data to fill it: Stack is the
  // default, and old ?tab=overview links land there too.
  const activeTab = !tab || tab === "overview" ? "stack" : tab;

  return (
    <ProfileLayoutWrapper username={username}>
      {/* useSearchParams needs a Suspense boundary in the App Router. */}
      <Suspense fallback={null}>
        <ClaimAccountDialog username={username} />
      </Suspense>
      <ProfileContent username={username} activeTab={activeTab} />
    </ProfileLayoutWrapper>
  );
}
