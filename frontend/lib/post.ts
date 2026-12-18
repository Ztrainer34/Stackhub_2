import { fetchApi, fetchApiAuthenticated } from "./api";
import type { SupabaseClient } from '@supabase/supabase-js';
import { apiPath } from "@/lib/api-path";

export interface PostTool {
  id: string;
  name: string;
  logo_url: string;
  is_ticket: boolean;
}

// "combo" was removed: it meant a playbook about several tools, which a
// playbook now simply is. Existing combos were reclassified by migration.
// "alternatives" is "Alternatives to X": one subject tool (subject_tool_id)
// and at least two tools to use instead.
export type PostType = "playbook" | "comparison" | "alternatives"

/** How a type is named on its own ("Playbook", "Comparison", "Alternative"). */
export const postTypeLabels = {
  playbook: "Playbook",
  comparison: "Comparison",
  alternatives: "Alternative",
} as const satisfies Record<PostType, string>;

export function postTypeLabel(type: PostType): string {
  return postTypeLabels[type] ?? type;
}

/** The default title of an alternatives post, until the author edits it. */
export function alternativesTitle(subjectName: string): string {
  return `Alternatives to ${subjectName}`;
}

// The post's `description` is called its "goal" everywhere it is edited: the
// creation form and the rename dialog share this wording and limit.
export const MAX_GOAL_LENGTH = 500;

export const goalPlaceholders = {
  playbook:
    "e.g. Know from which company your website visitors come from thanks to Hubspot",
  comparison:
    "e.g. Decide whether HubSpot or Pipedrive is the better CRM for a small sales team",
  alternatives:
    "e.g. Find a cheaper CRM than HubSpot that still handles email sequences",
} as const satisfies Record<PostType, string>;

export function goalLabel(type: PostType): string {
  return `Goal of this ${postTypeLabel(type)}`;
}

export interface PostCategory {
  id: number;
  name: string;
  slug: string;
  /** Empty for a category that has no parent. */
  parent_name: string;
  parent_slug: string;
}

export interface Post {
  id: string;
  type: PostType;
  name: string;
  slug: string;
  author_id: string;
  author_username: string;
  description: string;
  tools: PostTool[];
  /** Worked out from the post's tools, main one first (at most 3). */
  categories?: PostCategory[];
  created_at: string;
  updated_at: string;
  last_publish: string;
  last_draft_update: string;
  is_starred: boolean;
  is_published: boolean;
  /** Alternatives posts only: the tool they are alternatives to (also in tools). */
  subject_tool_id?: string | null;
}

/** The tool an alternatives post is about, if it is one and the tool is listed. */
export function postSubject(post: Pick<Post, "type" | "tools" | "subject_tool_id">): PostTool | undefined {
  if (post.type !== "alternatives" || !post.subject_tool_id) return undefined;
  return (post.tools ?? []).find((tool) => tool && tool.id === post.subject_tool_id);
}

export interface PaginatedPostsResponse {
  posts: Post[];
  page: number;
  limit: number;
  total_count: number;
  total_pages: number;
}

export interface PostTypeCounts {
  all_count: number;
  playbook_count: number;
  comparison_count: number;
  alternatives_count: number;
}

export interface BrowsePostsResponse extends PaginatedPostsResponse {
  counts: PostTypeCounts;
}

export async function listPublishedPosts(params: {
  type?: string;
  q?: string;
  sort?: string;
  tool?: string;
  /** A category slug; a parent's slug includes its subcategories. */
  category?: string;
  /** Alternatives posts about this tool id. */
  subject?: string;
  page?: number;
  limit?: number;
  /** Without the test accounts, for curated blocks. */
  showcase?: boolean;
}): Promise<BrowsePostsResponse> {
  const search = new URLSearchParams();
  if (params.type && params.type !== "all") search.set("type", params.type);
  if (params.q) search.set("q", params.q);
  if (params.sort) search.set("sort", params.sort);
  if (params.tool) search.set("tool", params.tool);
  if (params.category) search.set("category", params.category);
  if (params.subject) search.set("subject", params.subject);
  if (params.showcase) search.set("showcase", "1");
  search.set("page", String(params.page ?? 1));
  search.set("limit", String(params.limit ?? 20));

  const resp = await fetchApi(`/posts?${search.toString()}`);

  if (!resp.ok) throw new Error("Failed to list posts");

  return (await resp.json()) as BrowsePostsResponse;
}

export interface ToolFacet {
  id: string;
  name: string;
  logo_url: string;
  post_count: number;
}

export async function getPostToolFacets(limit: number = 20): Promise<ToolFacet[]> {
  const resp = await fetchApi(`/posts/tool-facets?limit=${limit}`);

  if (!resp.ok) throw new Error("Failed to get tool facets");

  return (await resp.json()) as ToolFacet[];
}

/** A parent category with how many published posts fall under it. */
export interface CategoryFacet {
  id: number;
  name: string;
  slug: string;
  post_count: number;
}

export async function getPostCategoryFacets(limit: number = 20): Promise<CategoryFacet[]> {
  const resp = await fetchApi(`/posts/category-facets?limit=${limit}`);

  if (!resp.ok) throw new Error("Failed to get category facets");

  return (await resp.json()) as CategoryFacet[];
}

export interface PostComment {
  id: string;
  post_id: string;
  commenter_id: string;
  content: string;
  updated_at: string;
}

export interface PostResponse {
  post: Post;
  redirected: boolean;
  canonical_slug?: string;
}

export async function getPost(
  username: string,
  postSlug: string,
  supabaseClient?: SupabaseClient
): Promise<Post> {
  const resp = supabaseClient 
    ? await fetchApiAuthenticated(supabaseClient, apiPath`/user/${username}/posts/${postSlug}`)
    : await fetchApi(apiPath`/user/${username}/posts/${postSlug}`);

  if (!resp.ok) throw new Error("Could not get post");

  const response = (await resp.json()) as PostResponse;
  return response.post;
}

export async function getPostWithRedirectInfo(
  username: string,
  postSlug: string,
  supabaseClient?: SupabaseClient
): Promise<PostResponse> {
  const resp = supabaseClient 
    ? await fetchApiAuthenticated(supabaseClient, apiPath`/user/${username}/posts/${postSlug}`)
    : await fetchApi(apiPath`/user/${username}/posts/${postSlug}`);

  if (!resp.ok) throw new Error("Could not get post");

  return (await resp.json()) as PostResponse;
}

export async function getPostContent(postId: string, supabaseClient: SupabaseClient): Promise<string | null> {
  // Signed in: the API hides an unpublished post's content from everyone but its author.
  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/content`);

  // Special no-content status
  if (resp.status === 204) return null;

  if (!resp.ok) throw new Error("Could not get post content");

  return await resp.text();
}

export async function getPostDraftContent(postId: string, supabaseClient: SupabaseClient): Promise<string> {
  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/draft`);

  if (!resp.ok) throw new Error("Could not get draft content");

  return await resp.text();
}

export async function listUserPosts(username: string, page: number = 1, limit: number = 20, postType: PostType | "" = "", supabaseClient: SupabaseClient): Promise<PaginatedPostsResponse> {
  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/user/${username}/posts?page=${page}&limit=${limit}&type=${postType}`);

  if (!resp.ok) throw new Error("Failed to get user posts");

  return (await resp.json()) as PaginatedPostsResponse;
}

export interface PostCounts {
  published: number;
  drafts: number;
  waiting: number;
  rejected: number;
}

export async function getUserPostCounts(username: string, postType: PostType | "" = "", supabaseClient: SupabaseClient): Promise<PostCounts> {
  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/user/${username}/post-counts?type=${postType}`);

  if (!resp.ok) throw new Error("Failed to get post counts");

  return (await resp.json()) as PostCounts;
}

export async function listUserPostsByStatus(username: string, status: "waiting" | "rejected" | "all", postType: PostType | "" = "", page: number = 1, limit: number = 20, supabaseClient: SupabaseClient): Promise<PaginatedPostsResponse> {
  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/user/${username}/approval-posts?status=${status}&type=${postType}&page=${page}&limit=${limit}`);

  if (!resp.ok) throw new Error("Failed to get posts");

  return (await resp.json()) as PaginatedPostsResponse;
}

export async function listUserStarredPosts(username: string, page: number = 1, limit: number = 20, supabaseClient: SupabaseClient): Promise<PaginatedPostsResponse> {
  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/user/${username}/starred?page=${page}&limit=${limit}`);

  if (!resp.ok) throw new Error("Failed to list user stared posts");

  return (await resp.json()) as PaginatedPostsResponse;
}

export async function getUserKeyPlaybooks(
  username: string
): Promise<{ posts: Post[] }> {
  const resp = await fetchApi(
    `/user/${encodeURIComponent(username)}/key-playbooks`
  );

  if (!resp.ok) throw new Error("Failed to fetch key playbooks");

  return (await resp.json()) as { posts: Post[] };
}

export async function setKeyPlaybooks(
  supabaseClient: SupabaseClient,
  postIds: string[]
): Promise<void> {
  const resp = await fetchApiAuthenticated(supabaseClient, `/user/key-playbooks`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ post_ids: postIds }),
  });

  if (!resp.ok) throw new Error("Failed to update key playbooks");
}

export async function listPosts(): Promise<Post[] | null> {
  const resp = await fetchApi("/post");

  if (!resp.ok) return null;

  return (await resp.json()) as Post[];
}

export async function listPostComments(
  postId: string
): Promise<PostComment[] | null> {
  const resp = await fetchApi(apiPath`/post/${postId}/comment`);

  if (!resp.ok) throw new Error("Failed to retrieve comments");

  return (await resp.json()) as PostComment[];
}

export async function createPostComment(
  postId: string,
  content: string,
  supabaseClient: SupabaseClient,
): Promise<void> {
  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/comment`);
  if (!resp.ok) throw new Error("Failed to create comment")
}

export async function removePostComment(commentId: string, supabaseClient: SupabaseClient): Promise<void> {
  const resp = await fetchApiAuthenticated(supabaseClient, `/comment/${commentId}}`, {
    method: "DELETE",
  });
  if (!resp.ok) throw new Error("Failed to delete comment")
}

export async function updatePostComment(
  commentId: string,
  content: string,
  supabaseClient: SupabaseClient
): Promise<PostComment | null> {
  const resp = await fetchApiAuthenticated(supabaseClient, `/comment/${commentId}}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      content: content,
    }),
  });

  if (!resp.ok) throw new Error("Could not update comment");

  return (await resp.json()) as PostComment;
}

// Not used atm
export async function uploadPostmedia(postId: string, file: File, supabaseClient: SupabaseClient) : Promise<string> {
  const formData = new FormData();
  formData.append('image', file);

  const resp = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/upload`, {
    method: "POST",
    body: formData,
  });

  if (!resp.ok) throw new Error("Could not upload post media");

  return (await resp.json()).url;
}

export async function starPost(supabaseClient: SupabaseClient, postId: string): Promise<void> {
  const response = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/star`, {
    method: "PUT",
  });

  if (!response.ok) throw new Error("Failed to star post");
}

export async function unstarPost(supabaseClient: SupabaseClient, postId: string): Promise<void> {
  const response = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/star`, {
    method: "DELETE",
  });

  if (!response.ok) throw new Error("Failed to unstar post");
}

export interface RenamePostData {
  name: string;
  description: string;
}

export interface RenamePostResponse {
  new_slug: string;
}

export async function renamePost(
  supabaseClient: SupabaseClient, 
  postId: string, 
  data: RenamePostData
): Promise<RenamePostResponse> {
  const response = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/rename`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || "Failed to rename post");
  }

  return (await response.json()) as RenamePostResponse;
}

export async function updatePostTools(
  supabaseClient: SupabaseClient,
  postId: string,
  data: {
    tools: string[];
    ticket_ids: string[];
    suggested_tools: { name: string; description: string; website: string; categories: number[] }[];
    /** Alternatives posts only: a new subject, which must be in tools. */
    subject_tool_id?: string;
  }
): Promise<{ tools: PostTool[] }> {
  const response = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/tools`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(errorText || "Failed to update tools");
  }

  return (await response.json()) as { tools: PostTool[] };
}

export async function publishPost(
  supabaseClient: SupabaseClient,
  postId: string, 
) {
  const response = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/publish`, {
    method: "POST",
  });
  if (!response.ok) {
    throw new Error("Failed to publish post");
  }
}

export async function unpublishPost(
  supabaseClient: SupabaseClient, 
  postId: string, 
) {
  // POST: the backend no longer accepts a GET for a state change.
  const response = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}/unpublish`, {
    method: "POST",
  })

  if (!response.ok) {
    throw new Error("Failed to unpublish post");
  }
}

export async function deletePost(
  supabaseClient: SupabaseClient, 
  postId: string, 
) {
  const response = await fetchApiAuthenticated(supabaseClient, apiPath`/post/${postId}`, {
    method: "DELETE",
  })

  if (!response.ok) {
    throw new Error("Failed to delete post");
  }
}
