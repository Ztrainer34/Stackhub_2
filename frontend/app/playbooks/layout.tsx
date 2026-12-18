import type { Metadata } from "next";

// The page is a client component, so its metadata lives here.
export const metadata: Metadata = {
  title: "GTM playbooks from the people who run them | StackHub",
  description:
    "Step-by-step playbooks for outbound, CRM, automation and AI, written by the GTM pros who built them.",
  alternates: { canonical: "/playbooks" },
};

export default function PlaybooksLayout({ children }: { children: React.ReactNode }) {
  return children;
}
