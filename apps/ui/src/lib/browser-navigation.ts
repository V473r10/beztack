/**
 * Leave the app for an external page (provider checkout, hosted billing).
 *
 * Every external redirect goes through this one function so tests can mock it
 * instead of fighting `window.location`. Ported from lncd
 * `apps/ui/src/lib/browser-navigation.ts`.
 */
export function redirectToExternalUrl(url: string): void {
  window.location.href = url;
}

/**
 * Open an in-app page with a full page load, dropping what the app holds in
 * memory. `path` must already be a safe in-app path (`lib/auth-redirect.ts`).
 */
export function loadPage(path: string): void {
  window.location.replace(path);
}

/** The path open right now, for code that runs after a wait and outside React. */
export function currentPath(): string {
  return window.location.pathname;
}
