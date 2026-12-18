import { describe, expect, it } from "vitest";
import { toolActionMessage } from "@/lib/tool-action-toasts";

describe("toolActionMessage", () => {
  it("names the tool and the list", () => {
    expect(toolActionMessage("add-stack", { name: "HubSpot" })).toEqual({
      title: "HubSpot added to Active Stack",
      description: undefined,
    });
    expect(toolActionMessage("remove-watchlist", { name: "HubSpot" }).title).toBe(
      "HubSpot removed from Saved for later"
    );
    expect(toolActionMessage("follow", { name: "HubSpot" }).title).toBe("Now following HubSpot");
    expect(toolActionMessage("unfollow", { name: "HubSpot" }).title).toBe("Unfollowed HubSpot");
  });

  it("falls back to 'Tool' when the name is unknown", () => {
    expect(toolActionMessage("add-old-stack", undefined).title).toBe("Tool added to Old Stack");
    expect(toolActionMessage("remove-stack", { name: "  " }).title).toBe(
      "Tool removed from Active Stack"
    );
  });

  it("says which other list the tool left", () => {
    expect(
      toolActionMessage("add-stack", { name: "HubSpot", is_in_watchlist: true }).description
    ).toBe("Removed from Saved for later.");
    expect(
      toolActionMessage("add-watchlist", { name: "HubSpot", is_in_old_stack: true }).description
    ).toBe("Removed from Old Stack.");
  });

  it("says the old stack unfollows", () => {
    expect(
      toolActionMessage("add-old-stack", {
        name: "HubSpot",
        is_in_stack: true,
        is_followed: true,
      }).description
    ).toBe("Removed from Active Stack. No longer following.");
  });
});
