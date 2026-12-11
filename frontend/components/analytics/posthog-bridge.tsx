"use client";

import { useEffect, useState } from "react";
import posthog from "posthog-js";
import { useAuth } from "@/lib/queries/use-auth";
import { analyticsCookiesAllowed, getConsent, onConsentChange } from "@/lib/cookie-consent";
import { POSTHOG_KEY, POSTHOG_UI_HOST, updateGoogleConsent } from "@/lib/analytics";

let initialised = false;

function initPostHog() {
  if (initialised || !POSTHOG_KEY) return;
  initialised = true;
  posthog.init(POSTHOG_KEY, {
    api_host: "/ingest",
    ui_host: POSTHOG_UI_HOST,
    // Pinned so an SDK upgrade can't change behaviour silently. Includes
    // pageviews on client-side navigation.
    defaults: "2026-08-30",
    // Until the visitor says yes, PostHog runs cookieless: no cookie, no
    // localStorage, visitors counted by a daily-rotating hash on PostHog's
    // side. Needs "Cookieless server hash mode" ON in the project settings,
    // or these events are dropped.
    opt_out_capturing_by_default: true,
    cookieless_mode: "on_reject",
    person_profiles: "identified_only",
  });
}

/** Brings PostHog's own consent state in line with ours. */
function applyPostHogConsent(granted: boolean) {
  if (!initialised) return;
  const status = posthog.get_explicit_consent_status();
  if (granted && status !== "granted") posthog.opt_in_capturing();
  if (!granted && status === "granted") posthog.opt_out_capturing();
}

/**
 * Starts PostHog, keeps PostHog and Google in line with the visitor's cookie
 * choice, and ties events to the signed-in account (only with consent).
 */
export function PostHogBridge() {
  const { data: auth } = useAuth();
  const [granted, setGranted] = useState(false);

  useEffect(() => {
    initPostHog();
    const sync = () => {
      const allowed = analyticsCookiesAllowed(getConsent());
      setGranted(allowed);
      applyPostHogConsent(allowed);
      updateGoogleConsent(allowed);
    };
    sync();
    return onConsentChange(sync);
  }, []);

  const userId = auth?.status === "authenticated" ? auth.user.id : null;
  const username = auth?.status === "authenticated" ? auth.user.username : null;
  const signedOut = auth?.status === "unauthenticated";

  useEffect(() => {
    if (!initialised) return;
    if (userId && granted) {
      posthog.identify(userId, { username });
    } else if (signedOut && posthog.get_property("$user_state") === "identified") {
      // reset() also clears PostHog's consent, so opt back in after it.
      posthog.reset();
      if (granted) posthog.opt_in_capturing();
    }
  }, [userId, username, signedOut, granted]);

  return null;
}
