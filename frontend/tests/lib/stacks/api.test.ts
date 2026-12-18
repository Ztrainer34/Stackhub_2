import { describe, it, expect, vi, beforeEach } from "vitest";

// Only the network is replaced. apiPath is left real, so the encoding cases
// check the path that would actually go out.
vi.mock("@/lib/api", () => ({ fetchApi: vi.fn() }));

import { fetchApi } from "@/lib/api";
import { exploreStacks, resolveCategorySlug, resolveToolSlug, suggestTools } from "@/lib/stacks/api";

const fetchMock = vi.mocked(fetchApi);

function respond(body: unknown, status = 200) {
  fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
}

const calledPath = () => fetchMock.mock.calls[0][0];

beforeEach(() => {
  fetchMock.mockReset();
});

describe("resolveToolSlug", () => {
  const clay = { id: "id-clay", name: "Clay", logo_url: "https://img.test/clay.png" };

  it("asks for GET /tool/<slug>", async () => {
    respond(clay);
    await resolveToolSlug("clay");

    expect(calledPath()).toBe("/tool/clay");
    expect(fetchMock.mock.calls[0][1]?.method ?? "GET").toBe("GET");
  });

  it("returns the tool as a condition", async () => {
    respond(clay);

    expect(await resolveToolSlug("clay")).toEqual({
      kind: "tool",
      slug: "clay",
      id: "id-clay",
      name: "Clay",
      logo_url: "https://img.test/clay.png",
    });
  });

  it("gives an empty logo_url when the API gives null", async () => {
    respond({ ...clay, logo_url: null });

    expect((await resolveToolSlug("clay"))?.logo_url).toBe("");
  });

  it("returns null when the response is not ok", async () => {
    respond({ error: "not found" }, 404);

    expect(await resolveToolSlug("ghost")).toBeNull();
  });

  // The slug comes from the address bar. Unencoded, it could point the request
  // at a different endpoint.
  it("keeps a slug with / and ? inside its path segment", async () => {
    respond(clay);
    await resolveToolSlug("a/b?c");

    expect(calledPath()).toBe("/tool/a%2Fb%3Fc");
  });
});

describe("resolveCategorySlug", () => {
  const crm = { id: 12, name: "CRM", slug: "crm", parent_name: "Sales", parent_slug: "sales" };

  it("asks for GET /category/<slug>", async () => {
    respond(crm);
    await resolveCategorySlug("crm");

    expect(calledPath()).toBe("/category/crm");
    expect(fetchMock.mock.calls[0][1]?.method ?? "GET").toBe("GET");
  });

  it("returns a subcategory as a condition, with its parent's name", async () => {
    respond(crm);

    expect(await resolveCategorySlug("crm")).toEqual({
      kind: "category",
      slug: "crm",
      id: 12,
      name: "CRM",
      parent_name: "Sales",
    });
  });

  it("returns null when the response is not ok", async () => {
    respond({ error: "not found" }, 404);

    expect(await resolveCategorySlug("ghost")).toBeNull();
  });

  // The status decides, even if the body would pass for a subcategory.
  it("returns null for a not-ok response with a valid-looking body", async () => {
    respond(crm, 500);

    expect(await resolveCategorySlug("crm")).toBeNull();
  });

  // The address bar may differ from the stored slug; the stored one wins.
  it("takes the slug from the response, not from the request", async () => {
    respond({ ...crm, slug: "crm-software" });

    expect((await resolveCategorySlug("CRM"))?.slug).toBe("crm-software");
  });

  it("returns null for a retired category", async () => {
    respond({ ...crm, is_retired: true });

    expect(await resolveCategorySlug("crm")).toBeNull();
  });

  // The search matches subcategories only, so a parent would silently match
  // nothing.
  it("returns null for a parent category (no parent_slug)", async () => {
    respond({ id: 1, name: "Sales", slug: "sales" });

    expect(await resolveCategorySlug("sales")).toBeNull();
  });

  it("keeps a slug with / and ? inside its path segment", async () => {
    respond(crm);
    await resolveCategorySlug("a/b?c");

    expect(calledPath()).toBe("/category/a%2Fb%3Fc");
  });
});

describe("exploreStacks", () => {
  const body = { stacks: [], total_count: 0, total_pages: 0, page: 1 };

  it("calls /stacks/explore with the query it was given", async () => {
    respond(body);
    await exploreStacks("match=all&in=active&limit=24");

    expect(calledPath()).toBe("/stacks/explore?match=all&in=active&limit=24");
  });

  it("returns the response body", async () => {
    // Not the empty shape, so a made-up default cannot pass for it.
    const found = { stacks: [{ id: "s1", username: "ann" }], total_count: 31, total_pages: 2, page: 2 };
    respond(found);

    expect(await exploreStacks("in=active&page=2")).toEqual(found);
  });

  // Resolving instead would show a server failure as "no results".
  it("rejects when the response is not ok", async () => {
    respond({ error: "boom" }, 500);

    await expect(exploreStacks("in=active")).rejects.toThrow();
  });
});

describe("suggestTools", () => {
  it("returns the suggested tools", async () => {
    const tools = [{ id: "id-clay", name: "Clay", logo_url: null }];
    respond(tools);

    expect(await suggestTools("cla")).toEqual(tools);
  });

  it("URL-encodes the query, so it arrives as typed", async () => {
    const typed = "R&D #1 + a?b";
    respond([]);
    await suggestTools(typed);

    const url = new URL(calledPath(), "http://api.test");
    expect(url.hash).toBe("");
    expect([...url.searchParams.values()]).toContain(typed);
  });

  it("asks /tool/autocomplete for at most 8", async () => {
    respond([]);
    await suggestTools("cla");

    const url = new URL(calledPath(), "http://api.test");
    expect(url.pathname).toBe("/tool/autocomplete");
    expect(url.searchParams.get("limit")).toBe("8");
  });

  // A Go handler with no rows encodes a nil slice as null.
  it("returns an empty list when the body is null", async () => {
    respond(null);

    expect(await suggestTools("zzz")).toEqual([]);
  });

  it("rejects when the response is not ok", async () => {
    respond({ error: "boom" }, 500);

    await expect(suggestTools("cla")).rejects.toThrow();
  });
});
