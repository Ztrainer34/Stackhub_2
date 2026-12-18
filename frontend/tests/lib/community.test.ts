import { describe, expect, it } from "vitest";
import {
  cardTools,
  COMMUNITY_PAGE_SIZE,
  playbooksLabel,
  uniqueById,
  type CommunityTool,
} from "@/lib/community/api";

const tool = (name: string): CommunityTool => ({ id: name, name, logo_url: "" });

describe("cardTools", () => {
  it("shows the tools in common with a +N for the rest", () => {
    const r = cardTools({
      common_count: 6,
      common_tools: [tool("Clay"), tool("Apollo"), tool("HubSpot")],
      top_tools: [tool("Clay")],
    });
    expect(r).toEqual({
      label: "6 tools in common with you",
      tools: [tool("Clay"), tool("Apollo"), tool("HubSpot")],
      extra: 3,
    });
  });

  it("says tool for one tool in common", () => {
    const r = cardTools({ common_count: 1, common_tools: [tool("Clay")], top_tools: [] });
    expect(r?.label).toBe("1 tool in common with you");
    expect(r?.extra).toBe(0);
  });

  it("falls back to top tools when nothing is in common", () => {
    const r = cardTools({ common_count: 0, common_tools: [], top_tools: [tool("N8n")] });
    expect(r).toEqual({ label: "Top tools", tools: [tool("N8n")], extra: 0 });
  });

  it("shows nothing for someone without tools", () => {
    expect(cardTools({ common_count: 0, common_tools: [], top_tools: [] })).toBeNull();
  });

  // Inconsistent data: a count of 0 must win over a stray list, or the card
  // would render a "0 tools in common" line with tools under it.
  it("falls back to top tools when common_count is 0 even if common_tools has entries", () => {
    const r = cardTools({
      common_count: 0,
      common_tools: [tool("Clay")],
      top_tools: [tool("N8n")],
    });
    expect(r).toEqual({ label: "Top tools", tools: [tool("N8n")], extra: 0 });
  });

  // The opposite inconsistency: without this guard the label would claim
  // "3 tools in common with you" above an empty row of logos.
  it("falls back to top tools when common_tools is empty even if common_count > 0", () => {
    const r = cardTools({ common_count: 3, common_tools: [], top_tools: [tool("N8n")] });
    expect(r).toEqual({ label: "Top tools", tools: [tool("N8n")], extra: 0 });
  });

  it("shows nothing when common_count > 0 but there are no tools to show at all", () => {
    expect(cardTools({ common_count: 3, common_tools: [], top_tools: [] })).toBeNull();
  });

  // A negative extra would render as "+-1" on the card.
  it("clamps extra at 0 when common_count is smaller than the tools listed", () => {
    const r = cardTools({
      common_count: 1,
      common_tools: [tool("Clay"), tool("Apollo")],
      top_tools: [],
    });
    expect(r?.extra).toBe(0);
  });

  it("has no extra when common_count equals the tools listed", () => {
    const r = cardTools({
      common_count: 2,
      common_tools: [tool("Clay"), tool("Apollo")],
      top_tools: [],
    });
    expect(r?.extra).toBe(0);
  });
});

describe("COMMUNITY_PAGE_SIZE", () => {
  // The backend's default page limit is 9. If the two drift apart, paging
  // skips or repeats people without any error.
  it("is 9, the page size the backend defaults to", () => {
    expect(COMMUNITY_PAGE_SIZE).toBe(9);
  });
});

describe("playbooksLabel", () => {
  it("is singular for one", () => {
    expect(playbooksLabel(1)).toBe("playbook");
    expect(playbooksLabel(2)).toBe("playbooks");
    expect(playbooksLabel(0)).toBe("playbooks");
  });
});

describe("uniqueById", () => {
  it("keeps the first of duplicates and the original order", () => {
    const items = [
      { id: "b", n: 1 },
      { id: "a", n: 2 },
      { id: "b", n: 3 },
      { id: "c", n: 4 },
      { id: "a", n: 5 },
    ];
    expect(uniqueById(items)).toEqual([
      { id: "b", n: 1 },
      { id: "a", n: 2 },
      { id: "c", n: 4 },
    ]);
  });

  it("returns an empty array for an empty array", () => {
    expect(uniqueById([])).toEqual([]);
  });
});
