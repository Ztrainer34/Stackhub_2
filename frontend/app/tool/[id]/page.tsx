import type { Metadata } from "next";
import { cache } from "react";
import { Tool, getTool, toolHref } from "@/lib/tool";
import { DEFAULT_OG_IMAGE } from "@/lib/og";
import { NOINDEX, toolDescription, toolTitle } from "@/lib/seo";
import { createClient } from "@/utils/supabase/server";
import { JsonLd } from "@/components/json-ld";
import { toolJsonLd } from "@/lib/json-ld";
import { HydrationBoundary, QueryClient, dehydrate } from "@tanstack/react-query";
import { notFound } from "next/navigation";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";
import { ToolActions } from "@/components/tool-actions";
import { ClaimPageCta } from "./claim-page-cta";
import { ToolPageAbout } from "./tool-page-about";
import { ToolPageAffiliate } from "./tool-page-affiliate";
import { ToolPageCategories } from "./tool-page-categories";
import { ToolPageHighlights } from "./tool-page-highlights";
import { ToolPageLogo } from "./tool-page-logo";
import { ToolPagePlaybooks } from "./tool-page-playbooks";
import { ToolPageStacks } from "./tool-page-stacks";
import { ToolPageTitle } from "./tool-page-title";
import { ToolPageVendor } from "./tool-page-vendor";

// One backend call per request, shared by the metadata and the page.
const loadTool = cache(async (id: string) => getTool(await createClient(), id));

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const tool = await loadTool(id);
    const title = toolTitle(tool.name);
    const description = toolDescription(tool);
    // Old links by UUID or a stale slug all point to the name's slug.
    const url = toolHref(tool);
    return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: { title, description, url, images: [DEFAULT_OG_IMAGE] },
      // A hidden tool keeps its page for old links, but leaves search engines.
      ...(tool.is_hidden ? { robots: NOINDEX } : {}),
    };
  } catch {
    return NOT_FOUND_METADATA;
  }
}

export default async function ToolPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const queryClient = new QueryClient();

  let tool: Tool;
  try {
    // Prefetch the tool data into React Query cache
    tool = await queryClient.fetchQuery({
      queryKey: ["tool", id],
      queryFn: () => loadTool(id),
    });
  } catch {
    notFound();
  }

  // `id` here is the slug, but ToolActions (and the stack/watchlist/follow
  // mutations) key off the tool's UUID. Seed that key so they hydrate too.
  queryClient.setQueryData(["tool", tool.id], tool);

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      {/* A hidden tool leaves search engines: no structured data either. */}
      {!tool.is_hidden && <JsonLd data={toolJsonLd(tool, toolDescription(tool))} />}
      <div className="min-h-screen bg-background">
        <div className="container mx-auto px-4 py-8 max-w-6xl">
          {/* Header Section */}
          <div className="flex flex-col sm:flex-row items-start gap-6 mb-8">
            <ToolPageLogo tool={tool} />
            <ToolPageTitle tool={tool} />
            <ToolActions tool={tool} />
          </div>

          {/* Two numbers: active stacks and playbooks */}
          <ToolPageHighlights tool={tool} />

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            {/* Main Content */}
            <div className="lg:col-span-2 space-y-10">
              <ToolPageAbout tool={tool} />
              <ToolPagePlaybooks tool={tool} />
              <ToolPageStacks tool={tool} />
            </div>

            {/* Sidebar */}
            <div className="space-y-6">
              <ToolPageAffiliate tool={tool} />
              {/* Hidden once the page is claimed (owners see a note instead). */}
              <ClaimPageCta tool={tool} />
              {/* Company details, under the claim block. */}
              <ToolPageVendor tool={tool} />
              {/* Owner-only: where the owner edits the categories. */}
              <ToolPageCategories tool={tool} />
            </div>
          </div>
        </div>
      </div>
    </HydrationBoundary>
  );
}
