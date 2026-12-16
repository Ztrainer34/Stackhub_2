import { startNavigation } from "@/lib/navigation-loading";

// Next calls this for every client-side navigation: links, router.push/replace
// and back/forward.
export function onRouterTransitionStart(url: string) {
  startNavigation(url, window.location.href);
}
