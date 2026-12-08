/* eslint-disable @next/next/no-img-element -- avatars are user uploads on Supabase Storage, sized here */
import { cn } from "@/lib/utils";

/**
 * A small square avatar for a company or person in company lists: the uploaded
 * picture, or initials when there is none.
 */
export function CompanyAvatar({
  name,
  src,
  size = 32,
  round = false,
  className,
}: {
  name: string;
  src?: string | null;
  size?: number;
  round?: boolean;
  className?: string;
}) {
  const initials =
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join("") || "?";
  const shape = round ? "rounded-full" : "rounded-md";
  if (src) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className={cn(shape, "object-cover flex-shrink-0", className)}
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden="true"
      className={cn(
        shape,
        "flex flex-shrink-0 items-center justify-center bg-muted text-xs font-semibold text-foreground",
        className,
      )}
      style={{ width: size, height: size }}
    >
      {initials}
    </span>
  );
}
