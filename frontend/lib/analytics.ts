/**
 * Analytics configuration. Both IDs are public by design (they ship in the
 * page). Unset = that tool is off, which is what local dev and e2e want.
 *
 * - GTM_ID: the Google Tag Manager container. GA4 is configured INSIDE the
 *   container (a "Google tag" with the G-... measurement ID), not here.
 * - POSTHOG_KEY: the PostHog project key (phc_...). The project is on PostHog
 *   EU; its traffic goes through our own /ingest path (next.config.ts) so ad
 *   blockers that block posthog.com don't drop it.
 */
export const GTM_ID = process.env.NEXT_PUBLIC_GTM_ID ?? "";
export const POSTHOG_KEY = process.env.NEXT_PUBLIC_POSTHOG_KEY ?? "";
export const POSTHOG_UI_HOST = "https://eu.posthog.com";

export const analyticsEnabled = GTM_ID !== "" || POSTHOG_KEY !== "";

type Gtag = (...args: unknown[]) => void;

/**
 * Google Consent Mode v2 update. Ads signals stay denied: the banner only asks
 * about measurement. `window.gtag` is defined by the inline script in
 * app/layout.tsx.
 */
export function updateGoogleConsent(analyticsGranted: boolean): void {
  const gtag = (window as Window & { gtag?: Gtag }).gtag;
  if (!gtag) return;
  gtag("consent", "update", {
    analytics_storage: analyticsGranted ? "granted" : "denied",
  });
  if (!analyticsGranted) deleteGoogleAnalyticsCookies();
}

/**
 * Consent Mode stops GA4 from using its cookies but does not delete them, so a
 * visitor who withdraws consent would keep _ga. GA4 sets them on the top
 * domain (.stackhub.me), so try every level of the hostname.
 */
function deleteGoogleAnalyticsCookies(): void {
  const names = document.cookie
    .split(";")
    .map((c) => c.split("=")[0].trim())
    .filter((name) => /^_ga(_|$)|^_gid$|^_gat/.test(name));
  if (names.length === 0) return;
  const labels = window.location.hostname.split(".");
  const domains = [""];
  for (let i = 0; i < labels.length - 1; i++) {
    domains.push(`; domain=.${labels.slice(i).join(".")}`);
  }
  for (const name of names) {
    for (const domain of domains) {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/${domain}`;
    }
  }
}

/**
 * Runs before Google Tag Manager loads (inline in <head>): everything denied
 * by default, so GA4 sets no cookies and sends only cookieless pings, unless
 * this browser already said yes.
 */
export function consentDefaultsScript(storageKey: string): string {
  return `
window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
window.gtag = gtag;
gtag('consent', 'default', {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
  wait_for_update: 500
});
try {
  var c = JSON.parse(localStorage.getItem(${JSON.stringify(storageKey)}) || 'null');
  if (c && c.updatedAt && c.marketingAnalytics) {
    gtag('consent', 'update', { analytics_storage: 'granted' });
  }
} catch (e) {}
`;
}
