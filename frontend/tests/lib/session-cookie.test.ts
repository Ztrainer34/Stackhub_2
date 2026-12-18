import { describe, expect, it } from "vitest";
import { hasSessionCookie } from "@/utils/supabase/middleware";

describe("hasSessionCookie", () => {
  it("is false for an anonymous visitor", () => {
    expect(hasSessionCookie([])).toBe(false);
    expect(hasSessionCookie([{ name: "ph_phc_abc_posthog" }, { name: "_ga" }])).toBe(false);
  });

  it("is true for the Supabase session cookie, whole or chunked", () => {
    expect(hasSessionCookie([{ name: "sb-abcdef-auth-token" }])).toBe(true);
    expect(hasSessionCookie([{ name: "sb-abcdef-auth-token.0" }, { name: "sb-abcdef-auth-token.1" }])).toBe(true);
  });
});
