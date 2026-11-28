import type { Metadata } from "next";
import { Suspense } from "react";

import { ExploreStacks } from "@/components/stacks/explore-stacks";

export const metadata: Metadata = {
  title: "Explore GTM stacks: find people by the tools they use | StackHub",
  description:
    "Search real GTM tool stacks. Find people and companies who use the tools you care about, see their full stack and their playbooks.",
  // Filtered and paginated URLs all point at the base page.
  alternates: { canonical: "/stacks" },
};

export default function StacksPage() {
  return (
    // useSearchParams needs a Suspense boundary in the App Router.
    <Suspense fallback={null}>
      <ExploreStacks />
    </Suspense>
  );
}
