// Explore stacks (/stacks): settings in one place.

/**
 * "Saved for later" in the "Look in" chips. Off: profiles called that list
 * private until Nov 2026, so searching it is not on yet. Flip this and
 * `savedListIsPublic` in backend/internal/stack/explore.go together.
 */
export const SHOW_SAVED_FOR_LATER = false;

/** Results per page. The backend allows up to 48. */
export const EXPLORE_PAGE_SIZE = 24;

/** Tool logos on a card before the "+N". */
export const EXPLORE_LOGOS_SHOWN = 6;

/** Tools plus categories in one search (the backend refuses more). */
export const MAX_CONDITIONS = 10;

/*
 * Not built yet, on purpose (see the dev notes and the design canvas):
 * - Role, Location and Switched tools: Recruiter / Pro filters, hidden at launch.
 * - Experience level per tool (Beginner, Intermediate, Advanced, Expert): no
 *   data yet.
 * - Custom stacks: the feature does not exist yet.
 */
