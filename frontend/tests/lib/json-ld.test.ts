import { describe, expect, it } from "vitest";
import { breadcrumbJsonLd, homeJsonLd, jsonLdString, postJsonLd, toolJsonLd } from "@/lib/json-ld";

describe("jsonLdString", () => {
  it("cannot be closed early by a user-written </script>", () => {
    const out = jsonLdString({ name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script>");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });
});

describe("homeJsonLd", () => {
  it("describes the organization and the site search", () => {
    const graph = homeJsonLd()["@graph"];
    expect(graph.map((n) => n["@type"])).toEqual(["Organization", "WebSite"]);
    expect(JSON.stringify(graph[1])).toContain("https://stackhub.me/search?q={search_term_string}");
  });
});

describe("breadcrumbJsonLd", () => {
  it("numbers the crumbs and makes their URLs absolute", () => {
    const list = breadcrumbJsonLd([
      { name: "Home", path: "/" },
      { name: "Tools", path: "/tools" },
    ]).itemListElement;
    expect(list.map((c) => c.position)).toEqual([1, 2]);
    expect(list[1].item).toBe("https://stackhub.me/tools");
  });
});

describe("toolJsonLd", () => {
  const tool = { id: "abc", name: "6Sense", logo_url: "https://cdn.example.com/l.png", categories: [{ name: "Intent" }] };

  it("puts the tool under `about`, never as the page's own type", () => {
    const [page] = toolJsonLd(tool, "desc")["@graph"] as Record<string, any>[];
    expect(page["@type"]).toBe("WebPage");
    expect(page.about).toMatchObject({ "@type": "SoftwareApplication", name: "6Sense", applicationCategory: "Intent" });
    expect(page.url).toBe("https://stackhub.me/tool/6sense");
  });

  it("leaves out a logo that is not an absolute URL", () => {
    const [page] = toolJsonLd({ ...tool, logo_url: "/x.png" }, "d")["@graph"] as Record<string, any>[];
    expect(page.about.image).toBeUndefined();
  });
});

describe("postJsonLd", () => {
  const post = { name: "My playbook", created_at: "2026-01-01", updated_at: "2026-03-01", last_publish: "2026-02-01" };

  it("dates the article from its publish and names the author", () => {
    const [article] = postJsonLd(post, { username: "bob", display_name: "Bob B" }, "d", "/bob/my-playbook")["@graph"] as Record<string, any>[];
    expect(article["@type"]).toBe("Article");
    expect(article.datePublished).toBe("2026-02-01");
    expect(article.dateModified).toBe("2026-03-01");
    expect(article.author).toEqual({ "@type": "Person", name: "Bob B", url: "https://stackhub.me/bob" });
  });

  it("falls back to the creation date when never published", () => {
    const [article] = postJsonLd({ ...post, last_publish: "" }, { username: "bob" }, "d", "/bob/p")["@graph"] as Record<string, any>[];
    expect(article.datePublished).toBe("2026-01-01");
  });
});
