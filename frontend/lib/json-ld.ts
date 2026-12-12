import { SITE_URL, SITE_DESCRIPTION, profileName } from "@/lib/seo";
import { toolHref } from "@/lib/tool";

// Structured data (schema.org JSON-LD) for search engines and AI answers.
// Pure builders: the page passes what it already loaded, nothing is fetched here.

const CONTEXT = "https://schema.org";

/**
 * Names and titles are written by users: a "</script>" in one must not end the
 * script tag, so "<" is escaped inside the JSON.
 */
export function jsonLdString(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

const abs = (path: string) => (path.startsWith("http") ? path : `${SITE_URL}${path}`);

const ORGANIZATION_ID = `${SITE_URL}/#organization`;

/** The publisher, referenced by id from the other nodes. */
const PUBLISHER = { "@type": "Organization", "@id": ORGANIZATION_ID, name: "StackHub", url: SITE_URL };

/** Home page: who StackHub is, and the site's search. */
export function homeJsonLd() {
  return {
    "@context": CONTEXT,
    "@graph": [
      { ...PUBLISHER, logo: `${SITE_URL}/logo.svg`, description: SITE_DESCRIPTION },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: "StackHub",
        url: SITE_URL,
        publisher: { "@id": ORGANIZATION_ID },
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${SITE_URL}/search?q={search_term_string}` },
          "query-input": "required name=search_term_string",
        },
      },
    ],
  };
}

export type Crumb = { name: string; path: string };

/** The trail to a page, last crumb being the page itself. */
export function breadcrumbJsonLd(crumbs: Crumb[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: abs(c.path),
    })),
  };
}

/**
 * A tool page. The tool sits under `about` rather than being the page's own
 * type: a top-level SoftwareApplication asks Google for ratings or prices we
 * do not have, and Search Console would report it as invalid.
 */
export function toolJsonLd(
  tool: { id: string; name: string; logo_url?: string | null; categories?: { name: string }[] },
  description: string,
) {
  const url = abs(toolHref(tool));
  const category = tool.categories?.[0]?.name;
  return {
    "@context": CONTEXT,
    "@graph": [
      {
        "@type": "WebPage",
        "@id": url,
        url,
        name: `${tool.name} playbooks and real stacks`,
        description,
        isPartOf: { "@id": `${SITE_URL}/#website` },
        about: {
          "@type": "SoftwareApplication",
          name: tool.name,
          ...(category ? { applicationCategory: category } : {}),
          ...(tool.logo_url?.startsWith("http") ? { image: tool.logo_url } : {}),
        },
      },
      breadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "Tools", path: "/tools" },
        { name: tool.name, path: toolHref(tool) },
      ]),
    ],
  };
}

/** A playbook, comparison or alternatives post. */
export function postJsonLd(
  post: {
    name: string;
    created_at: string;
    updated_at: string;
    last_publish?: string | null;
  },
  author: { username: string; display_name?: string },
  description: string,
  path: string,
) {
  const url = abs(path);
  const authorName = profileName(author);
  return {
    "@context": CONTEXT,
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: post.name,
        description,
        url,
        mainEntityOfPage: url,
        image: `${SITE_URL}/og.png`,
        datePublished: post.last_publish || post.created_at,
        dateModified: post.updated_at,
        author: { "@type": "Person", name: authorName, url: abs(`/${author.username}`) },
        publisher: { "@id": ORGANIZATION_ID },
      },
      breadcrumbJsonLd([
        { name: "Home", path: "/" },
        { name: "Playbooks", path: "/playbooks" },
        { name: post.name, path },
      ]),
    ],
  };
}
