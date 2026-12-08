"use client";

import { FormEvent, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CompanyAvatar } from "@/components/company/company-avatar";
import { VerifiedBadge } from "@/components/company/verified-badge";
import { createClient } from "@/utils/supabase/client";
import { autocompleteTool } from "@/lib/tool";
import { isVerified, type CompanySummary, type ManagedMember } from "@/lib/company";
import {
  useAcceptMember,
  useAcceptToolLink,
  useInviteMember,
  useManageView,
  useProposeToolLink,
  useRemoveMember,
  useRemoveToolLink,
  useSetMemberRole,
} from "@/lib/queries/use-company";

interface ToolHit {
  id: string;
  name: string;
  logo_url?: string | null;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2 mt-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground first:mt-0">
      {children}
    </h3>
  );
}

/**
 * The Company tab: what a company's managers handle. The company's own login
 * is always a manager; accepted members with the manager role are too.
 */
export function CompanyTab({ companies, viewerId }: { companies: CompanySummary[]; viewerId: string }) {
  const [selected, setSelected] = useState(companies[0]?.id);
  const company = companies.find((c) => c.id === selected) ?? companies[0];
  if (!company) return null;

  return (
    <div className="space-y-6">
      {companies.length > 1 && (
        <div className="flex flex-wrap items-center gap-3">
          <Label htmlFor="company-picker">Company page</Label>
          <Select value={company.id} onValueChange={setSelected}>
            <SelectTrigger id="company-picker" className="w-72">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {companies.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.display_name || c.username}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <TeamCard company={company} viewerId={viewerId} />
      <ToolLinksCard company={company} />
    </div>
  );
}

function MemberRow({ m, viewerId, children }: {
  m: ManagedMember;
  viewerId: string;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-3 py-2.5">
      <CompanyAvatar name={m.display_name || m.username} src={m.avatar_url} size={36} round />
      <span className="min-w-0 flex-1 text-sm">
        <span className="font-medium">{m.display_name || m.username}</span>{" "}
        <span className="text-muted-foreground">@{m.username}</span>
        {m.id === viewerId && <span className="text-muted-foreground"> (you)</span>}
      </span>
      {children}
    </li>
  );
}

function TeamCard({ company, viewerId }: { company: CompanySummary; viewerId: string }) {
  const view = useManageView(company.id);
  const invite = useInviteMember();
  const accept = useAcceptMember();
  const remove = useRemoveMember();
  const setRole = useSetMemberRole();
  const [username, setUsername] = useState("");

  const members = view.data?.members ?? [];
  const joinRequests = members.filter((m) => m.status === "pending" && m.requested_side === "person");
  const invites = members.filter((m) => m.status === "pending" && m.requested_side === "company");
  const accepted = members.filter((m) => m.status === "accepted");
  const ids = (m: ManagedMember) => ({ companyId: company.id, personId: m.id });

  const onInvite = (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim()) return;
    invite.mutate({ companyId: company.id, username }, { onSuccess: () => setUsername("") });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Team
          <span className="text-sm font-normal text-muted-foreground">
            · {company.display_name || company.username}
          </span>
          {isVerified(company) && <VerifiedBadge size={16} />}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-4 text-sm text-muted-foreground">
          Invite people by username. They join once they accept. Managers can
          invite, accept requests and link tools.
        </p>
        <form onSubmit={onInvite} className="mb-2 flex flex-wrap gap-2">
          <Label htmlFor="invite-username" className="sr-only">Username</Label>
          <Input
            id="invite-username"
            placeholder="@username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="min-w-0 flex-1"
            autoComplete="off"
          />
          <Button type="submit" disabled={invite.isPending}>Invite</Button>
        </form>

        {view.isLoading && <p className="py-4 text-sm text-muted-foreground">Loading…</p>}
        {view.error && <p className="py-4 text-sm text-red-700">{(view.error as Error).message}</p>}

        {!view.isLoading && (
          <>
            <SectionLabel>Waiting for you</SectionLabel>
            {joinRequests.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing waiting.</p>
            ) : (
              <ul className="divide-y">
                {joinRequests.map((m) => (
                  <MemberRow key={m.id} m={m} viewerId={viewerId}>
                    <span className="text-sm text-muted-foreground">asks to join</span>
                    <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate(ids(m))}>Accept</Button>
                    <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(ids(m))}>
                      Decline
                    </Button>
                  </MemberRow>
                ))}
              </ul>
            )}

            {invites.length > 0 && (
              <>
                <SectionLabel>Invites sent</SectionLabel>
                <ul className="divide-y">
                  {invites.map((m) => (
                    <MemberRow key={m.id} m={m} viewerId={viewerId}>
                      <span className="text-sm text-amber-800">waiting for them</span>
                      <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(ids(m))}>
                        Cancel
                      </Button>
                    </MemberRow>
                  ))}
                </ul>
              </>
            )}

            <SectionLabel>Members</SectionLabel>
            {accepted.length === 0 ? (
              <p className="text-sm text-muted-foreground">No members yet.</p>
            ) : (
              <ul className="divide-y">
                {accepted.map((m) => (
                  <MemberRow key={m.id} m={m} viewerId={viewerId}>
                    {m.id === viewerId ? (
                      <span className="text-sm text-muted-foreground">{m.role === "manager" ? "Manager" : "Member"}</span>
                    ) : (
                      <Select
                        value={m.role}
                        onValueChange={(role) => setRole.mutate({ ...ids(m), role: role as "member" | "manager" })}
                      >
                        <SelectTrigger className="w-32" aria-label={`Role of ${m.username}`}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="manager">Manager</SelectItem>
                          <SelectItem value="member">Member</SelectItem>
                        </SelectContent>
                      </Select>
                    )}
                    <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(ids(m))}>
                      {m.id === viewerId ? "Leave" : "Remove"}
                    </Button>
                  </MemberRow>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ToolLinksCard({ company }: { company: CompanySummary }) {
  const view = useManageView(company.id);
  const propose = useProposeToolLink();
  const accept = useAcceptToolLink();
  const remove = useRemoveToolLink();
  const [query, setQuery] = useState("");
  const q = query.trim();
  const search = useQuery({
    queryKey: ["company", "tool-search", q],
    queryFn: async () => (await autocompleteTool(createClient(), q)) as ToolHit[],
    enabled: q.length >= 2,
  });

  const links = view.data?.tools ?? [];
  const linkedIds = new Set(links.map((t) => t.id));
  const hits = (search.data ?? []).filter((t) => !linkedIds.has(t.id));
  const ids = (toolId: string) => ({ companyId: company.id, toolId });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Tools we make</CardTitle>
      </CardHeader>
      <CardContent>
        <p className="mb-4 text-sm text-muted-foreground">
          Link this page to a tool page. The tool page&apos;s owner has to accept.
        </p>
        <Label htmlFor="tool-search" className="sr-only">Tool</Label>
        <Input
          id="tool-search"
          placeholder="Search tools"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          autoComplete="off"
        />
        {q.length >= 2 && (
          <ul className="mt-2 divide-y rounded-md border">
            {hits.length === 0 && !search.isLoading && (
              <li className="p-3 text-sm text-muted-foreground">No tool found.</li>
            )}
            {hits.map((t) => (
              <li key={t.id} className="flex items-center gap-3 p-2.5">
                <CompanyAvatar name={t.name} src={t.logo_url} />
                <span className="flex-1 text-sm font-medium">{t.name}</span>
                <Button
                  size="sm"
                  disabled={propose.isPending}
                  onClick={() => propose.mutate(ids(t.id), { onSuccess: () => setQuery("") })}
                >
                  Propose link
                </Button>
              </li>
            ))}
          </ul>
        )}

        {links.length > 0 && (
          <ul className="mt-4 divide-y border-t">
            {links.map((t) => {
              const theyAsked = t.status === "pending" && t.requested_side === "tool";
              const weAsked = t.status === "pending" && t.requested_side === "company";
              return (
                <li key={t.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <CompanyAvatar name={t.name} src={t.logo_url || null} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium">{t.name}</span>
                    {t.status === "accepted" && <span className="text-emerald-800"> · linked</span>}
                    {weAsked && <span className="text-amber-800"> · waiting for the tool page owner</span>}
                    {theyAsked && <span className="text-amber-800"> · the tool page owner asks to link</span>}
                  </span>
                  {theyAsked && (
                    <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate(ids(t.id))}>Accept</Button>
                  )}
                  <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(ids(t.id))}>
                    {t.status === "accepted" ? "Unlink" : theyAsked ? "Decline" : "Cancel"}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
