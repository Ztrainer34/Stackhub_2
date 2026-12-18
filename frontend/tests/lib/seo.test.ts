import { describe, expect, it } from "vitest";
import {
  HOME_TITLE,
  fitDescription,
  postFallbackDescription,
  profileDescription,
  profileTitle,
  toolDescription,
  toolList,
  toolTitle,
} from "@/lib/seo";

describe("HOME_TITLE", () => {
  it("is the agreed homepage title", () => {
    expect(HOME_TITLE).toBe("StackHub: tool stacks and playbooks from GTM pros");
  });
});

describe("toolList", () => {
  const names = (n: number) => Array.from({ length: n }, (_, i) => `T${i + 1}`);

  it("names up to 4 tools", () => {
    expect(toolList(names(1))).toBe("T1");
    expect(toolList(names(2))).toBe("T1 and T2");
    expect(toolList(names(4))).toBe("T1, T2, T3 and T4");
  });

  it("names the first 3 and counts the rest past 4", () => {
    expect(toolList(names(5))).toBe("T1, T2, T3 and 2 more tools");
    expect(toolList(names(10))).toBe("T1, T2, T3 and 7 more tools");
  });
});

describe("tool pages", () => {
  it("has the agreed title", () => {
    expect(toolTitle("Clay")).toBe("Clay playbooks and real stacks | StackHub");
  });

  it("uses the main category and the stack count", () => {
    const d = toolDescription({
      name: "Clay",
      categories: [{ name: "Data enrichment" }, { name: "Outbound" }],
      active_stack_count: 42,
    });
    expect(d).toBe("See how GTM pros use Clay for Data enrichment: 42 real stacks and the playbooks behind them.");
  });

  it("says 1 real stack, not 1 real stacks", () => {
    expect(toolDescription({ name: "Clay", active_stack_count: 1 })).toContain(": 1 real stack and");
  });

  it("drops the count when no stack has the tool, and the category when there is none", () => {
    expect(toolDescription({ name: "Clay", categories: [] })).toBe(
      "See how GTM pros use Clay: real stacks and the playbooks behind them.",
    );
  });
});

describe("postFallbackDescription", () => {
  const tools = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `T${i + 1}` }));

  it("lists a playbook's tools", () => {
    expect(postFallbackDescription({ type: "playbook", tools: tools(3) }, "Max")).toBe(
      "A playbook by Max using T1, T2 and T3.",
    );
  });

  it("phrases a comparison differently", () => {
    expect(postFallbackDescription({ type: "comparison", tools: tools(8) }, "Max")).toBe(
      "Max compares T1, T2, T3 and 5 more tools.",
    );
  });

  it("still reads well with no tools", () => {
    expect(postFallbackDescription({ type: "playbook", tools: [] }, "Max")).toBe("A playbook by Max on StackHub.");
  });

  it("names an alternatives post's subject and its alternatives", () => {
    const tools = [
      { id: "s", name: "HubSpot" },
      { id: "a", name: "Pipedrive" },
      { id: "b", name: "Attio" },
    ];
    expect(postFallbackDescription({ type: "alternatives", tools, subject_tool_id: "s" }, "Max")).toBe(
      "Max's alternatives to HubSpot: Pipedrive and Attio.",
    );
  });
});

describe("profiles", () => {
  it("has the agreed title", () => {
    expect(profileTitle("Max")).toBe("Max's tool stack and playbooks | StackHub");
  });

  it("uses the bio, else the fallback with the display name", () => {
    expect(profileDescription({ username: "max", bio: "  Growth at Acme.  " })).toBe("Growth at Acme.");
    expect(profileDescription({ username: "max", display_name: "Max B" })).toBe(
      "See the tools Max B uses every day and the playbooks they've shared on StackHub.",
    );
    expect(profileDescription({ username: "max" })).toContain("tools max uses");
  });
});

describe("fitDescription", () => {
  it("leaves short text alone", () => {
    expect(fitDescription("Short text.")).toBe("Short text.");
  });

  it("cuts long text at a word, under the limit", () => {
    const out = fitDescription("word ".repeat(60));
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith("word…")).toBe(true);
  });
});
