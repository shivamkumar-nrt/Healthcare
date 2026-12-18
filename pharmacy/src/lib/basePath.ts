/**
 * The path this app is mounted under, when it is not the root of its host.
 *
 * In production the terminal is served from the EMR's own host, at
 * `<tenant>.<root domain>/pharmacy`, so the tenant subdomain and the session
 * cookie are the EMR's without any cross-origin hop. Next applies the base path
 * to `<Link>`, the router and `redirect()` by itself; everything that builds a
 * URL by hand - API calls, full-page navigations, upload paths used as image
 * sources - goes through here instead.
 *
 * Set by NEXT_PUBLIC_BASE_PATH at build time. Empty in development, where the
 * terminal owns its own port.
 */

/** `''` or `/segment[/segment...]`, with no trailing slash. Throws on anything else. */
export function normalizeBasePath(raw: string | null | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  if (!/^(\/[A-Za-z0-9._~-]+)+$/.test(trimmed)) {
    throw new Error(
      `NEXT_PUBLIC_BASE_PATH must look like "/pharmacy" (got ${JSON.stringify(raw)}).`,
    );
  }
  return trimmed;
}

export const BASE_PATH = normalizeBasePath(process.env.NEXT_PUBLIC_BASE_PATH);

/** An app path (`/login`, `/api/v1/...`) as the browser has to request it. */
export function joinBasePath(basePath: string, path: string): string {
  const withSlash = path.startsWith('/') ? path : `/${path}`;
  if (!basePath) return withSlash;
  return withSlash === '/' ? basePath : `${basePath}${withSlash}`;
}

/** The app path behind a browser pathname, or null if it is outside this app. */
export function stripBasePathFrom(basePath: string, pathname: string): string | null {
  if (!basePath) return pathname;
  if (pathname === basePath) return '/';
  return pathname.startsWith(`${basePath}/`) ? pathname.slice(basePath.length) : null;
}

export function withBasePath(path: string): string {
  return joinBasePath(BASE_PATH, path);
}

export function stripBasePath(pathname: string): string | null {
  return stripBasePathFrom(BASE_PATH, pathname);
}
