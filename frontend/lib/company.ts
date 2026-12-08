import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchApi, fetchApiAuthenticated } from "@/lib/api";
import { apiPath } from "@/lib/api-path";

/**
 * Company pages (docs/plans/company-pages.md). A profile is a person or a
 * company; a company gets a verified badge (company_verified_at) only once a
 * StackHub admin has approved it. Team and tool links are accepted by both
 * sides before they show anywhere.
 */

export type AccountType = "person" | "company";

/** A company page as it appears in lists ("Works at", "Made by", pickers). */
export interface CompanySummary {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  company_verified_at?: string | null;
}

export interface TeamMember {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
}

export interface CompanyTool {
  id: string;
  name: string;
  description?: string | null;
  logo_url: string;
}

export type LinkStatus = "pending" | "accepted";

export interface ManagedMember extends TeamMember {
  role: "member" | "manager";
  status: LinkStatus;
  /** Who asked: the company (an invite) or the person (a join request). */
  requested_side: "company" | "person";
  created_at: string;
}

export interface ManagedToolLink {
  id: string;
  name: string;
  logo_url: string;
  status: LinkStatus;
  requested_side: "company" | "tool";
  created_at: string;
}

export interface ManageView {
  members: ManagedMember[];
  tools: ManagedToolLink[];
}

export interface MyMembership extends CompanySummary {
  role: "member" | "manager";
  status: LinkStatus;
  requested_side: "company" | "person";
}

export interface ToolCompanyLink extends CompanySummary {
  status: LinkStatus;
  requested_side: "company" | "tool";
  created_at: string;
}

export interface PendingVerification {
  id: string;
  username: string;
  display_name: string;
  avatar_url?: string | null;
  website?: string | null;
  website_domain: string;
  email_domain_match: boolean;
  requested_at: string;
  manager_count: number;
}

export function isVerified(c: { company_verified_at?: string | null }): boolean {
  return !!c.company_verified_at;
}

async function okOrThrow(resp: Response, fallback: string): Promise<Response> {
  if (!resp.ok) {
    const text = (await resp.text()).trim();
    throw new Error(text || fallback);
  }
  return resp;
}

async function getJSON<T>(resp: Response, fallback: string): Promise<T> {
  return (await (await okOrThrow(resp, fallback)).json()) as T;
}

// --- Public reads (no session needed) -------------------------------------

/** The first few team members and the total, for the profile sidebar. */
export async function getCompanyTeamPreview(
  username: string,
  limit = 5,
): Promise<{ users: TeamMember[]; total_count: number }> {
  return getJSON(
    await fetchApi(`${apiPath`/user/${username}/team`}?limit=${limit}`, { cache: "no-store" }),
    "Could not load the team",
  );
}

export async function getPersonCompanies(username: string): Promise<CompanySummary[]> {
  return getJSON(await fetchApi(apiPath`/user/${username}/companies`, { cache: "no-store" }), "Could not load companies");
}

export async function getCompanyTools(username: string): Promise<CompanyTool[]> {
  return getJSON(await fetchApi(apiPath`/user/${username}/company-tools`, { cache: "no-store" }), "Could not load tools");
}

export async function getToolCompanies(toolId: string): Promise<CompanySummary[]> {
  return getJSON(await fetchApi(apiPath`/tool/${toolId}/companies`), "Could not load companies");
}

export async function autocompleteCompany(query: string): Promise<CompanySummary[]> {
  return getJSON(
    await fetchApi(`/company/autocomplete?q=${encodeURIComponent(query)}`),
    "Could not search companies",
  );
}

// --- Signed-in caller -----------------------------------------------------

const json = (body: unknown): RequestInit => ({
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export async function setAccountType(sb: SupabaseClient, accountType: AccountType): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, "/me/account-type", { method: "PUT", ...json({ account_type: accountType }) }),
    "Could not change the account type",
  );
}

export async function getMyCompanies(sb: SupabaseClient): Promise<MyMembership[]> {
  return getJSON(await fetchApiAuthenticated(sb, "/me/companies"), "Could not load your companies");
}

export async function getManagedCompanies(sb: SupabaseClient): Promise<CompanySummary[]> {
  return getJSON(await fetchApiAuthenticated(sb, "/me/managed-companies"), "Could not load companies");
}

export async function requestVerification(sb: SupabaseClient, companyId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/verification`, { method: "POST" }),
    "Could not request verification",
  );
}

export async function getManageView(sb: SupabaseClient, companyId: string): Promise<ManageView> {
  return getJSON(await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/manage`), "Could not load the team");
}

export async function inviteMember(sb: SupabaseClient, companyId: string, username: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/members`, { method: "POST", ...json({ username }) }),
    "Could not send the invite",
  );
}

export async function joinCompany(sb: SupabaseClient, companyId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/join`, { method: "POST" }),
    "Could not send the request",
  );
}

export async function acceptMember(sb: SupabaseClient, companyId: string, personId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/members/${personId}/accept`, { method: "POST" }),
    "Could not accept",
  );
}

export async function removeMember(sb: SupabaseClient, companyId: string, personId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/members/${personId}`, { method: "DELETE" }),
    "Could not remove",
  );
}

export async function setMemberRole(
  sb: SupabaseClient,
  companyId: string,
  personId: string,
  role: "member" | "manager",
): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/members/${personId}/role`, {
      method: "PUT",
      ...json({ role }),
    }),
    "Could not change the role",
  );
}

export async function proposeToolLink(sb: SupabaseClient, companyId: string, toolId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/tools/${toolId}`, { method: "POST" }),
    "Could not propose the link",
  );
}

export async function acceptToolLink(sb: SupabaseClient, companyId: string, toolId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/tools/${toolId}/accept`, { method: "POST" }),
    "Could not accept the link",
  );
}

export async function removeToolLink(sb: SupabaseClient, companyId: string, toolId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/company/${companyId}/tools/${toolId}`, { method: "DELETE" }),
    "Could not unlink",
  );
}

export async function getToolCompanyLinks(sb: SupabaseClient, toolId: string): Promise<ToolCompanyLink[]> {
  return getJSON(await fetchApiAuthenticated(sb, apiPath`/tool/${toolId}/company-links`), "Could not load company links");
}

// --- Admin (the backend enforces RequireAdmin) ----------------------------

export async function getPendingVerifications(sb: SupabaseClient): Promise<PendingVerification[]> {
  return getJSON(await fetchApiAuthenticated(sb, "/admin/company-verifications"), "Could not load verifications");
}

export async function approveVerification(sb: SupabaseClient, profileId: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/admin/company-verifications/${profileId}/approve`, { method: "POST" }),
    "Could not approve",
  );
}

export async function rejectVerification(sb: SupabaseClient, profileId: string, reason: string): Promise<void> {
  await okOrThrow(
    await fetchApiAuthenticated(sb, apiPath`/admin/company-verifications/${profileId}/reject`, {
      method: "POST",
      ...json({ reason }),
    }),
    "Could not reject",
  );
}
