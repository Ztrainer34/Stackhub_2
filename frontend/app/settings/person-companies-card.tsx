"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CompanyAvatar } from "@/components/company/company-avatar";
import { VerifiedBadge } from "@/components/company/verified-badge";
import { isVerified } from "@/lib/company";
import type { User } from "@/lib/user";
import {
  useAcceptMember,
  useCompanyAutocomplete,
  useJoinCompany,
  useMyCompanies,
  useRemoveMember,
} from "@/lib/queries/use-company";

/**
 * A person's companies: ask to join one, accept an invite, leave. A link shows
 * on the profile ("Works at") only once both sides accepted.
 */
export function PersonCompaniesCard({ user }: { user: User }) {
  const [query, setQuery] = useState("");
  const mine = useMyCompanies();
  const search = useCompanyAutocomplete(query);
  const join = useJoinCompany();
  const accept = useAcceptMember();
  const remove = useRemoveMember();

  const joinedIds = new Set((mine.data ?? []).map((c) => c.id));
  const results = (search.data ?? []).filter((c) => !joinedIds.has(c.id));

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Companies</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Ask to join a company page. It shows on your profile once the company accepts.
        </p>
        <div className="space-y-2">
          <Label htmlFor="company-search">Find a company page</Label>
          <Input
            id="company-search"
            placeholder="Search company pages"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
          {query.trim().length >= 2 && (
            <ul className="divide-y rounded-md border">
              {results.length === 0 && !search.isLoading && (
                <li className="p-3 text-sm text-muted-foreground">No company page found.</li>
              )}
              {results.map((c) => (
                <li key={c.id} className="flex items-center gap-3 p-2.5">
                  <CompanyAvatar name={c.display_name || c.username} src={c.avatar_url} />
                  <span className="min-w-0 flex-1 truncate text-sm">
                    <span className="font-medium">{c.display_name || c.username}</span>{" "}
                    <span className="text-muted-foreground">@{c.username}</span>
                  </span>
                  {isVerified(c) && <VerifiedBadge size={15} />}
                  <Button
                    size="sm"
                    disabled={join.isPending}
                    onClick={() => join.mutate(c.id, { onSuccess: () => setQuery("") })}
                  >
                    Request to join
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {(mine.data ?? []).length > 0 && (
          <ul className="divide-y border-t">
            {(mine.data ?? []).map((c) => {
              const ids = { companyId: c.id, personId: user.id };
              const invited = c.status === "pending" && c.requested_side === "company";
              const asked = c.status === "pending" && c.requested_side === "person";
              return (
                <li key={c.id} className="flex flex-wrap items-center gap-3 py-3">
                  <CompanyAvatar name={c.display_name || c.username} src={c.avatar_url} />
                  <span className="min-w-0 flex-1 text-sm">
                    <span className="font-medium">{c.display_name || c.username}</span>
                    {isVerified(c) && <VerifiedBadge size={14} className="ml-1 align-[-2px]" />}
                    <span className="text-muted-foreground">
                      {c.status === "accepted" && ` · ${c.role === "manager" ? "manager" : "member"}`}
                    </span>
                    {invited && <span className="text-amber-800"> · invited you</span>}
                    {asked && <span className="text-amber-800"> · waiting for the company</span>}
                  </span>
                  {invited && (
                    <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate(ids)}>
                      Accept
                    </Button>
                  )}
                  <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(ids)}>
                    {invited ? "Decline" : asked ? "Cancel request" : "Leave"}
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
