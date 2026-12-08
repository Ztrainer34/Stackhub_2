"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CompanyAvatar } from "@/components/company/company-avatar";
import { VerifiedBadge } from "@/components/company/verified-badge";
import { isVerified } from "@/lib/company";
import type { Tool } from "@/lib/tool";
import { useTool } from "@/lib/queries/use-tool-actions";
import {
  useAcceptToolLink,
  useCompanyAutocomplete,
  useProposeToolLink,
  useRemoveToolLink,
  useToolCompanies,
  useToolCompanyLinks,
} from "@/lib/queries/use-company";

/** "Made by <company>" under the tool's header: accepted links only. */
export function ToolMadeBy({ tool }: { tool: Tool }) {
  const { data } = useToolCompanies(tool.id);
  if (!data || data.length === 0) return null;
  return (
    <p className="-mt-4 mb-8 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
      Made by
      {data.map((c) => (
        <Link
          key={c.id}
          href={`/${c.username}`}
          className="inline-flex items-center gap-1.5 text-foreground hover:underline"
        >
          <CompanyAvatar name={c.display_name || c.username} src={c.avatar_url} size={20} />
          <span className="font-medium">{c.display_name || c.username}</span>
          {isVerified(c) && <VerifiedBadge size={15} />}
        </Link>
      ))}
    </p>
  );
}

/**
 * Owner-only card: accept or decline a company's request to be shown as the
 * maker of this tool, unlink, or propose a link to a company page (whose
 * managers then accept).
 */
export function ToolPageCompany({ tool }: { tool: Tool }) {
  const { data } = useTool(tool.id);
  const isOwner = !!(data ?? tool).is_owner;
  const links = useToolCompanyLinks(tool.id, isOwner);
  const accept = useAcceptToolLink();
  const remove = useRemoveToolLink();
  const propose = useProposeToolLink();
  const [query, setQuery] = useState("");
  const search = useCompanyAutocomplete(isOwner ? query : "");

  if (!isOwner) return null;

  const rows = links.data ?? [];
  const linkedIds = new Set(rows.map((c) => c.id));
  const hits = (search.data ?? []).filter((c) => !linkedIds.has(c.id));
  const ids = (companyId: string) => ({ companyId, toolId: tool.id });

  return (
    <Card className="border-dashed">
      <CardHeader className="pb-3">
        <CardTitle className="text-base">Company page</CardTitle>
        <p className="text-xs text-muted-foreground">Only page owners see this.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {rows.map((c) => {
          const theyAsked = c.status === "pending" && c.requested_side === "company";
          const weAsked = c.status === "pending" && c.requested_side === "tool";
          return (
            <div key={c.id} className="space-y-2">
              <div className="flex items-center gap-2 text-sm">
                <CompanyAvatar name={c.display_name || c.username} src={c.avatar_url} size={28} />
                <span className="min-w-0 flex-1 truncate font-medium">{c.display_name || c.username}</span>
                {isVerified(c) && <VerifiedBadge size={14} />}
              </div>
              <p className="text-xs text-muted-foreground">
                {c.status === "accepted" && "Linked: shown as the maker of this tool."}
                {theyAsked && `Says it makes ${tool.name}.`}
                {weAsked && "Waiting for the company to accept."}
              </p>
              <div className="flex gap-2">
                {theyAsked && (
                  <Button size="sm" disabled={accept.isPending} onClick={() => accept.mutate(ids(c.id))}>
                    Accept
                  </Button>
                )}
                <Button size="sm" variant="outline" disabled={remove.isPending} onClick={() => remove.mutate(ids(c.id))}>
                  {c.status === "accepted" ? "Unlink" : theyAsked ? "Decline" : "Cancel"}
                </Button>
              </div>
            </div>
          );
        })}

        <div className="space-y-2 border-t pt-3">
          <Label htmlFor="tool-company-search" className="text-sm">Link the company that makes it</Label>
          <Input
            id="tool-company-search"
            placeholder="Search company pages"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
          />
          {query.trim().length >= 2 && (
            <ul className="divide-y rounded-md border">
              {hits.length === 0 && !search.isLoading && (
                <li className="p-2.5 text-sm text-muted-foreground">No company page found.</li>
              )}
              {hits.map((c) => (
                <li key={c.id} className="flex items-center gap-2 p-2">
                  <span className="min-w-0 flex-1 truncate text-sm">{c.display_name || c.username}</span>
                  <Button
                    size="sm"
                    disabled={propose.isPending}
                    onClick={() => propose.mutate(ids(c.id), { onSuccess: () => setQuery("") })}
                  >
                    Propose
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
