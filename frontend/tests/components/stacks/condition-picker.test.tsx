import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

type ToolRow = { id: string; name: string; logo_url: string };
type CategoryRow = { id: number; name: string; slug: string; parent_name?: string };

// The two suggestion sources are the component's inputs; each test sets them.
const data = vi.hoisted(() => ({
  tools: [] as unknown[],
  categories: [] as unknown[],
  // What each source was last asked for.
  toolQuery: "",
  categoryQuery: "",
}));

vi.mock("@/lib/queries/use-explore-stacks", () => ({
  useToolSuggestions: (query: string) => {
    data.toolQuery = query;
    return { data: data.tools, isFetching: false };
  },
}));
vi.mock("@/lib/queries/use-category-autocomplete", () => ({
  useCategoryAutocomplete: (query: string) => {
    data.categoryQuery = query;
    return { data: data.categories, isFetching: false };
  },
}));

import { ConditionPicker } from "@/components/stacks/condition-picker";

const tool = (id: string, name: string): ToolRow => ({
  id,
  name,
  logo_url: `https://img.test/${id}.png`,
});
const category = (id: number, name: string): CategoryRow => ({ id, name, slug: name.toLowerCase() });

const onPick = vi.fn();

type Picked = { pickedTools?: string[]; pickedToolIds?: string[]; pickedCategories?: string[]; disabled?: boolean };

function renderPicker(props: Picked = {}) {
  render(
    <ConditionPicker
      pickedTools={[]}
      pickedToolIds={[]}
      pickedCategories={[]}
      onPick={onPick}
      {...props}
    />,
  );
}

const addButton = () => screen.getByRole("button", { name: /add tool/i });

async function openAndType(text = "cla") {
  fireEvent.click(addButton());
  const input = await screen.findByLabelText("Search tools or categories");
  fireEvent.change(input, { target: { value: text } });
}

beforeEach(() => {
  data.tools = [];
  data.categories = [];
  data.toolQuery = "";
  data.categoryQuery = "";
  onPick.mockReset();
});

describe("ConditionPicker suggestions", () => {
  // Every "not offered" case keeps a second, unpicked item and waits for it, so
  // an empty list cannot make the test pass.
  it("does NOT offer a tool already picked by the slug of its name", async () => {
    data.tools = [tool("id-serper", "Serper.dev"), tool("id-clay", "Clay")];
    renderPicker({ pickedTools: ["serper-dev"] });
    await openAndType();

    expect(await screen.findByText("Clay")).toBeInTheDocument();
    expect(screen.queryByText("Serper.dev")).not.toBeInTheDocument();
  });

  // A slug taken from a URL may be a uuid, which never equals toolSlug(name).
  it("does NOT offer a tool already picked by id", async () => {
    data.tools = [tool("id-serper", "Serper.dev"), tool("id-clay", "Clay")];
    renderPicker({ pickedTools: ["id-serper"], pickedToolIds: ["id-serper"] });
    await openAndType();

    expect(await screen.findByText("Clay")).toBeInTheDocument();
    expect(screen.queryByText("Serper.dev")).not.toBeInTheDocument();
  });

  it("shows a category as 'Any {name} tool'", async () => {
    data.categories = [category(12, "CRM")];
    renderPicker();
    await openAndType("crm");

    expect(await screen.findByText("Any CRM tool")).toBeInTheDocument();
  });

  it("does NOT offer a category already picked", async () => {
    data.categories = [category(12, "CRM"), category(13, "Dialer")];
    renderPicker({ pickedCategories: ["crm"] });
    await openAndType("a");
    await screen.findByText("Any Dialer tool");

    expect(screen.queryByText("Any CRM tool")).not.toBeInTheDocument();
  });

  it("shows at most 5 categories", async () => {
    data.categories = Array.from({ length: 7 }, (_, i) => category(i + 1, `Cat${i + 1}`));
    renderPicker();
    await openAndType("cat");

    expect(await screen.findAllByText(/^Any Cat\d tool$/)).toHaveLength(5);
  });
});

describe("ConditionPicker picking", () => {
  it("hands back a tool condition with the slug of its name", async () => {
    data.tools = [tool("id-serper", "Serper.dev")];
    renderPicker();
    await openAndType("serp");
    fireEvent.click(await screen.findByText("Serper.dev"));

    expect(onPick.mock.calls).toEqual([
      [
        {
          kind: "tool",
          slug: "serper-dev",
          id: "id-serper",
          name: "Serper.dev",
          logo_url: "https://img.test/id-serper.png",
        },
      ],
    ]);
  });

  // toolSlug gives "" for such a name. An empty slug would drop out of the URL
  // and the pick would vanish without an error.
  it("uses the id as the slug when the name yields none", async () => {
    data.tools = [tool("id-eigyo", "営業")];
    renderPicker();
    await openAndType("営業");
    fireEvent.click(await screen.findByText("営業"));

    expect(onPick.mock.calls[0][0]).toMatchObject({ kind: "tool", slug: "id-eigyo", id: "id-eigyo" });
  });

  it("hands back a category condition", async () => {
    data.categories = [category(12, "CRM")];
    renderPicker();
    await openAndType("crm");
    fireEvent.click(await screen.findByText("Any CRM tool"));

    expect(onPick.mock.calls).toEqual([[{ kind: "category", slug: "crm", id: 12, name: "CRM" }]]);
  });
});

describe("ConditionPicker disabled", () => {
  it("cannot be opened", () => {
    renderPicker({ disabled: true });
    fireEvent.click(addButton());

    expect(screen.queryByLabelText("Search tools or categories")).not.toBeInTheDocument();
  });
});

describe("ConditionPicker search box", () => {
  it("searches tools for the typed text", async () => {
    renderPicker();
    await openAndType("hubsp");

    await waitFor(() => expect(data.toolQuery).toBe("hubsp"));
  });

  it("searches categories for the typed text", async () => {
    renderPicker();
    await openAndType("market");

    await waitFor(() => expect(data.categoryQuery).toBe("market"));
  });

  // The sources can still hold rows from an earlier search.
  it("lists nothing before anything is typed", async () => {
    data.tools = [tool("id-clay", "Clay")];
    data.categories = [category(12, "CRM")];
    renderPicker();
    fireEvent.click(addButton());
    await screen.findByLabelText("Search tools or categories");

    expect(screen.queryByText("Clay")).not.toBeInTheDocument();
    expect(screen.queryByText("Any CRM tool")).not.toBeInTheDocument();
  });

  it("says so when nothing matches", async () => {
    renderPicker();
    await openAndType("zzz");

    expect(await screen.findByText("No tool or category matches.")).toBeInTheDocument();
  });

  it("does NOT say nothing matches when something does", async () => {
    data.tools = [tool("id-clay", "Clay")];
    renderPicker();
    await openAndType("cla");
    await screen.findByText("Clay");

    expect(screen.queryByText("No tool or category matches.")).not.toBeInTheDocument();
  });

  // Capping first and filtering second would show only 3 here.
  it("applies the 5-category limit after removing the picked ones", async () => {
    data.categories = Array.from({ length: 7 }, (_, i) => category(i + 1, `Cat${i + 1}`));
    renderPicker({ pickedCategories: ["cat1", "cat2"] });
    await openAndType("cat");

    expect(await screen.findAllByText(/^Any Cat\d tool$/)).toHaveLength(5);
  });

  it("passes a category's parent name through", async () => {
    data.categories = [{ ...category(12, "CRM"), parent_name: "Sales" }];
    renderPicker();
    await openAndType("crm");
    // The row may show the parent name too, so match on the category's label.
    fireEvent.click(await screen.findByText("Any CRM tool"));

    expect(onPick.mock.calls).toEqual([
      [{ kind: "category", slug: "crm", id: 12, name: "CRM", parent_name: "Sales" }],
    ]);
  });
});

describe("ConditionPicker after a pick", () => {
  async function pickClay() {
    data.tools = [tool("id-clay", "Clay")];
    renderPicker();
    await openAndType("cla");
    fireEvent.click(await screen.findByText("Clay"));
  }
  const input = () => screen.queryByLabelText("Search tools or categories");

  it("closes the popover", async () => {
    await pickClay();

    await waitFor(() => expect(input()).not.toBeInTheDocument());
  });

  it("has an empty search box when reopened", async () => {
    await pickClay();
    await waitFor(() => expect(input()).not.toBeInTheDocument());
    fireEvent.click(addButton());

    expect(await screen.findByLabelText("Search tools or categories")).toHaveValue("");
  });
});
