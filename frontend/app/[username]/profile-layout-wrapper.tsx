import { getUserFromUsername, getUserStats } from "@/lib/user";
import { getServerAuthState } from "@/lib/auth-server";
import { createClient } from "@/utils/supabase/server";
import { UserAvatar } from "@/components/user-avatar";
import { notFound } from "next/navigation";
import ProfileTabsInjector from "./profile-tabs-injector";
import { FollowButton } from "@/components/follow-button";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { Globe, Building2, MapPin, Linkedin, Twitter, Pencil } from "lucide-react";
import { VerifiedBadge } from "@/components/company/verified-badge";
import { CompanyAvatar } from "@/components/company/company-avatar";
import {
  getCompanyTeamPreview,
  getCompanyTools,
  getPersonCompanies,
  isVerified,
  type CompanySummary,
  type CompanyTool,
  type TeamMember,
} from "@/lib/company";
import { toolHref } from "@/lib/tool";

interface ProfileLayoutWrapperProps {
  username: string;
  children: React.ReactNode;
}

export default async function ProfileLayoutWrapper({ username, children }: ProfileLayoutWrapperProps) {
  // getUserFromUsername throws when the profile doesn't exist (404 from the
  // API). Treat any failure as "not found" so we render the 404 page instead of
  // a server-side exception.
  // Pass the viewer's session so the response carries is_following — without
  // it the Follow button below always renders as "Follow".
  const supabase = await createClient();
  const user = await getUserFromUsername(username, supabase).catch(() => null);

  if (!user) {
    notFound();
  }

  // Fetch profile stats (posts / followers / following). Fall back to zeros if
  // the request fails so the sidebar still renders.
  const stats = await getUserStats(username).catch(() => ({
    post_count: 0,
    follower_count: 0,
    following_count: 0,
    tools_followed_count: 0,
  }));

  // Check if user is authenticated and if this is their own profile
  const authState = await getServerAuthState();
  const currentUser = authState.status === 'authenticated' ? authState.user : null;
  const isOwnProfile = currentUser?.id === user.id;

  // Company pages: a company shows its team and the tools it makes; a person
  // shows the companies they work at. Only links both sides accepted come
  // back. A failed request just leaves the section out.
  const isCompany = user.account_type === "company";
  const verified = isCompany && isVerified(user);
  const noTeam = { users: [] as TeamMember[], total_count: 0 };
  const [team, companyTools, companies] = await Promise.all([
    isCompany ? getCompanyTeamPreview(username).catch(() => noTeam) : Promise.resolve(noTeam),
    isCompany ? getCompanyTools(username).catch((): CompanyTool[] => []) : Promise.resolve<CompanyTool[]>([]),
    isCompany ? Promise.resolve<CompanySummary[]>([]) : getPersonCompanies(username).catch((): CompanySummary[] => []),
  ]);

  // Normalize LinkedIn / X values into a link href + display label. Users can
  // enter either a full URL or just a handle.
  const linkedinHref = user.linkedin
    ? user.linkedin.startsWith("http")
      ? user.linkedin
      : `https://www.linkedin.com/in/${user.linkedin.replace(/^@/, "")}`
    : null;
  const linkedinLabel = user.linkedin
    ? user.linkedin.startsWith("http")
      ? user.linkedin.replace(/^https?:\/\//, "")
      : `@${user.linkedin.replace(/^@/, "")}`
    : "";

  const twitterHref = user.twitter
    ? user.twitter.startsWith("http")
      ? user.twitter
      : `https://x.com/${user.twitter.replace(/^@/, "")}`
    : null;
  const twitterLabel = user.twitter
    ? user.twitter.startsWith("http")
      ? user.twitter.replace(/^https?:\/\//, "")
      : `@${user.twitter.replace(/^@/, "")}`
    : "";

  const hasContactInfo =
    user.company ||
    user.location ||
    user.website ||
    linkedinHref ||
    twitterHref;

  return (
    <>
      {/* Inject tabs into navbar */}
      <ProfileTabsInjector username={user.username} />
      
      {/* Main content area with sidebar layout */}
      <div className="container mx-auto px-4 py-8 max-w-7xl">
        <div className="flex flex-col lg:flex-row gap-8">
          {/* User Info Panel - Left sidebar */}
          <div className="w-full lg:w-80 lg:flex-shrink-0">
            <div className="bg-card rounded-lg border p-6 sticky top-20">
              <div className="flex flex-col items-center text-center">
                <UserAvatar user={user} size="xl" className="mb-4" />
                <div className="flex items-center justify-center gap-1.5 mb-2">
                  <h1 className="text-2xl font-bold">
                    {user.display_name || user.username}
                  </h1>
                  {verified && <VerifiedBadge size={20} />}
                </div>
                <p className={`text-sm text-muted-foreground ${isCompany ? "mb-2" : "mb-4"}`}>@{user.username}</p>
                {isCompany && (
                  <span className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-muted px-2.5 py-1 text-xs font-medium">
                    <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Company
                  </span>
                )}

                {/* Follow button - only show if not own profile and user is authenticated */}
                {currentUser && !isOwnProfile && (
                  <div className="mb-4">
                    <FollowButton
                      userId={user.id}
                      size="sm"
                      initialFollowing={user.is_following ?? false}
                    />
                  </div>
                )}

                {/* Edit profile button - only on own profile */}
                {isOwnProfile && (
                  <div className="mb-4 w-full">
                    <Link href="/settings">
                      <Button variant="outline" size="sm" className="w-full">
                        <Pencil className="w-4 h-4 mr-2" />
                        Edit profile
                      </Button>
                    </Link>
                  </div>
                )}

                {/* Bio/Description */}
                {user.bio && (
                  <p className="text-muted-foreground text-sm mb-4 text-center whitespace-pre-wrap">
                    {user.bio}
                  </p>
                )}

                {/* Stats section */}
                <div className="w-full space-y-1">
                  <Link
                    href={`/${user.username}?tab=playbooks`}
                    className="flex justify-between text-sm rounded-md px-2 py-1.5 -mx-2 hover:bg-muted transition-colors"
                  >
                    <span className="text-muted-foreground">Posts</span>
                    <span className="font-medium">{stats.post_count}</span>
                  </Link>
                  <Link
                    href={`/${user.username}/followers`}
                    className="flex justify-between text-sm rounded-md px-2 py-1.5 -mx-2 hover:bg-muted transition-colors"
                  >
                    <span className="text-muted-foreground">Followers</span>
                    <span className="font-medium">{stats.follower_count}</span>
                  </Link>
                  <Link
                    href={`/${user.username}/following`}
                    className="flex justify-between text-sm rounded-md px-2 py-1.5 -mx-2 hover:bg-muted transition-colors"
                  >
                    <span className="text-muted-foreground">Following</span>
                    <span className="font-medium">{stats.following_count}</span>
                  </Link>
                  {isCompany && (
                    <Link
                      href={`/${user.username}/team`}
                      className="flex items-center justify-between gap-2 text-sm rounded-md px-2 py-1.5 -mx-2 hover:bg-muted transition-colors"
                    >
                      <span className="text-muted-foreground">Team</span>
                      <span className="flex items-center gap-2">
                        {team.users.length > 0 && (
                          <span className="flex -space-x-1.5" aria-hidden="true">
                            {team.users.map((m) => (
                              <CompanyAvatar
                                key={m.id}
                                name={m.display_name || m.username}
                                src={m.avatar_url}
                                size={22}
                                round
                                className="ring-2 ring-card"
                              />
                            ))}
                          </span>
                        )}
                        <span className="font-medium">{team.total_count}</span>
                      </span>
                    </Link>
                  )}
                  <Link
                    href={`/${user.username}/tools-followed`}
                    className="flex justify-between text-sm rounded-md px-2 py-1.5 -mx-2 hover:bg-muted transition-colors"
                  >
                    <span className="text-muted-foreground">Tools followed</span>
                    <span className="font-medium">
                      {stats.tools_followed_count ?? 0}
                    </span>
                  </Link>
                </div>

                {/* Company pages: tools it makes; or where a person works. */}
                {companyTools.length > 0 && (
                  <div className="w-full mt-6 pt-6 border-t text-left">
                    <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Tools we make
                    </h2>
                    <ul className="space-y-1">
                      {companyTools.map((t) => (
                        <li key={t.id}>
                          <Link
                            href={toolHref(t)}
                            className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                          >
                            <CompanyAvatar name={t.name} src={t.logo_url || null} size={28} />
                            <span className="truncate font-medium">{t.name}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {companies.length > 0 && (
                  <div className="w-full mt-6 pt-6 border-t text-left">
                    <h2 className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Works at
                    </h2>
                    <ul className="space-y-1">
                      {companies.map((c) => (
                        <li key={c.id}>
                          <Link
                            href={`/${c.username}`}
                            className="-mx-2 flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm hover:bg-muted"
                          >
                            <CompanyAvatar name={c.display_name || c.username} src={c.avatar_url} size={28} />
                            <span className="truncate font-medium">{c.display_name || c.username}</span>
                            {isVerified(c) && <VerifiedBadge size={15} />}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Contact / about info */}
                {hasContactInfo && (
                  <div className="w-full space-y-3 mt-6 pt-6 border-t text-left">
                    {user.company && (
                      <div className="flex items-center gap-2 text-sm">
                        <Building2 className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                        <span className="truncate">{user.company}</span>
                      </div>
                    )}
                    {user.location && (
                      <div className="flex items-center gap-2 text-sm">
                        <MapPin className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                        <span className="truncate">{user.location}</span>
                      </div>
                    )}
                    {user.website && (
                      <a
                        href={user.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 text-sm text-primary hover:underline"
                      >
                        <Globe className="w-4 h-4 flex-shrink-0" />
                        <span className="truncate">
                          {user.website.replace(/^https?:\/\//, "")}
                        </span>
                      </a>
                    )}
                    {linkedinHref && (
                      <a
                        href={linkedinHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 text-sm text-primary hover:underline"
                      >
                        <Linkedin className="w-4 h-4 flex-shrink-0" />
                        <span className="truncate">{linkedinLabel}</span>
                      </a>
                    )}
                    {twitterHref && (
                      <a
                        href={twitterHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-2 text-sm text-primary hover:underline"
                      >
                        <Twitter className="w-4 h-4 flex-shrink-0" />
                        <span className="truncate">{twitterLabel}</span>
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Content Panel - Right side */}
          <div className="flex-1 min-w-0">
            {children}
          </div>
        </div>
      </div>
    </>
  );
}