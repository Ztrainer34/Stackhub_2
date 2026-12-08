"use client";

import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import type { User } from "@/lib/user";
import { useRequestVerification, useSetAccountType } from "@/lib/queries/use-company";

/**
 * "This is a company page" toggle and the verification status. Only the
 * profile's own login sees it. Becoming a company asks for verification (no
 * badge until an admin approves); going back to person drops the badge and
 * hides the team and tool links until it is a company again.
 */
export function CompanyAccountCard({ user }: { user: User }) {
  const setType = useSetAccountType();
  const requestAgain = useRequestVerification();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const isCompany = user.account_type === "company";
  const verified = isCompany && !!user.company_verified_at;
  const status = verified ? "verified" : user.company_verification?.status;
  const busy = setType.isPending;

  const toggle = () => {
    if (isCompany) setConfirmOpen(true);
    else setType.mutate("company");
  };

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle>Account type</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="max-w-xl text-sm text-muted-foreground">
            Turn this on if this page represents a company: a brand, retailer or
            agency. Company pages get a team, links to the tools they make, and a
            verified badge once StackHub has checked them. Add your company&apos;s
            website below first.
          </p>
          <div className="flex min-h-11 items-center gap-3">
            <span id="company-toggle-label" className="text-sm font-medium">
              This is a company page
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isCompany}
              aria-labelledby="company-toggle-label"
              disabled={busy}
              onClick={toggle}
              className={cn(
                "flex h-6 w-11 items-center rounded-full p-0.5 transition-colors disabled:opacity-50",
                isCompany ? "justify-end bg-primary" : "justify-start bg-muted-foreground/40",
              )}
            >
              <span className="block h-5 w-5 rounded-full bg-white shadow" />
            </button>
          </div>
        </div>

        {isCompany && status === "pending" && (
          <div className="flex items-start gap-3 rounded-md border border-amber-200 bg-amber-50 p-3">
            <span className="whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-900">
              Pending verification
            </span>
            <p className="text-sm text-stone-700">
              No badge yet. We compare your website&apos;s domain with the email
              domains of this account and its managers, then a StackHub admin
              reviews the page.
            </p>
          </div>
        )}
        {verified && (
          <div className="flex items-start gap-3 rounded-md border border-blue-200 bg-blue-50 p-3">
            <span className="whitespace-nowrap rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-900">
              Verified
            </span>
            <p className="text-sm text-slate-800">
              The badge shows on your page. Changing your username or website
              sends the page back to verification.
            </p>
          </div>
        )}
        {isCompany && status === "rejected" && (
          <div className="flex flex-wrap items-start gap-3 rounded-md border border-red-200 bg-red-50 p-3">
            <span className="whitespace-nowrap rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-semibold text-red-900">
              Not verified
            </span>
            <p className="min-w-0 flex-1 text-sm text-stone-700">
              {user.company_verification?.rejection_reason
                ? <><strong>Reason from StackHub:</strong> {user.company_verification.rejection_reason}</>
                : "StackHub could not verify this company page."}
            </p>
            <Button
              variant="outline"
              size="sm"
              disabled={requestAgain.isPending}
              onClick={() => requestAgain.mutate(user.id)}
            >
              Request again
            </Button>
          </div>
        )}
      </CardContent>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Switch back to a personal profile?</DialogTitle>
            <DialogDescription asChild>
              <ul className="list-disc space-y-1 pl-5 text-left">
                <li>The verified badge is removed.</li>
                <li>
                  Your team and tool links are hidden, not deleted. They come back
                  if this becomes a company page again.
                </li>
                <li>Becoming a company again means a new verification.</li>
              </ul>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => setType.mutate("person", { onSuccess: () => setConfirmOpen(false) })}
            >
              Switch to personal
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
