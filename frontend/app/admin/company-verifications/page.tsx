"use client";

import { useState } from "react";
import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CompanyAvatar } from "@/components/company/company-avatar";
import { safeExternalUrl } from "@/lib/safe-url";
import {
  useApproveVerification,
  usePendingVerifications,
  useRejectVerification,
} from "@/lib/queries/use-company";

const DEFAULT_REASON = "The website does not belong to the company named on this page.";

/**
 * Company verification queue. The domain match is evidence, not proof: the
 * website is typed in by the page owner, so check that it belongs to the
 * company the page names before approving. The backend enforces the admin role.
 */
export default function CompanyVerificationsPage() {
  const { data, isLoading, error } = usePendingVerifications();
  const approve = useApproveVerification();
  const reject = useRejectVerification();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState(DEFAULT_REASON);

  const rows = data ?? [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Company verifications</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          The domain match is evidence, not proof: the website is typed in by the
          page owner. Check that the website really belongs to the company the page
          names before approving.
        </p>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="text-sm text-red-700">{(error as Error).message}</p>}
      {!isLoading && !error && rows.length === 0 && (
        <Card>
          <CardContent className="p-8 text-center text-sm text-muted-foreground">
            No company pages waiting for verification.
          </CardContent>
        </Card>
      )}

      {rows.length > 0 && (
        <Card>
          <CardContent className="overflow-x-auto p-0">
            <table className="w-full min-w-[820px] text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-semibold">Page</th>
                  <th className="px-4 py-3 font-semibold">Website domain</th>
                  <th className="px-4 py-3 font-semibold">Email domain match</th>
                  <th className="px-4 py-3 font-semibold">Requested</th>
                  <th className="px-4 py-3 text-right font-semibold">Decision</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const website = r.website ? safeExternalUrl(r.website) : null;
                  return (
                    <tr key={r.id} className="border-b align-top last:border-0">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <CompanyAvatar name={r.display_name || r.username} src={r.avatar_url} size={36} />
                          <div>
                            <Link href={`/${r.username}`} className="font-semibold hover:underline" target="_blank">
                              {r.display_name || r.username}
                            </Link>
                            <div className="text-xs text-muted-foreground">
                              @{r.username} · {r.manager_count} manager{r.manager_count === 1 ? "" : "s"}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {website ? (
                          <a href={website} target="_blank" rel="noopener noreferrer nofollow" className="underline">
                            {r.website_domain || r.website}
                          </a>
                        ) : (
                          r.website_domain || "—"
                        )}
                      </td>
                      <td className={`px-4 py-3 font-medium ${r.email_domain_match ? "text-emerald-800" : "text-orange-800"}`}>
                        {r.email_domain_match ? "Yes" : "No"}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {new Date(r.requested_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <Button size="sm" disabled={approve.isPending} onClick={() => approve.mutate(r.id)}>
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setReason(DEFAULT_REASON);
                              setRejecting(rejecting === r.id ? null : r.id);
                            }}
                          >
                            Reject
                          </Button>
                        </div>
                        {rejecting === r.id && (
                          <div className="mt-3 space-y-2">
                            <Label htmlFor={`reason-${r.id}`} className="text-xs">
                              Reason (sent to the page in a notification)
                            </Label>
                            <Textarea
                              id={`reason-${r.id}`}
                              rows={2}
                              maxLength={500}
                              value={reason}
                              onChange={(e) => setReason(e.target.value)}
                            />
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={reject.isPending || !reason.trim()}
                                onClick={() =>
                                  reject.mutate({ profileId: r.id, reason }, { onSuccess: () => setRejecting(null) })
                                }
                              >
                                Send rejection
                              </Button>
                            </div>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
