import type { Metadata } from "next";

// The page is a client component, so its metadata lives here.
export const metadata: Metadata = {
  title: "GTM tool categories | StackHub",
  description:
    "Every GTM tool category on StackHub, from outbound and enrichment to CRM and AI.",
  alternates: { canonical: "/categories" },
};

export default function CategoriesLayout({ children }: { children: React.ReactNode }) {
  return children;
}
