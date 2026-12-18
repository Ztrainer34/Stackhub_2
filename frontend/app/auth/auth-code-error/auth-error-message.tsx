"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { reasonFromSupabaseError, type AuthErrorReason } from "@/lib/auth-error";

type Copy = {
  title: string;
  intro: string;
  causes?: { heading: string; items: string[] };
  fix: string;
  cta: string;
};

const COPY: Record<AuthErrorReason, Copy> = {
  // Expired, already used and scanned-by-email-security all come back from
  // Supabase as the same `otp_expired`, so this message names all three.
  expired: {
    title: "This sign-in link no longer works",
    intro:
      "Each sign-in link can be used once, within one hour. This one has expired or has already been used.",
    causes: {
      heading: "This usually happens when:",
      items: [
        "More than an hour passed between the email arriving and you clicking the link.",
        "The link was opened twice, for example by clicking it again or refreshing the page after signing in.",
        "Your email provider opened the link to check it for security before you did. Work email such as Outlook often does this, and the check uses up the link.",
      ],
    },
    fix: "Ask for a new link and open it soon after it arrives. If your work email keeps using up links, sign in with Google instead.",
    cta: "Send me a new link",
  },
  "other-browser": {
    title: "Open the link in the browser you used to request it",
    intro:
      "For your security, a sign-in link only works in the browser where you asked for it. This link was opened somewhere else.",
    causes: {
      heading: "For example:",
      items: [
        "You requested the link in one browser (say Firefox) and your computer opened it in another (say Chrome).",
        "You requested it on your computer and opened the email on your phone.",
        "You requested it in a private window, or cleared your cookies, before clicking it.",
      ],
    },
    fix: "Request a new link from this browser, or copy the link from the email into the browser you requested it from.",
    cta: "Request a link from this browser",
  },
  cancelled: {
    title: "Sign-in was cancelled",
    intro:
      "The Google sign-in was closed or StackHub wasn't given permission, so you weren't signed in. Nothing was changed.",
    fix: "You can try again with Google or sign in with your email instead.",
    cta: "Back to sign in",
  },
  generic: {
    title: "We couldn't sign you in",
    intro: "Something went wrong while signing you in.",
    fix: "Please try again. If it keeps happening, request a new sign-in link.",
    cta: "Try again",
  },
};

export function AuthErrorMessage({ reason: initial }: { reason: AuthErrorReason }) {
  const [reason, setReason] = useState(initial);

  // Outside the PKCE flow Supabase puts the error in the URL hash, which the
  // server never sees. Read it here so those links still get the right message.
  useEffect(() => {
    if (initial !== "generic" || !window.location.hash) return;
    const hash = new URLSearchParams(window.location.hash.slice(1));
    setReason(reasonFromSupabaseError(hash.get("error"), hash.get("error_code")));
  }, [initial]);

  const copy = COPY[reason];

  return (
    <div className="w-full max-w-lg space-y-4" data-testid={`auth-error-${reason}`}>
      <h1 className="text-2xl font-semibold">{copy.title}</h1>
      <p className="text-muted-foreground">{copy.intro}</p>
      {copy.causes && (
        <div className="space-y-2">
          <p className="font-medium">{copy.causes.heading}</p>
          <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
            {copy.causes.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      )}
      <p>{copy.fix}</p>
      <Button asChild>
        <Link href="/login">{copy.cta}</Link>
      </Button>
    </div>
  );
}
