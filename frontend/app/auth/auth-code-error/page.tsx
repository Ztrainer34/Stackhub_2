import type { Metadata } from "next";
import { NOINDEX } from "@/lib/seo";
import { parseAuthErrorReason } from "@/lib/auth-error";
import { AuthErrorMessage } from "./auth-error-message";

export const metadata: Metadata = {
  title: "Sign-in error | StackHub",
  robots: NOINDEX,
};

export default async function AuthCodeError({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string }>;
}) {
  const { reason } = await searchParams;
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <AuthErrorMessage reason={parseAuthErrorReason(reason)} />
    </div>
  );
}
