import type { Metadata } from "next";
import { listTools } from "@/lib/tool";

// The page is a client component, so its metadata lives here.
export async function generateMetadata(): Promise<Metadata> {
  // The count is a nice-to-have: without it the description still reads well.
  const total = await listTools({ limit: 1 })
    .then((r) => r.total_count)
    .catch(() => 0);
  const description =
    total > 0
      ? `Browse ${total} GTM and marketing tools, with the playbooks and real stacks that use each one.`
      : "Browse GTM and marketing tools, with the playbooks and real stacks that use each one.";
  return {
    title: "All GTM and marketing tools | StackHub",
    description,
    alternates: { canonical: "/tools" },
  };
}

export default function ToolsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
