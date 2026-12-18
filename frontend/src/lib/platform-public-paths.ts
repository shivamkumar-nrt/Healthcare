/*
 * Public pages of the platform (root-domain) marketing site.
 *
 * Used only by the admin-host route guard: anything not listed here still
 * requires a staff session on the root domain. Keep this an explicit
 * allow-list — dynamic segments are matched by shape, never by prefix alone,
 * so a new admin route can't become public by accident.
 */

const STATIC_PATHS = new Set([
  "/features",
  "/pricing",
  "/about",
  "/contact",
  "/security",
  "/hospitals",
  "/doctors",
]);

const DYNAMIC_PATTERNS = [
  /^\/features\/[a-z0-9-]{1,80}$/,
  /^\/hospitals\/[a-z0-9-]{1,63}$/i,
  /^\/doctors\/[a-z0-9-]{1,120}$/i,
];

export function isPlatformPublicPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, "") || "/";
  return (
    STATIC_PATHS.has(path) ||
    DYNAMIC_PATTERNS.some((pattern) => pattern.test(path))
  );
}

/** True for the platform's own host (root domain, www/admin, localhost). */
export function isPlatformHost(host: string, rootDomain: string): boolean {
  const name = host.split(":")[0].toLowerCase();
  const root = rootDomain.split(":")[0].toLowerCase();
  return (
    name === "localhost" ||
    name === root ||
    name === `www.${root}` ||
    name === `admin.${root}`
  );
}
