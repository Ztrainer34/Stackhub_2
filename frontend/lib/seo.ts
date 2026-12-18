import type { Metadata } from "next";

// The text search engines and AI answers see: page titles and descriptions.
// Agreed with Max on 28 Nov 2026. Say "GTM pros" or "GTMs", never "GTM teams": many users
// are freelancers.

export const SITE_URL = "https://stackhub.me";

export const TAGLINE = "Tool stacks and playbooks from GTM pros";

export const HOME_TITLE = `StackHub: ${TAGLINE.charAt(0).toLowerCase()}${TAGLINE.slice(1)}`;

export const SITE_DESCRIPTION =
  "Discover which tools GTM and marketing pros actually use, and how. Real stacks, step-by-step playbooks and tool comparisons from the people who run them.";

/** Pages that are private or useless in search results. Links on them are still followed. */
export const NOINDEX: Metadata["robots"] = { index: false, follow: true };

/** Google shows about this many characters of a description. */
const MAX_DESCRIPTION = 160;

/** Cuts text to fit a description, at a word boundary, with an ellipsis. */
export function fitDescription(text: string, max: number = MAX_DESCRIPTION): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max / 2 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.]+$/, "")}…`;
}

/** "A", "A and B", "A, B and C". */
function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * Up to 4 tools are all named. Past that, the first 3 and a count, because 10
 * names would run past what Google shows: "A, B, C and 7 more tools".
 */
export function toolList(names: string[]): string {
  if (names.length <= 4) return joinNames(names);
  const rest = names.length - 3;
  return `${names.slice(0, 3).join(", ")} and ${rest} more tools`;
}

// ---------------------------------------------------------------------------
// Tool pages
// ---------------------------------------------------------------------------

export function toolTitle(name: string): string {
  return `${name} playbooks and real stacks | StackHub`;
}

/** The vendor's own description is not used: its quality varies too much. */
export function toolDescription(tool: {
  name: string;
  categories?: { name: string }[];
  active_stack_count?: number;
}): string {
  // The first category is the main one.
  const main = tool.categories?.[0]?.name;
  const subject = main ? `${tool.name} for ${main}` : tool.name;
  const n = tool.active_stack_count ?? 0;
  if (n <= 0) {
    return `See how GTM pros use ${subject}: real stacks and the playbooks behind them.`;
  }
  const stacks = n === 1 ? "1 real stack" : `${n} real stacks`;
  return `See how GTM pros use ${subject}: ${stacks} and the playbooks behind them.`;
}

// ---------------------------------------------------------------------------
// Playbooks and comparisons
// ---------------------------------------------------------------------------

/** For a post whose author left the goal empty. */
export function postFallbackDescription(post: {
  type: "playbook" | "comparison" | "alternatives";
  tools?: { id?: string; name: string }[];
  subject_tool_id?: string | null;
}, authorName: string): string {
  const names = (post.tools ?? []).map((t) => t.name);
  if (post.type === "alternatives") {
    const subject = (post.tools ?? []).find((t) => t.id && t.id === post.subject_tool_id);
    const others = (post.tools ?? []).filter((t) => t !== subject).map((t) => t.name);
    if (subject && others.length > 0) {
      return `${authorName}'s alternatives to ${subject.name}: ${toolList(others)}.`;
    }
    return `Tool alternatives by ${authorName} on StackHub.`;
  }
  if (names.length === 0) {
    return `A ${post.type} by ${authorName} on StackHub.`;
  }
  if (post.type === "comparison") {
    return `${authorName} compares ${toolList(names)}.`;
  }
  return `A playbook by ${authorName} using ${toolList(names)}.`;
}

// ---------------------------------------------------------------------------
// Profiles
// ---------------------------------------------------------------------------

export function profileName(user: { username: string; display_name?: string }): string {
  return user.display_name?.trim() || user.username;
}

export function profileTitle(name: string): string {
  return `${name}'s tool stack and playbooks | StackHub`;
}

export function profileDescription(user: { username: string; display_name?: string; bio?: string }): string {
  const bio = user.bio?.trim();
  if (bio) return fitDescription(bio);
  return `See the tools ${profileName(user)} uses every day and the playbooks they've shared on StackHub.`;
}

// ---------------------------------------------------------------------------
// Alternatives pages (/tool/{slug}/alternatives)
// ---------------------------------------------------------------------------

export function alternativesPageTitle(toolName: string): string {
  return `${toolName} alternatives used by real teams | StackHub`;
}

export function alternativesPageDescription(toolName: string, similarNames: string[]): string {
  if (similarNames.length === 0) {
    return `Alternatives to ${toolName} picked by GTM and marketing pros, with the playbooks behind them.`;
  }
  return fitDescription(
    `Alternatives to ${toolName}: ${toolList(similarNames.slice(0, 5))}. See which ones GTM pros run in their stacks, and the playbooks behind them.`,
  );
}
