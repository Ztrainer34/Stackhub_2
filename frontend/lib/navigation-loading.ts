// Tells the page loader that a client-side navigation to another page started.
// The start comes from instrumentation-client.ts; the loader ends itself when
// the pathname changes.
//
// Deliberately not an app/loading.tsx: that streams the response before the page
// has run, so notFound() and permanentRedirect() on public pages would answer
// 200 instead of 404 / 308.

type Listener = () => void;

const listeners = new Set<Listener>();

export function onPageNavigationStart(listener: Listener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Query and hash changes (filters, sorting, tabs) keep the page on screen. */
export function isOtherPage(href: string, currentHref: string) {
  return new URL(href, currentHref).pathname !== new URL(currentHref).pathname;
}

export function startNavigation(href: string, currentHref: string) {
  if (!isOtherPage(href, currentHref)) return;
  // Next calls us inside the navigation's React transition, where a state update
  // would only render once the new page had arrived. A microtask is outside it.
  queueMicrotask(() => listeners.forEach((listener) => listener()));
}
