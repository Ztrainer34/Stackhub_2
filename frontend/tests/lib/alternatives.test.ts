import { describe, it, expect } from "vitest";
import { alternativesHref, alternativesPageIndexable, MIN_SIMILAR_TOOLS_TO_INDEX } from "@/lib/alternatives";
import { alternativesTitle, postSubject, postTypeLabel } from "@/lib/post";

describe("alternativesPageIndexable", () => {
  it("never indexes a hidden tool's page, whatever is on it", () => {
    expect(alternativesPageIndexable({ isHidden: true, similarCount: 10, postCount: 5 })).toBe(false);
  });

  it("indexes a page with enough similar tools", () => {
    expect(
      alternativesPageIndexable({ isHidden: false, similarCount: MIN_SIMILAR_TOOLS_TO_INDEX, postCount: 0 })
    ).toBe(true);
  });

  it("leaves out a thin page: too few similar tools and no post", () => {
    expect(
      alternativesPageIndexable({ isHidden: false, similarCount: MIN_SIMILAR_TOOLS_TO_INDEX - 1, postCount: 0 })
    ).toBe(false);
  });

  it("indexes a page with a community post even without similar tools", () => {
    expect(alternativesPageIndexable({ isHidden: false, similarCount: 0, postCount: 1 })).toBe(true);
  });
});

describe("alternatives helpers", () => {
  it("builds the page path from the tool path", () => {
    expect(alternativesHref("/tool/hubspot")).toBe("/tool/hubspot/alternatives");
  });

  it("names the default title after the subject", () => {
    expect(alternativesTitle("HubSpot")).toBe("Alternatives to HubSpot");
  });

  it("labels the type in the singular, like Playbook and Comparison", () => {
    expect(postTypeLabel("alternatives")).toBe("Alternative");
    expect(postTypeLabel("comparison")).toBe("Comparison");
  });

  it("finds the subject among the post's tools", () => {
    const tools = [
      { id: "a", name: "A", logo_url: "", is_ticket: false },
      { id: "b", name: "B", logo_url: "", is_ticket: false },
    ];
    expect(postSubject({ type: "alternatives", tools, subject_tool_id: "b" })?.name).toBe("B");
    expect(postSubject({ type: "comparison", tools, subject_tool_id: "b" })).toBeUndefined();
    expect(postSubject({ type: "alternatives", tools, subject_tool_id: null })).toBeUndefined();
  });
});
