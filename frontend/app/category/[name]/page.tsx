import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
import { permanentRedirect } from "next/navigation";
import { getCategoryTree } from "@/lib/rankings/queries";
import { categoryHref, findCategory, findSubcategory, subcategoryHref } from "@/lib/rankings/ranking";

import { Category, categoryRedirect, getCategoryBySlug } from "@/lib/category";
import { CategoryPage } from "./category-page";

/** The ranking page of a category, or null when the rankings do not list it. */
async function rankingPath(category: Category): Promise<string | null> {
  const tree = await getCategoryTree();
  if (category.parent_slug) {
    const found = findSubcategory(tree, category.parent_slug, category.slug);
    return found ? subcategoryHref(found.category, found.sub) : null;
  }
  const found = findCategory(tree, category.slug);
  return found ? categoryHref(found) : null;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  const category = await getCategoryBySlug(decodeURIComponent(name)).catch(() => null);
  if (!category) return {};
  if (category.is_retired) return { robots: NOINDEX };
  return {
    title: `${category.name} tools for GTMs | StackHub`,
    description: `Browse ${category.name} tools, with the playbooks and real stacks that use them.`,
    // The ranking of the same category is the stronger page for the same
    // searches, so this one points search engines there, when it exists.
    ...(await rankingPath(category)
      .then((path) => (path ? { alternates: { canonical: path } } : {}))
      .catch(() => ({}))),
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = await params;
  const slug = decodeURIComponent(name);

  // A failed lookup is not a reason to fail the page: the client component
  // fetches again and shows its own error.
  let category: Category | null = null;
  try {
    category = await getCategoryBySlug(slug);
  } catch {
    category = null;
  }

  // A retired category moves for good to its replacement (or /tools), so search
  // engines move its ranking there too. Permanent (308, which search engines
  // treat as a 301): browsers remember it, so a wrong mapping needs fixing fast.
  const target = category ? categoryRedirect(category) : null;
  if (target) permanentRedirect(target);

  return <CategoryPage categorySlug={slug} />;
}
