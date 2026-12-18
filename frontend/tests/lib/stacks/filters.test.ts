import { describe, expect, it } from "vitest";
import {
  DEFAULT_FILTERS,
  exploreApiQuery,
  filtersToSearch,
  hasActiveFilters,
  matchHint,
  parseFilters,
} from "@/lib/stacks/filters";

const parse = (qs: string, savedAllowed = false) =>
  parseFilters(new URLSearchParams(qs), { savedAllowed });

describe("parseFilters", () => {
  it("gives the defaults for an empty URL", () => {
    expect(parse("")).toEqual(DEFAULT_FILTERS);
  });

  it("reads tools and categories as lower-case slugs, without duplicates", () => {
    const f = parse("tool=Lusha,hubspot,,lusha&category=crm");
    expect(f.tools).toEqual(["lusha", "hubspot"]);
    expect(f.categories).toEqual(["crm"]);
  });

  it("caps tools plus categories at 10", () => {
    const tools = Array.from({ length: 8 }, (_, i) => `t${i}`).join(",");
    const cats = Array.from({ length: 5 }, (_, i) => `c${i}`).join(",");
    const f = parse(`tool=${tools}&category=${cats}`);
    expect(f.tools).toHaveLength(8);
    expect(f.categories).toEqual(["c0", "c1"]);
  });

  it("keeps the lists in display order and drops unknown ones", () => {
    expect(parse("in=old,active,custom").lists).toEqual(["active", "old"]);
    expect(parse("in=nope").lists).toEqual(["active"]);
  });

  it("drops Saved for later when the caller does not allow it", () => {
    expect(parse("in=saved").lists).toEqual(["active"]);
    expect(parse("in=saved,old").lists).toEqual(["old"]);
    expect(parse("in=saved", true).lists).toEqual(["saved"]);
  });

  it("falls back on unknown values", () => {
    const f = parse("match=both&type=robot&size=2-3&sort=random&page=-4");
    expect(f.match).toBe("all");
    expect(f.type).toBe("");
    expect(f.size).toBe("");
    expect(f.sort).toBe("match");
    expect(f.page).toBe(1);
  });
});

describe("filtersToSearch", () => {
  it("leaves the defaults out", () => {
    expect(filtersToSearch(DEFAULT_FILTERS)).toBe("");
  });

  it("round-trips through parseFilters, with readable commas", () => {
    const qs = "tool=lusha,hubspot&category=crm&match=any&in=active,old&type=company&size=6-15&sort=size&q=revops&page=2";
    const f = parse(qs);
    expect(filtersToSearch(f)).toBe(qs);
    expect(parse(filtersToSearch(f))).toEqual(f);
  });
});

describe("exploreApiQuery", () => {
  it("sends ids, not slugs, and always the match mode and lists", () => {
    const f = parse("tool=lusha&category=crm&q=x");
    const q = new URLSearchParams(exploreApiQuery(f, { toolIds: ["id-1"], categoryIds: [12] }));
    expect(q.get("tool")).toBe("id-1");
    expect(q.get("category")).toBe("12");
    expect(q.get("match")).toBe("all");
    expect(q.get("in")).toBe("active");
    expect(q.get("q")).toBe("x");
    expect(q.get("limit")).toBe("24");
  });

  it("leaves tool and category out when nothing resolved", () => {
    const q = new URLSearchParams(exploreApiQuery(parse("tool=ghost"), { toolIds: [], categoryIds: [] }));
    expect(q.has("tool")).toBe(false);
    expect(q.has("category")).toBe(false);
  });
});

describe("hasActiveFilters", () => {
  it("ignores sort and page", () => {
    expect(hasActiveFilters(parse("sort=size&page=3"))).toBe(false);
    expect(hasActiveFilters(parse("type=person"))).toBe(true);
    expect(hasActiveFilters(parse("in=old"))).toBe(true);
  });
});

describe("parseFilters, accepted values and cleanup", () => {
  it.each(["match", "playbooks", "updated", "size"])("accepts sort=%s", (sort) => {
    expect(parse(`sort=${sort}`).sort).toBe(sort);
  });

  // URLSearchParams does the encoding: a raw "+" in a query string is a space.
  it.each(["1-5", "6-15", "16+"])("accepts size=%s", (size) => {
    const f = parseFilters(new URLSearchParams({ size }), { savedAllowed: false });

    expect(f.size).toBe(size);
  });

  it("trims slugs and the search text", () => {
    const params = new URLSearchParams({ tool: " lusha , hubspot ", category: " crm ", q: "  revops  " });
    const f = parseFilters(params, { savedAllowed: false });

    expect([f.tools, f.categories, f.q]).toEqual([["lusha", "hubspot"], ["crm"], "revops"]);
  });

  it("reads a non-numeric page as page 1", () => {
    expect(parse("page=abc").page).toBe(1);
  });

  it("cuts more than 10 tools on their own to 10", () => {
    const tools = Array.from({ length: 12 }, (_, i) => `t${i}`);

    expect(parse(`tool=${tools.join(",")}`).tools).toEqual(tools.slice(0, 10));
  });
});

describe("exploreApiQuery, the other filters", () => {
  const query = () =>
    new URLSearchParams(
      exploreApiQuery(parse("type=company&size=6-15&sort=updated&page=3"), { toolIds: [], categoryIds: [] }),
    );

  it.each([
    ["type", "company"],
    ["size", "6-15"],
    ["sort", "updated"],
    ["page", "3"],
  ])("carries %s", (key, value) => {
    expect(query().get(key)).toBe(value);
  });
});

describe("filtersToSearch, list order", () => {
  it("writes the lists as active, saved, old whatever order they come in", () => {
    const search = filtersToSearch({ ...DEFAULT_FILTERS, lists: ["old", "saved", "active"] });

    expect(new URLSearchParams(search).get("in")).toBe("active,saved,old");
  });
});

describe("hasActiveFilters, each filter on its own", () => {
  it.each(["tool=lusha", "category=crm", "match=any", "size=1-5", "q=x"])("is true for %s", (qs) => {
    expect(hasActiveFilters(parse(qs))).toBe(true);
  });
});

describe("matchHint", () => {
  it("says one stack must have every tool for match all", () => {
    expect(matchHint("all")).toMatch(/every tool/i);
  });

  it("says one stack must have at least one tool for match any", () => {
    expect(matchHint("any")).toMatch(/at least one/i);
  });
});
