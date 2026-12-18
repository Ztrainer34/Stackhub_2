import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import { notFound } from "next/navigation";

import PostCard from "@/components/post-card";
import { ToolLogo } from "@/components/tool-logo";
import { Button } from "@/components/ui/button";
import {
  alternativesHref,
  alternativesPageIndexable,
  getSimilarTools,
  type SimilarTool,
} from "@/lib/alternatives";
import { DEFAULT_OG_IMAGE } from "@/lib/og";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";
import { listPublishedPosts, type Post } from "@/lib/post";
import {
  NOINDEX,
  SITE_URL,
  alternativesPageDescription,
  alternativesPageTitle,
} from "@/lib/seo";
import { getTool, toolHref, type Tool } from "@/lib/tool";
import { createClient } from "@/utils/supabase/server";

// "Alternatives to {tool}": the tools sharing its subcategories (generated),
// the alternatives posts written about it, and the comparisons that include
// it. The posts are what a directory site cannot copy.

type PageData = {
  tool: Tool;
  similar: SimilarTool[];
  posts: Post[];
  postCount: number;
  comparisons: Post[];
};

const EMPTY = { posts: [] as Post[], total_count: 0 };

// One set of backend calls per request, shared by the metadata and the page.
const loadPage = cache(async (id: string): Promise<PageData> => {
  const tool = await getTool(await createClient(), id);
  // The page still works without its lists; only the tool itself is required.
  const [similar, posts, comparisons] = await Promise.all([
    getSimilarTools(tool.id).catch(() => [] as SimilarTool[]),
    listPublishedPosts({ type: "alternatives", subject: tool.id, sort: "stars", limit: 12, showcase: true }).catch(
      () => EMPTY,
    ),
    listPublishedPosts({ type: "comparison", tool: tool.id, sort: "stars", limit: 6, showcase: true }).catch(
      () => EMPTY,
    ),
  ]);
  return {
    tool,
    similar,
    posts: posts.posts,
    postCount: posts.total_count,
    comparisons: comparisons.posts,
  };
});

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  try {
    const { tool, similar, postCount } = await loadPage(id);
    const title = alternativesPageTitle(tool.name);
    const description = alternativesPageDescription(
      tool.name,
      similar.map((t) => t.name),
    );
    const url = alternativesHref(toolHref(tool));
    const indexable = alternativesPageIndexable({
      isHidden: !!tool.is_hidden,
      similarCount: similar.length,
      postCount,
    });
    return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: { title, description, url, images: [DEFAULT_OG_IMAGE] },
      ...(indexable ? {} : { robots: NOINDEX }),
    };
  } catch {
    return NOT_FOUND_METADATA;
  }
}

/** Tool names are user-written: "<" is escaped so one cannot end the script tag. */
function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function SimilarToolRow({ tool, rank }: { tool: SimilarTool; rank: number }) {
  const href = toolHref(tool);
  return (
    <li className="flex items-start gap-4 py-4">
      <span className="w-6 shrink-0 pt-1 text-right text-sm tabular-nums text-muted-foreground">{rank}</span>
      <Link href={href} className="shrink-0" aria-hidden tabIndex={-1}>
        <ToolLogo name={tool.name} logoUrl={tool.logo_url} size="md" />
      </Link>
      <div className="min-w-0 flex-1">
        <Link href={href} className="font-medium hover:underline">
          {tool.name}
        </Link>
        {tool.description && (
          <p className="mt-0.5 line-clamp-2 text-sm text-muted-foreground">{tool.description}</p>
        )}
        <p className="mt-1 text-xs text-muted-foreground">
          {tool.playbook_count > 0 ? (
            <Link href={`/playbooks?tool=${tool.id}`} className="hover:underline">
              {plural(tool.playbook_count, "playbook", "playbooks")}
            </Link>
          ) : (
            "No playbook yet"
          )}
          {" · "}
          {tool.stack_count > 0 ? `in ${plural(tool.stack_count, "stack", "stacks")}` : "in no stack yet"}
        </p>
      </div>
    </li>
  );
}

function PostGrid({ posts }: { posts: Post[] }) {
  return (
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      {posts.map((post) => (
        <Link key={post.id} href={`/${post.author_username}/${post.slug}`}>
          <PostCard post={post} className="h-full" />
        </Link>
      ))}
    </div>
  );
}

export default async function ToolAlternativesPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let data: PageData;
  try {
    data = await loadPage(id);
  } catch {
    notFound();
  }
  const { tool, similar, posts, postCount, comparisons } = data;
  const toolPath = toolHref(tool);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Alternatives to ${tool.name}`,
    numberOfItems: similar.length,
    itemListElement: similar.map((t, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: t.name,
      url: `${SITE_URL}${toolHref(t)}`,
    })),
  };

  return (
    <div className="container mx-auto max-w-4xl px-4 py-8">
      {similar.length > 0 && (
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(jsonLd) }} />
      )}

      <nav aria-label="Breadcrumb" className="flex flex-wrap gap-2 text-sm text-muted-foreground">
        <Link href="/tools" className="hover:underline">
          Tools
        </Link>
        <span aria-hidden="true">/</span>
        <Link href={toolPath} className="hover:underline">
          {tool.name}
        </Link>
        <span aria-hidden="true">/</span>
        <span className="text-foreground">Alternatives</span>
      </nav>

      <header className="mt-6 flex items-center gap-4">
        <ToolLogo name={tool.name} logoUrl={tool.logo_url} size="lg" />
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Alternatives to {tool.name}</h1>
          <p className="mt-1 text-muted-foreground">
            Tools that do the same job, ranked by how many StackHub members run them, and the
            alternatives our community has written up.
          </p>
        </div>
      </header>

      <section className="mt-10" aria-labelledby="similar-tools">
        <h2 id="similar-tools" className="text-xl font-semibold">
          Similar tools
        </h2>
        {similar.length > 0 ? (
          <ol className="mt-2 divide-y">
            {similar.map((t, i) => (
              <SimilarToolRow key={t.id} tool={t} rank={i + 1} />
            ))}
          </ol>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">
            No similar tool on StackHub yet.
          </p>
        )}
      </section>

      <section className="mt-10 space-y-4" aria-labelledby="community-alternatives">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="community-alternatives" className="text-xl font-semibold">
            Written by the community{postCount > 0 ? ` (${postCount})` : ""}
          </h2>
          <Button asChild size="sm" variant="outline">
            <Link href="/new">Write an alternative</Link>
          </Button>
        </div>
        {posts.length > 0 ? (
          <PostGrid posts={posts} />
        ) : (
          <div className="rounded-lg border border-dashed p-6 text-sm text-muted-foreground">
            Nobody has written up alternatives to {tool.name} yet.{" "}
            <Link href="/new" className="font-medium text-foreground underline">
              Write the first one
            </Link>
          </div>
        )}
      </section>

      {comparisons.length > 0 && (
        <section className="mt-10 space-y-4" aria-labelledby="comparisons">
          <h2 id="comparisons" className="text-xl font-semibold">
            {tool.name} compared
          </h2>
          <PostGrid posts={comparisons} />
        </section>
      )}

      <p className="mt-10 text-sm">
        <Link href={toolPath} className="font-medium hover:underline">
          Back to {tool.name}
        </Link>
      </p>
    </div>
  );
}
