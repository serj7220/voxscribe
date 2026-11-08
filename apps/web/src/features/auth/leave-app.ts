/**
 * A full page load to another site — the IdP's logout page. Its own module so tests can mock
 * it: jsdom doesn't navigate.
 */
export function leaveApp(url: string): void {
  window.location.assign(url);
}
