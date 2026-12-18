import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";

// The page is a client component, so its metadata lives here.
export const metadata: Metadata = {
  title: "Settings | StackHub",
  robots: NOINDEX,
};

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
