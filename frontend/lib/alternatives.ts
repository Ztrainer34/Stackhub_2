import { fetchApi } from "@/lib/api";
import { apiPath } from "@/lib/api-path";

/** One entry of GET /tool/{id}/alternatives: a visible tool sharing a subcategory. */
export interface SimilarTool {
  id: string;
  name: string;
  description: string | null;
  logo_url: string;
  /** Shares the tool's main subcategory (these come first). */
  shares_main_category: boolean;
  /** Active stacks holding it, test accounts left out. */
  stack_count: number;
  /** Published posts naming it, test accounts left out. */
  playbook_count: number;
}

/** Up to 10, main subcategory first, then by stack count. */
export async function getSimilarTools(toolId: string): Promise<SimilarTool[]> {
  const resp = await fetchApi(apiPath`/tool/${toolId}/alternatives`);
  if (!resp.ok) throw new Error(`Failed to get similar tools: ${resp.status}`);
  const body = (await resp.json()) as { tools: SimilarTool[] };
  return body.tools ?? [];
}

/** Below this many similar tools, and with no post, the page is too thin to index. */
export const MIN_SIMILAR_TOOLS_TO_INDEX = 3;

/**
 * Whether search engines may index /tool/{slug}/alternatives. A hidden tool's
 * page never is (like its tool page), and a page with almost nothing on it is
 * not either: hundreds of empty "alternatives to X" pages would read as thin
 * content and drag the whole site down.
 */
export function alternativesPageIndexable({
  isHidden,
  similarCount,
  postCount,
}: {
  isHidden: boolean;
  similarCount: number;
  postCount: number;
}): boolean {
  if (isHidden) return false;
  return similarCount >= MIN_SIMILAR_TOOLS_TO_INDEX || postCount > 0;
}

export function alternativesHref(toolPath: string): string {
  return `${toolPath}/alternatives`;
}
