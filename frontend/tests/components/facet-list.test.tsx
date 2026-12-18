import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FacetList, visibleFacets } from "@/components/facet-list";

const items = ["a", "b", "c", "d", "e", "f"].map((id, i) => ({
  id,
  label: `Item ${id}`,
  count: 10 - i,
}));

const ids = (list: { id: string }[]) => list.map((i) => i.id);

describe("visibleFacets", () => {
  it("shows the first four by default", () => {
    expect(ids(visibleFacets(items, { expanded: false }))).toEqual(["a", "b", "c", "d"]);
  });

  it("pins the selected item first when it is outside the top four", () => {
    expect(ids(visibleFacets(items, { expanded: false, selectedId: "f" }))).toEqual([
      "f",
      "a",
      "b",
      "c",
    ]);
  });

  it("keeps the order when the selected item is already visible", () => {
    expect(ids(visibleFacets(items, { expanded: false, selectedId: "b" }))).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);
  });

  it("shows everything when expanded, narrowed by the search", () => {
    expect(visibleFacets(items, { expanded: true })).toHaveLength(6);
    expect(ids(visibleFacets(items, { expanded: true, search: " ITEM E " }))).toEqual(["e"]);
  });
});

describe("FacetList", () => {
  afterEach(cleanup);

  const setup = (selectedId = "") => {
    const picked: string[] = [];
    render(
      <FacetList
        items={items}
        selectedId={selectedId}
        onSelect={(id) => picked.push(id)}
        searchPlaceholder="Filter items..."
        emptyText="None"
      />
    );
    return picked;
  };

  it("starts with four rows and no search box", () => {
    setup();
    expect(screen.getAllByRole("button", { name: /Item/ })).toHaveLength(4);
    expect(screen.queryByPlaceholderText("Filter items...")).toBeNull();
    expect(screen.getByRole("button", { name: /Show 2 more/ })).toBeTruthy();
  });

  it("opens the full list with a search box, and closes it again", () => {
    setup();
    fireEvent.click(screen.getByRole("button", { name: /Show 2 more/ }));
    expect(screen.getAllByRole("button", { name: /Item/ })).toHaveLength(6);
    expect(screen.getByPlaceholderText("Filter items...")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Show less/ }));
    expect(screen.getAllByRole("button", { name: /Item/ })).toHaveLength(4);
  });

  it("selects a row, and clears it when the selected row is clicked", () => {
    const picked = setup("b");
    fireEvent.click(screen.getByRole("button", { name: /Item c/ }));
    fireEvent.click(screen.getByRole("button", { name: /Item b/ }));
    expect(picked).toEqual(["c", ""]);
  });
});
