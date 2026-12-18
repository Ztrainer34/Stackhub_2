"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  OPEN_BANNER_EVENT,
  getConsent,
  hasDecided,
  hasGlobalPrivacyControl,
  openCookieBanner,
  setConsent,
} from "@/lib/cookie-consent";

/**
 * Asks once for analytics cookies. Not shown when the visitor already chose,
 * or when the browser sends Global Privacy Control (treated as a no). The
 * footer's "Cookie settings" link opens it again.
 */
export function CookieBanner() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!hasDecided(getConsent()) && !hasGlobalPrivacyControl()) setOpen(true);
    const reopen = () => setOpen(true);
    window.addEventListener(OPEN_BANNER_EVENT, reopen);
    return () => window.removeEventListener(OPEN_BANNER_EVENT, reopen);
  }, []);

  if (!open) return null;

  const choose = (accept: boolean) => {
    setConsent({ marketingAnalytics: accept, preferences: accept });
    setOpen(false);
  };

  return (
    <div
      role="region"
      aria-label="Cookie consent"
      className="fixed inset-x-0 bottom-0 z-50 p-4 sm:bottom-4 sm:left-4 sm:right-auto sm:max-w-md sm:p-0"
    >
      <div className="rounded-lg border bg-background p-4 shadow-lg">
        <p className="text-sm text-muted-foreground">
          We use cookies to understand how StackHub is used and improve it. If you
          decline, we only count visits without cookies.{" "}
          <Link href="/cookies" className="underline hover:text-foreground">
            Cookie Policy
          </Link>
        </p>
        <div className="mt-3 flex gap-2">
          <Button size="sm" onClick={() => choose(true)}>
            Accept
          </Button>
          <Button size="sm" variant="outline" onClick={() => choose(false)}>
            Decline
          </Button>
        </div>
      </div>
    </div>
  );
}

export function CookieSettingsLink({ className }: { className?: string }) {
  return (
    <button
      type="button"
      className={className}
      onClick={openCookieBanner}
    >
      Cookie settings
    </button>
  );
}
