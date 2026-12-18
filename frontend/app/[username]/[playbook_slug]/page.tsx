import VisitorActions from "./VisitorActions";
import Link from "next/link";
import { getPostWithRedirectInfo, getPostContent, getPostDraftContent, postSubject } from "@/lib/post";
import { toolHref } from "@/lib/tool";
import { Separator } from "@/components/ui/separator";
import { getUserFromUsername } from "@/lib/user";
import { getServerAuthState } from "@/lib/auth-server";
import { UserAvatar } from "@/components/user-avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import PostComments from "@/components/post-comments";
import { createClient } from "@/utils/supabase/server";
import { notFound, permanentRedirect } from "next/navigation";
import ContentViewer from "./ContentViewer";
import { to } from "@/lib/error-handling";
import { DEFAULT_OG_IMAGE } from "@/lib/og";
import { NOT_FOUND_METADATA } from "@/lib/not-found-metadata";
import { RenamePostDialog } from "@/components/rename-post-dialog";
import PostActionsMenu from "@/components/post-actions-menu";
import { PostTools } from "@/components/post-tools";
import { Clock } from "lucide-react";
import { formatUpdatedDate } from "@/lib/format-updated-date";
import type { Metadata } from "next";
import { fitDescription, postFallbackDescription, profileName } from "@/lib/seo";
import { JsonLd } from "@/components/json-ld";
import { postJsonLd } from "@/lib/json-ld";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ username: string; playbook_slug: string }>;
}): Promise<Metadata> {
  const { username, playbook_slug } = await params;

  const supabase = await createClient();
  
  const [error, results] = await to(Promise.all([
    getUserFromUsername(username),
    getPostWithRedirectInfo(username, playbook_slug, supabase),
  ]));

  if (error) {
    return NOT_FOUND_METADATA;
  }

  const [author, postResponse] = results;
  const post = postResponse.post;

  const title = `${post.name} by ${author.username} | StackHub`;
  const description = post.description
    ? fitDescription(post.description)
    : postFallbackDescription(post, profileName(author));
  const url = `https://stackhub.me/${username}/${playbook_slug}`;  // const imageUrl = await userAvatarUrl(author);

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url,
      siteName: "StackHub",
      locale: "en_US",
      type: "article",
      images: [DEFAULT_OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [DEFAULT_OG_IMAGE.url],
    },
    alternates: {
      canonical: url,
    },
  };
}

// Hidden until posting a comment works.
const SHOW_COMMENTS: boolean = false;

export default async function PlaybookPage({
  params,
}: {
  params: Promise<{ username: string; playbook_slug: string }>;
}) {
  const { username, playbook_slug } = await params;

  const supabase = await createClient();

  const [error, results] = await to(Promise.all([
    getUserFromUsername(username),
    getPostWithRedirectInfo(username, playbook_slug, supabase),
  ]));

  if (error) {
    notFound();
  }

  const [author, postResponse] = results;
  
  // Handle redirect if needed
  if (postResponse.redirected && postResponse.canonical_slug) {
    permanentRedirect(`/${username}/${postResponse.canonical_slug}`);
  }
  
  const post = postResponse.post;

  const [postContentError, postContent] = await to(getPostContent(post.id, supabase));

  if (postContentError) {
    notFound();
  }

  const { data: { user } } = await supabase.auth.getUser();
  const isAuthenticated = !!user;

  const authorPageUrl = `/${author.username}`;

  const authState = await getServerAuthState();
  const isOwned = authState.status === 'authenticated' && (author.id === authState.user.id);

  // Fetch draft content if user owns the post
  let draftContent: string | null = null;
  if (isOwned) {
    const [draftError, draft] = await to(getPostDraftContent(post.id, supabase));
    if (!draftError) {
      draftContent = draft;
    }
  }

  const updatedDate = formatUpdatedDate(post.updated_at);

  // Only a published post is public: a draft the owner is viewing is not marked up.
  const description = post.description
    ? fitDescription(post.description)
    : postFallbackDescription(post, profileName(author));

  return (
    <div>
      {post.is_published && (
        <JsonLd data={postJsonLd(post, author, description, `/${username}/${playbook_slug}`)} />
      )}
      <div className="flex w-full justify-center">
        <div className="max-w-screen-md w-full p-6 flex flex-col gap-5">
          <div className="flex items-center gap-3">
            <h1 className="scroll-m-20 text-4xl font-extrabold tracking-tight lg:text-5xl">
              {post.name}
            </h1>
            {isOwned && (
              <RenamePostDialog post={post} />
            )}
          </div>

          <p>
            {post.description}
          </p>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Link href={authorPageUrl}>
                <UserAvatar user={author} />
              </Link>

              <Link href={authorPageUrl}>
                {author.username}
              </Link>

            </div>
            <div className="flex items-center gap-2">
              {isOwned && (
                <>
                  <a href={`/${username}/${playbook_slug}/edit`}>
                    <Button variant="outline">Edit</Button>
                  </a>
                  <PostActionsMenu post={post} />
                </>
              )}
              <VisitorActions post={post} isAuthenticated={isAuthenticated} />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Badge variant="outline" className="p-2">{post.type === "alternatives" ? "alternative" : post.type}</Badge>
            {postSubject(post) && (
              <Link href={toolHref(postSubject(post)!)} className="text-sm text-muted-foreground hover:underline">
                Alternatives to {postSubject(post)!.name}
              </Link>
            )}
            {updatedDate && (
              <span className="flex items-center gap-1 text-sm text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                Last updated {updatedDate}
              </span>
            )}
          </div>

          <PostTools tools={post.tools} type={post.type} />

          <Separator />

          <ContentViewer
            publishedContent={postContent}
            draftContent={draftContent}
            isOwned={isOwned}
            isPublished={post.is_published}
            lastPublishedAt={post.last_publish}
            lastDraftUpdateAt={post.last_draft_update}
          />

          {SHOW_COMMENTS && (
            <PostComments postId={post.id} isAuthenticated={isAuthenticated} />
          )}

          <div>
            
          </div>
        </div>
      </div>
    </div>
  );
}
