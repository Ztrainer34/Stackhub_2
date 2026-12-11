import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getServerAuthState } from "@/lib/auth-server";
import CommunityView from "./community-view";

// Signed-in only, so search engines never see it: the text is for the tab and
// shared links.
export const metadata: Metadata = {
  title: "GTM pros and their tool stacks | StackHub",
  description: "Find GTM and marketing pros to follow and see what's in their stack.",
};

export default async function CommunityPage() {
  const authState = await getServerAuthState();

  if (authState.status !== "authenticated") {
    redirect(authState.status === "unauthenticated" ? "/login" : "/");
  }

  return <CommunityView currentUserId={authState.user.id} />;
}
