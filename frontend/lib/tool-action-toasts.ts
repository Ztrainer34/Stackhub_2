import { Tool } from "./tool";

/**
 * The text of the toast shown after a tool icon is tapped (add to stack, save
 * for later, old stack, follow). On touch screens the icons' tooltips never
 * show, so the toast is what tells people what they just did.
 *
 * Adding a tool to one list takes it out of the others, and the old stack
 * unfollows (see `tool-list-state.ts`), so the description names what else
 * changed: otherwise another icon switches off with no explanation.
 */

export type ToolAction =
  | "add-stack"
  | "remove-stack"
  | "add-watchlist"
  | "remove-watchlist"
  | "add-old-stack"
  | "remove-old-stack"
  | "follow"
  | "unfollow";

/** The tool as it was before the action (from the query cache; may be missing). */
export type ToolBefore = Partial<
  Pick<Tool, "name" | "is_in_stack" | "is_in_watchlist" | "is_in_old_stack" | "is_followed">
>;

export const LIST_NAMES = {
  stack: "Active Stack",
  watchlist: "Saved for later",
  oldStack: "Old Stack",
} as const;

export function toolActionMessage(
  action: ToolAction,
  before: ToolBefore | undefined
): { title: string; description?: string } {
  const name = before?.name?.trim() || "Tool";
  const others = (lists: (keyof typeof LIST_NAMES)[]) =>
    lists
      .filter((list) =>
        list === "stack"
          ? before?.is_in_stack
          : list === "watchlist"
            ? before?.is_in_watchlist
            : before?.is_in_old_stack
      )
      .map((list) => `Removed from ${LIST_NAMES[list]}.`);
  const join = (parts: string[]) => (parts.length ? parts.join(" ") : undefined);

  switch (action) {
    case "add-stack":
      return {
        title: `${name} added to ${LIST_NAMES.stack}`,
        description: join(others(["watchlist", "oldStack"])),
      };
    case "add-watchlist":
      return {
        title: `${name} added to ${LIST_NAMES.watchlist}`,
        description: join(others(["stack", "oldStack"])),
      };
    case "add-old-stack":
      return {
        title: `${name} added to ${LIST_NAMES.oldStack}`,
        description: join([
          ...others(["stack", "watchlist"]),
          ...(before?.is_followed ? ["No longer following."] : []),
        ]),
      };
    case "remove-stack":
      return { title: `${name} removed from ${LIST_NAMES.stack}` };
    case "remove-watchlist":
      return { title: `${name} removed from ${LIST_NAMES.watchlist}` };
    case "remove-old-stack":
      return { title: `${name} removed from ${LIST_NAMES.oldStack}` };
    case "follow":
      return { title: `Now following ${name}` };
    case "unfollow":
      return { title: `Unfollowed ${name}` };
  }
}
