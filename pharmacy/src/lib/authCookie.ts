/**
 * Auth cookie naming, kept byte-for-byte compatible with the main tenant
 * frontend (frontend/src/lib/auth-cookie.ts).
 *
 * The two apps are separate Next servers but they share a host in every
 * deployment that matters, and cookies are not port-scoped. Naming the cookie
 * the same way is what lets a pharmacist who signed in on the main app walk
 * into the pharmacy terminal already authenticated - and, more importantly,
 * what makes a logout in either app end the session in both.
 */

export const LEGACY_AUTH_COOKIE_NAME = 'auth_token';
const SCOPED_AUTH_COOKIE_PREFIX = 'auth_token__';
const ADMIN_COOKIE_SCOPE = 'admin';

export function normalizeAuthCookieScope(value: string | null | undefined): string {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || normalized === 'www') {
    return ADMIN_COOKIE_SCOPE;
  }
  return normalized;
}

export function getScopedAuthCookieName(scope: string | null | undefined): string {
  return `${SCOPED_AUTH_COOKIE_PREFIX}${normalizeAuthCookieScope(scope)}`;
}

/**
 * Cookie names to read, most specific first. The legacy unscoped name stays in
 * the list so a session minted before scoping was introduced still resolves.
 */
export function getAuthCookieLookupNames(scope: string | null | undefined): string[] {
  return Array.from(new Set([getScopedAuthCookieName(scope), LEGACY_AUTH_COOKIE_NAME]));
}

/**
 * Which scope a freshly issued token is stored under.
 *
 * A TENANT user is filed under their own tenant slug rather than the host's,
 * so signing in to the wrong clinic cannot silently overwrite the session for
 * the right one.
 */
export function resolveAuthCookieStorageScope(params: {
  detectedSubdomain: string | null;
  userType?: string | null;
  tenantSlug?: string | null;
}): string {
  const userType = params.userType?.trim().toUpperCase() ?? null;

  if (userType === 'ADMIN') {
    return ADMIN_COOKIE_SCOPE;
  }
  if (userType === 'TENANT' && params.tenantSlug) {
    return normalizeAuthCookieScope(params.tenantSlug);
  }
  return normalizeAuthCookieScope(params.detectedSubdomain);
}

/**
 * Whether a 401 from the API should end the session here.
 *
 * Only the session probe may. This app's cookie is shared with the main tenant
 * frontend on the same host, so clearing it signs the operator out of the whole
 * platform - and a 401 usually means "not this endpoint, not this role", not
 * "your session is over". Acting on every one of them threw people out of the
 * EMR they were working in because a counter screen asked for something their
 * role did not hold.
 *
 * `/auth/me` is the exception because it asks exactly one question: does this
 * token still belong to somebody. Every screen calls it on load, so a genuinely
 * dead token is still discovered on the next page view - which is what stops a
 * stale cookie bouncing the operator between /login and / for ever.
 *
 * A request that carried no token has no session to end.
 */
export function shouldEndSessionOnUnauthorized(params: {
  pathname: string;
  hasToken: boolean;
}): boolean {
  return params.hasToken && params.pathname.endsWith('/auth/me');
}

/**
 * `Set-Cookie` values that delete the session, as literal header strings.
 *
 * Two variants per cookie name, and both have to go out: this app writes the
 * cookie with a `Domain` when it can, the main tenant frontend writes it
 * host-only on the same host, and a `Domain=` deletion does not touch a
 * host-only cookie.
 *
 * Returned as strings rather than set through `NextResponse.cookies`, which
 * keys by cookie *name* - so setting the same name twice keeps only the last.
 * That is exactly how this broke: the host-only deletion was overwritten by the
 * domain one, only the domain one was ever sent, and the cookie the session
 * actually lives in survived every logout.
 */
export function buildClearedAuthCookieHeaders(params: {
  scope: string | null;
  cookieDomain?: string;
  secure: boolean;
}): string[] {
  const serialize = (name: string, domain?: string): string =>
    [
      `${name}=`,
      'Path=/',
      'Max-Age=0',
      ...(domain ? [`Domain=${domain}`] : []),
      'HttpOnly',
      'SameSite=Lax',
      ...(params.secure ? ['Secure'] : []),
    ].join('; ');

  return getAuthCookieLookupNames(params.scope).flatMap((name) => [
    serialize(name),
    ...(params.cookieDomain ? [serialize(name, params.cookieDomain)] : []),
  ]);
}
