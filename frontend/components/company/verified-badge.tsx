import { cn } from "@/lib/utils";

/**
 * The verified-company badge. Shown only when a StackHub admin has verified
 * the company page (company_verified_at is set); a pending request never shows.
 */
export function VerifiedBadge({ size = 18, className }: { size?: number; className?: string }) {
  return (
    <svg
      role="img"
      aria-label="Verified company"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      className={cn("inline-block flex-shrink-0", className)}
    >
      <title>Verified company</title>
      <circle cx="12" cy="12" r="11" fill="#2563eb" />
      <path
        d="M7 12.5l3.2 3.2L17 9"
        fill="none"
        stroke="#fff"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
