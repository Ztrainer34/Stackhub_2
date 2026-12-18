import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Condition } from "@/lib/stacks/api";

// The URL, the search result and the resolved conditions are the component's
// inputs. The router and the search query are its outputs.
const state = vi.hoisted(() => ({
  params: new URLSearchParams(),
  result: {} as Record<string, unknown>,
  resolved: { conditions: [] as unknown[], pending: false },
  explore: [] as [string, boolean][],
  resolveArgs: [] as [string[], string[]][],
  picker: {} as { disabled?: boolean; onPick: (condition: unknown) => void } & Record<string, unknown>,
  router: { push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn() },
}));

vi.mock("next/navigation", () => ({
  useRouter: () => state.router,
  useSearchParams: () => state.params,
  usePathname: () => "/stacks",
}));
vi.mock("@/lib/queries/use-explore-stacks", () => ({
  useExploreStacks: (query: string, enabled: boolean) => {
    state.explore.push([query, enabled]);
    return state.result;
  },
  useResolvedConditions: (tools: string[], categories: string[]) => {
    state.resolveArgs.push([tools, categories]);
    return state.resolved;
  },
}));

// Doubles that expose the props they were given.
vi.mock("@/components/stacks/condition-picker", () => ({
  ConditionPicker: (props: typeof state.picker) => {
    state.picker = props;
    return null;
  },
}));
vi.mock("@/components/stacks/explore-stack-card", () => ({
  ExploreStackCard: ({ stack }: { stack: { id: string } }) => <div data-testid="card">{stack.id}</div>,
}));
vi.mock("@/components/pagination", () => ({
  Pagination: (props: { currentPage: number; totalPages: number; onPageChange: (page: number) => void }) => (
    <button type="button" data-current={props.currentPage} data-total={props.totalPages} onClick={() => props.onPageChange(2)}>
      pager
    </button>
  ),
}));
vi.mock("@/components/ui/skeleton", () => ({ Skeleton: () => <div data-testid="skeleton" /> }));
// Radix Select cannot be driven in jsdom, so a native one stands in.
vi.mock("@/components/ui/select", () => ({
  Select: (props: { value: string; onValueChange: (value: string) => void; children: ReactNode }) => (
    <select value={props.value} onChange={(e) => props.onValueChange(e.target.value)}>
      {props.children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ value, children }: { value: string; children: ReactNode }) => (
    <option value={value}>{children}</option>
  ),
}));

import { ExploreStacks } from "@/components/stacks/explore-stacks";

const empty = (page: number, total_pages = 0, total_count = 0) => ({
  stacks: [] as { id: string }[],
  total_count,
  total_pages,
  page,
});

const stack = (id: string) => ({
  id,
  username: id,
  display_name: id,
  bio: "",
  avatar_url: "",
  is_company: false,
  tool_count: 1,
  post_count: 0,
  updated_at: null,
  matched_lists: [],
  shown_list: "active",
  shown_count: 1,
  tools: [],
});

const results = (ids: string[], page = 1, total_pages = 1, total_count = ids.length) => ({
  stacks: ids.map(stack),
  total_count,
  total_pages,
  page,
});

const lusha: Condition = { kind: "tool", slug: "lusha", id: "id-lusha", name: "Lusha", logo_url: "" };
const crm: Condition = { kind: "category", slug: "crm", id: 12, name: "CRM" };

function renderAt(search: string, result: Record<string, unknown> = {}) {
  state.params = new URLSearchParams(search);
  state.result = {
    data: empty(Number(state.params.get("page") ?? 1)),
    isLoading: false,
    isError: false,
    isPlaceholderData: false,
    ...result,
  };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExploreStacks />
    </QueryClientProvider>,
  );
}

const replacedWith = () => state.router.replace.mock.calls.map((call) => call[0]);
const toggle = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  state.router.push.mockReset();
  state.router.replace.mockReset();
  state.resolved = { conditions: [], pending: false };
  state.explore = [];
  state.resolveArgs = [];
});

/** The URL of the single push, split so parameter order does not matter. */
function pushed() {
  expect(state.router.push).toHaveBeenCalledTimes(1);
  const url = new URL(state.router.push.mock.calls[0][0], "http://app.test");
  expect(url.pathname).toBe("/stacks");
  return url;
}
const pushedParams = () => Object.fromEntries(pushed().searchParams);

/** Page 3 of 3, with results, so a control's "back to page 1" can be seen. */
const renderOnPage3 = (search: string) =>
  renderAt(`${search}&page=3`, { data: results(["ann", "bob"], 3, 3, 60) });

const button = (name: string) => screen.getByRole("button", { name });

describe("ExploreStacks, a page past the last one", () => {
  it("replaces the URL with the first page", () => {
    renderAt("page=500", { data: empty(500) });

    expect(replacedWith()).toEqual(["/stacks"]);
  });

  it("keeps the other filters", () => {
    renderAt("type=company&page=500", { data: empty(500) });

    expect(replacedWith()).toEqual(["/stacks?type=company"]);
  });

  // Page 1 empty is a real "no results"; redirecting it would loop.
  it("does NOT redirect an empty first page", () => {
    renderAt("", { data: empty(1) });

    expect(state.router.replace).not.toHaveBeenCalled();
    expect(state.router.push).not.toHaveBeenCalled();
  });

  // While the next page loads, the data on hand belongs to the previous query.
  it("does NOT redirect while the data is a placeholder", () => {
    renderAt("page=500", { data: empty(500), isPlaceholderData: true });

    expect(state.router.replace).not.toHaveBeenCalled();
  });

  it("does NOT redirect when the data is for a different page than the URL", () => {
    renderAt("page=3", { data: empty(500) });

    expect(state.router.replace).not.toHaveBeenCalled();
  });
});

describe("ExploreStacks, 'Look in'", () => {
  // A URL on page 3 with results on that page, so no redirect gets in the way.
  const onPage3 = { data: results(["ann", "bob"], 3, 3, 60) };

  const pressed = () =>
    ["Active stack", "Old stack"].map((name) =>
      toggle(name).getAttribute("aria-pressed"),
    );

  it("has only 'Active stack' on by default", () => {
    renderAt("");

    expect(pressed()).toEqual(["true", "false"]);
  });

  // Off until the owner decides otherwise: see lib/stacks/config.ts.
  it("does not offer Saved for later", () => {
    renderAt("");

    expect(screen.queryByRole("button", { name: "Saved for later" })).toBeNull();
  });

  it("shows the lists named in the URL as pressed", () => {
    renderAt("in=saved,old");

    expect(pressed()).toEqual(["false", "true"]);
  });

  it("does not navigate when the only active list is clicked", () => {
    renderAt("");
    fireEvent.click(toggle("Active stack"));

    expect(state.router.push).not.toHaveBeenCalled();
    expect(state.router.replace).not.toHaveBeenCalled();
  });

  // The rule is "at least one", not "Active stack is always on".
  it("does not navigate when the only active list is not 'Active stack'", () => {
    renderAt("in=old");
    fireEvent.click(toggle("Old stack"));

    expect(state.router.push).not.toHaveBeenCalled();
    expect(state.router.replace).not.toHaveBeenCalled();
  });

  it("adds a second list to the URL", () => {
    renderAt("");
    fireEvent.click(toggle("Old stack"));

    expect(pushed().searchParams.get("in")).toBe("active,old");
  });

  it("goes back to page 1 when a list is turned on", () => {
    renderAt("page=3", onPage3);
    fireEvent.click(toggle("Old stack"));

    const url = pushed();
    expect(url.searchParams.get("in")).toBe("active,old");
    expect(url.searchParams.has("page")).toBe(false);
  });

  it("turns a list off while another stays on", () => {
    renderAt("in=active,old");
    fireEvent.click(toggle("Active stack"));

    expect(pushed().searchParams.get("in")).toBe("old");
  });
});

describe("ExploreStacks, results", () => {
  // The most damaging mistake: a good page 3 bounced back to page 1.
  it("does NOT redirect a later page that has results", () => {
    renderAt("page=3", { data: results(["ann", "bob"], 3, 3, 60) });

    expect(state.router.replace).not.toHaveBeenCalled();
    expect(state.router.push).not.toHaveBeenCalled();
  });

  it("shows one card per stack", () => {
    renderAt("", { data: results(["ann", "bob", "cat"]) });

    expect(screen.getAllByTestId("card").map((c) => c.textContent)).toEqual(["ann", "bob", "cat"]);
  });

  it("shows no skeleton once loaded", () => {
    renderAt("", { data: results(["ann"]) });

    expect(screen.queryByTestId("skeleton")).not.toBeInTheDocument();
  });

  it("shows a skeleton while loading", () => {
    renderAt("", { data: undefined, isLoading: true });

    expect(screen.queryAllByTestId("skeleton")).not.toHaveLength(0);
  });

  // A disabled query is not "loading", so pending has to be checked on its own.
  it("shows a skeleton while conditions are still resolving", () => {
    state.resolved = { conditions: [], pending: true };
    renderAt("tool=lusha", { data: undefined });

    expect(screen.queryAllByTestId("skeleton")).not.toHaveLength(0);
  });

  it("counts one result as '1 person'", () => {
    renderAt("", { data: results(["ann"]) });

    expect(screen.getByText("1 person")).toBeInTheDocument();
  });

  it("counts all the results, not only this page, as 'N people'", () => {
    renderAt("", { data: results(["ann", "bob"], 1, 3, 60) });

    expect(screen.getByText("60 people")).toBeInTheDocument();
  });

  it("gives the pager the current page and the page count", () => {
    renderAt("page=2", { data: results(["ann"], 2, 3, 60) });

    expect(button("pager")).toHaveAttribute("data-current", "2");
    expect(button("pager")).toHaveAttribute("data-total", "3");
  });
});

describe("ExploreStacks, conditions", () => {
  const withBoth = () => {
    state.resolved = { conditions: [lusha, crm], pending: false };
  };
  const lastExplore = () => state.explore[state.explore.length - 1];

  it("resolves the tool and category slugs from the URL", () => {
    renderAt("tool=lusha&category=crm");

    expect(state.resolveArgs.at(-1)).toEqual([["lusha"], ["crm"]]);
  });

  it("lists each resolved tool and category", () => {
    withBoth();
    renderAt("tool=lusha&category=crm");

    expect(screen.getByText("Lusha")).toBeInTheDocument();
    expect(screen.getByText("Any CRM tool")).toBeInTheDocument();
  });

  it("removes a tool and keeps the category", () => {
    withBoth();
    renderOnPage3("tool=lusha&category=crm");
    fireEvent.click(button("Remove Lusha"));

    expect(pushedParams()).toEqual({ category: "crm" });
  });

  it("removes a category and keeps the tool", () => {
    withBoth();
    renderOnPage3("tool=lusha&category=crm");
    fireEvent.click(button("Remove CRM"));

    expect(pushedParams()).toEqual({ tool: "lusha" });
  });

  // The API matches ids; the slugs only live in the address bar.
  it("searches with the resolved ids, enabled", () => {
    withBoth();
    renderAt("tool=lusha&category=crm");

    const [query, enabled] = lastExplore();
    expect(new URLSearchParams(query).get("tool")).toBe("id-lusha");
    expect(new URLSearchParams(query).get("category")).toBe("12");
    expect(enabled).toBe(true);
  });

  // Searching early would show everyone, as if no condition had been set.
  it("does NOT search while conditions are pending", () => {
    state.resolved = { conditions: [], pending: true };
    renderAt("tool=lusha", { data: undefined });

    expect(state.explore.map(([, enabled]) => enabled)).not.toContain(true);
    expect(lastExplore()[1]).toBe(false);
  });

  const pick = (condition: Condition) => act(() => state.picker.onPick(condition));

  it("adds a picked tool to the URL, back on page 1", () => {
    renderOnPage3("tool=hubspot");
    pick(lusha);

    expect(pushedParams()).toEqual({ tool: "hubspot,lusha" });
  });

  it("adds a picked category to the URL", () => {
    renderOnPage3("tool=hubspot");
    pick(crm);

    expect(pushedParams()).toEqual({ tool: "hubspot", category: "crm" });
  });

  // Without these the picker would offer what is already searched for.
  it("tells the picker which tools and categories are already picked", () => {
    withBoth();
    renderAt("tool=lusha&category=crm");

    expect(state.picker).toMatchObject({
      pickedTools: ["lusha"],
      pickedToolIds: ["id-lusha"],
      pickedCategories: ["crm"],
    });
  });

  const slugs = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`).join(",");

  it("leaves the picker enabled with 9 conditions", () => {
    renderAt(`tool=${slugs("t", 5)}&category=${slugs("c", 4)}`);

    expect(state.picker.disabled).toBeFalsy();
  });

  it("disables the picker at 10, counting tools and categories together", () => {
    renderAt(`tool=${slugs("t", 6)}&category=${slugs("c", 4)}`);

    expect(state.picker.disabled).toBe(true);
  });
});

describe("ExploreStacks, controls", () => {
  const two = () => {
    state.resolved = { conditions: [lusha, crm], pending: false };
  };

  // "All" and "Any" also name chips elsewhere, so match is scoped to its group.
  const matchButton = (name: string) =>
    within(screen.getByRole("group", { name: "Match mode" })).getByRole("button", { name });
  const outsideMatch = (name: string) => {
    const group = screen.getByRole("group", { name: "Match mode" });
    const found = screen.getAllByRole("button", { name }).filter((el) => !group.contains(el));
    expect(found).toHaveLength(1);
    return found[0];
  };
  const base = { tool: "lusha", category: "crm" };

  it("sets match=any from the 'Any' button, back on page 1", () => {
    two();
    renderOnPage3("tool=lusha&category=crm");
    fireEvent.click(matchButton("Any"));

    expect(pushedParams()).toEqual({ ...base, match: "any" });
  });

  it("goes back to match all from the 'All' button", () => {
    two();
    renderOnPage3("tool=lusha&category=crm&match=any");
    fireEvent.click(matchButton("All"));

    expect(pushedParams()).toEqual(base);
  });

  it("drops the profile type from its 'All' chip", () => {
    renderOnPage3("type=company&sort=size");
    fireEvent.click(outsideMatch("All"));

    expect(pushedParams()).toEqual({ sort: "size" });
  });

  it("drops the stack size from its 'Any' chip", () => {
    renderOnPage3("size=6-15&sort=size");
    fireEvent.click(outsideMatch("Any"));

    expect(pushedParams()).toEqual({ sort: "size" });
  });

  it.each([
    ["People", "type", "person"],
    ["Company pages", "type", "company"],
    ["1-5 tools", "size", "1-5"],
    ["6-15 tools", "size", "6-15"],
    ["16+ tools", "size", "16+"],
  ])("sets the filter from the '%s' chip, back on page 1", (label, key, value) => {
    renderOnPage3("sort=size");
    fireEvent.click(button(label));

    expect(pushedParams()).toEqual({ sort: "size", [key]: value });
  });

  it("searches for the trimmed text when the box is submitted", () => {
    renderOnPage3("type=company");
    const input = screen.getByLabelText("Search people or tools");
    fireEvent.change(input, { target: { value: "  revops  " } });
    fireEvent.submit(input.closest("form")!);

    expect(pushedParams()).toEqual({ type: "company", q: "revops" });
  });

  it("drops every filter but keeps the sort on 'Clear all'", () => {
    renderOnPage3("tool=lusha&category=crm&match=any&in=old&type=company&size=6-15&q=x&sort=size");
    fireEvent.click(button("Clear all"));

    expect(pushedParams()).toEqual({ sort: "size" });
  });

  it("sets the sort from the select, keeping the filters, back on page 1", () => {
    renderOnPage3("type=company");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "playbooks" } });

    expect(pushedParams()).toEqual({ type: "company", sort: "playbooks" });
  });

  it("goes to the page the pager asks for, keeping the filters", () => {
    renderAt("type=company", { data: results(["ann"], 1, 3, 60) });
    fireEvent.click(button("pager"));

    expect(pushedParams()).toEqual({ type: "company", page: "2" });
  });
});

describe("ExploreStacks, 'Clear all' and the match tip", () => {
  const clearAll = () => screen.queryByRole("button", { name: "Clear all" });

  it("offers no 'Clear all' without filters", () => {
    renderAt("");

    expect(clearAll()).not.toBeInTheDocument();
  });

  it("does NOT count sort and page as filters", () => {
    renderAt("sort=size&page=3", { data: results(["ann"], 3, 3, 60) });

    expect(clearAll()).not.toBeInTheDocument();
  });

  it("offers 'Clear all' once a filter is active", () => {
    renderAt("type=company");

    expect(clearAll()).toBeInTheDocument();
  });

  const tip = () =>
    screen.queryByText((_, el) => el?.tagName === "P" && /[Tt]ry\b.*\bAny\b/.test(el.textContent ?? ""));

  function renderEmptyWith(conditions: Condition[], search: string) {
    state.resolved = { conditions, pending: false };
    renderAt(search);
  }

  it("suggests 'Any' when two conditions matched nobody", () => {
    renderEmptyWith([lusha, crm], "tool=lusha&category=crm");

    expect(tip()).toBeInTheDocument();
  });

  it("does NOT suggest 'Any' when somebody matched", () => {
    state.resolved = { conditions: [lusha, crm], pending: false };
    renderAt("tool=lusha&category=crm", { data: results(["ann"]) });

    expect(tip()).not.toBeInTheDocument();
  });

  it("does NOT suggest 'Any' with only one condition", () => {
    renderEmptyWith([lusha], "tool=lusha");

    expect(tip()).not.toBeInTheDocument();
  });

  it("does NOT suggest 'Any' when it is already on", () => {
    renderEmptyWith([lusha, crm], "tool=lusha&category=crm&match=any");

    expect(tip()).not.toBeInTheDocument();
  });
});

describe("ExploreStacks, messages", () => {
  it("says something went wrong when the search fails", () => {
    renderAt("", { data: undefined, isError: true });

    expect(screen.getByText(/Something went wrong/)).toBeInTheDocument();
  });

  it("says no one matches when the result is empty", () => {
    renderAt("");

    expect(screen.getByText(/No one matches/)).toBeInTheDocument();
  });
});

describe("ExploreStacks, no false messages", () => {
  it("does NOT say no one matches when there are results", () => {
    renderAt("", { data: results(["ann"]) });

    expect(screen.queryByText(/No one matches/)).not.toBeInTheDocument();
  });

  it("does NOT say something went wrong when the search works", () => {
    renderAt("", { data: results(["ann"]) });

    expect(screen.queryByText(/Something went wrong/)).not.toBeInTheDocument();
  });
});
