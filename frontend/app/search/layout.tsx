import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";

// The page is a client component, so its metadata lives here.
export const metadata: Metadata = {
  title: "Search | StackHub",
  robots: NOINDEX,
};

export default function SearchLayout({ children }: { children: React.ReactNode }) {
  return children;
}
