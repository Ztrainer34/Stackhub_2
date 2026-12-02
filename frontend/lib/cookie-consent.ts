/**
 * Cookie consent preferences, stored in localStorage. "Strictly necessary"
 * cookies are always on and cannot be disabled.
 */
export interface CookieConsent {
  necessary: true;
  marketingAnalytics: boolean;
  preferences: boolean;
  updatedAt: string;
}

// Also read by the inline Consent Mode script in app/layout.tsx, before React
// loads: rename it in both places.
export const STORAGE_KEY = "cookie-consent";
export const CONSENT_CHANGED_EVENT = "cookie-consent-changed";
export const OPEN_BANNER_EVENT = "cookie-banner-open";

export const defaultConsent: CookieConsent = {
  necessary: true,
  marketingAnalytics: false,
  preferences: false,
  updatedAt: "",
};

export function getConsent(): CookieConsent {
  if (typeof window === "undefined") return defaultConsent;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultConsent;
    const parsed = JSON.parse(raw) as Partial<CookieConsent>;
    return {
      necessary: true,
      marketingAnalytics: Boolean(parsed.marketingAnalytics),
      preferences: Boolean(parsed.preferences),
      updatedAt: parsed.updatedAt ?? "",
    };
  } catch {
    return defaultConsent;
  }
}

export function setConsent(
  consent: Omit<CookieConsent, "necessary" | "updatedAt">
): CookieConsent {
  const value: CookieConsent = {
    necessary: true,
    marketingAnalytics: consent.marketingAnalytics,
    preferences: consent.preferences,
    updatedAt: new Date().toISOString(),
  };
  if (typeof window !== "undefined") {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    // Let any listeners (e.g. a consent banner, analytics loader) react.
    window.dispatchEvent(new CustomEvent(CONSENT_CHANGED_EVENT, { detail: value }));
  }
  return value;
}

/** True once the visitor has answered the banner or saved their settings. */
export function hasDecided(consent: CookieConsent): boolean {
  return consent.updatedAt !== "";
}

/**
 * Global Privacy Control: a browser signal that means "do not track me". We
 * treat it as a refusal when the visitor has not decided, and don't ask.
 */
export function hasGlobalPrivacyControl(): boolean {
  if (typeof navigator === "undefined") return false;
  return (navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl === true;
}

/** Whether analytics may use cookies: only after an explicit yes. */
export function analyticsCookiesAllowed(consent: CookieConsent): boolean {
  return hasDecided(consent) && consent.marketingAnalytics;
}

export function onConsentChange(callback: (consent: CookieConsent) => void): () => void {
  const handler = () => callback(getConsent());
  window.addEventListener(CONSENT_CHANGED_EVENT, handler);
  // Another tab changed it.
  const storageHandler = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) handler();
  };
  window.addEventListener("storage", storageHandler);
  return () => {
    window.removeEventListener(CONSENT_CHANGED_EVENT, handler);
    window.removeEventListener("storage", storageHandler);
  };
}

/** Shows the cookie banner again (the footer's "Cookie settings" link). */
export function openCookieBanner(): void {
  window.dispatchEvent(new Event(OPEN_BANNER_EVENT));
}
