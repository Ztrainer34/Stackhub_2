"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Loader, LOADER_SRC } from "@/components/loader";
import { onPageNavigationStart } from "@/lib/navigation-loading";

// Faster navigations than this show no loader, so it does not flash.
export const SHOW_AFTER_MS = 200;
// A navigation that ends on the page it started from never changes the
// pathname: give up rather than stay on screen.
export const GIVE_UP_AFTER_MS = 15_000;

/** Covers the page with the loader while the next one is on its way. */
export function NavigationLoader() {
  const pathname = usePathname();
  // The pathname the pending navigation started from. Once the pathname moves
  // on, the navigation has arrived.
  const [pendingFrom, setPendingFrom] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const pending = pendingFrom === pathname;

  useEffect(() => {
    // Fetch the file now, so it is there when a slow navigation needs it.
    new Image().src = LOADER_SRC;
  }, []);

  useEffect(
    () => onPageNavigationStart(() => setPendingFrom(pathname)),
    [pathname]
  );

  useEffect(() => {
    if (!pending) {
      setPendingFrom(null);
      return;
    }
    const show = setTimeout(() => setVisible(true), SHOW_AFTER_MS);
    const giveUp = setTimeout(() => setPendingFrom(null), GIVE_UP_AFTER_MS);
    return () => {
      clearTimeout(show);
      clearTimeout(giveUp);
      setVisible(false);
    };
  }, [pending]);

  if (!pending || !visible) return null;

  // pointer-events-none: the page underneath stays usable.
  return <Loader className="pointer-events-none fixed inset-0 z-50 bg-background/80" />;
}
