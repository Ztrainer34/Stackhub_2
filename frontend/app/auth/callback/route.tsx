import { NextResponse } from "next/server";
// The client you created from the Server-Side Auth instructions
import { createClient } from "@/utils/supabase/server";
import { createClient as createAdminClient } from "@supabase/supabase-js";
import { safeRedirectPath } from "@/lib/safe-url";
import { cookies } from "next/headers";
import {
  authErrorPath,
  reasonFromExchangeError,
  reasonFromSupabaseError,
  type AuthErrorReason,
} from "@/lib/auth-error";

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url);
  const code = searchParams.get("code");
  // if "next" is in param, use it as the redirect URL — but only a path on
  // this site, the same rule as /auth/confirm.
  const next = safeRedirectPath(searchParams.get("next"));

  const forwardedHost = request.headers.get("x-forwarded-host"); // original origin before load balancer
  const isLocalEnv = process.env.NODE_ENV === "development";
  // In development there is no load balancer, so X-Forwarded-Host is ignored.
  const base = !isLocalEnv && forwardedHost ? `https://${forwardedHost}` : origin;
  const fail = (reason: AuthErrorReason) =>
    NextResponse.redirect(`${base}${authErrorPath(reason)}`);

  // Supabase refused the link before sending us here (expired, already used,
  // eaten by an email scanner, or a cancelled Google sign-in).
  const supabaseError = searchParams.get("error");
  const supabaseErrorCode = searchParams.get("error_code");
  if (supabaseError || supabaseErrorCode) {
    return fail(reasonFromSupabaseError(supabaseError, supabaseErrorCode));
  }

  if (!code) return fail("generic");

  // The PKCE verifier is a cookie set in the browser that asked for the link.
  // Read it before the exchange: supabase-js deletes it whether or not the
  // exchange works. (@supabase/ssr may split it into `.0`, `.1` chunks.)
  const cookieStore = await cookies();
  const hasVerifier = cookieStore
    .getAll()
    .some((c) => /-code-verifier(\.\d+)?$/.test(c.name));

  const supabase = await createClient();
  const { data: session, error } = await supabase.auth.exchangeCodeForSession(code);
  if (!error) {
    // Following the link is what finalises an account claim. /api/claim
    // attaches the address and mails the link, but leaves the token live so a
    // mistyped address can be corrected; signing in is the proof that the
    // address reaches a real person, and only then is the token spent.
    await finaliseAccountClaim(session?.user?.id);
    return NextResponse.redirect(`${base}${next}`);
  }

  // A refresh, a second click or back/forward on this page replays a code
  // that already worked. The person is signed in: no reason to show an error.
  const { data: current } = await supabase.auth.getUser();
  if (current.user) return NextResponse.redirect(`${base}${next}`);

  if (!hasVerifier) return fail("other-browser");
  return fail(reasonFromExchangeError(error.code));
}

/**
 * Marks any outstanding claim for this user as claimed. Best-effort: a failure
 * here must never block a sign-in, so it logs and returns. The worst case is a
 * claim token that stays usable until it expires, which is the same position
 * the flow is in a moment before this runs.
 */
async function finaliseAccountClaim(userId: string | undefined) {
  if (!userId) return;

  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!serviceRoleKey || !supabaseUrl) return;

  try {
    const admin = createAdminClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // supabase-js reports query failures in the returned object rather than
    // throwing, so the try/catch alone would swallow this silently and leave a
    // claim token live with nothing in the logs to say why.
    const { error } = await admin
      .from("account_claims")
      .update({ claimed_at: new Date().toISOString() })
      .eq("user_id", userId)
      .is("claimed_at", null);

    if (error) {
      console.error("Could not finalise account claim:", error.message);
    }
  } catch (err) {
    console.error("Could not finalise account claim:", err);
  }
}
