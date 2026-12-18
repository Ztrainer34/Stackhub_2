import { cn } from "@/lib/utils";

export const LOADER_SRC = "/loader.svg";

/** The StackHub loader. The animation lives inside the SVG file. */
export function Loader({ className }: { className?: string }) {
  return (
    <div role="status" className={cn("flex items-center justify-center py-16", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={LOADER_SRC} alt="Loading" width={128} height={128} />
    </div>
  );
}
