/**
 * Why a sign-in failed, as far as we can tell. Each reason has its own message
 * on /auth/auth-code-error.
 *
 * "expired" covers three causes Supabase cannot tell apart: the link is older
 * than an hour, it was already used (double click, refresh, back/forward), or
 * an email scanner (Outlook Safe Links, Mimecast) opened it first. All three
 * come back as `otp_expired`, so they share one message that names all three.
 *
 * "other-browser" is the PKCE case: the link was requested in one browser and
 * opened in another, which has no code verifier cookie.
 */
export type AuthErrorReason = "expired" | "other-browser" | "cancelled" | "generic";

const REASONS: readonly AuthErrorReason[] = ["expired", "other-browser", "cancelled", "generic"];

export function authErrorPath(reason: AuthErrorReason): string {
  return `/auth/auth-code-error?reason=${reason}`;
}

export function parseAuthErrorReason(value: string | null | undefined): AuthErrorReason {
  return REASONS.includes(value as AuthErrorReason) ? (value as AuthErrorReason) : "generic";
}

/**
 * Maps the `error` / `error_code` Supabase puts on the redirect when it
 * refuses a link (in the query for PKCE, in the hash otherwise).
 */
export function reasonFromSupabaseError(
  error: string | null,
  errorCode: string | null,
): AuthErrorReason {
  if (errorCode === "otp_expired") return "expired";
  // Google: the person closed the consent screen or refused it.
  if (error === "access_denied") return "cancelled";
  return "generic";
}

/** Error codes from the code exchange that mean the code is spent or stale. */
export function reasonFromExchangeError(code: string | undefined): AuthErrorReason {
  if (code === "flow_state_not_found" || code === "flow_state_expired" || code === "otp_expired") {
    return "expired";
  }
  if (code === "bad_code_verifier") return "other-browser";
  return "generic";
}
