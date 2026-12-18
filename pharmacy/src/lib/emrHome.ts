/**
 * Where the EMR lives, from here.
 *
 * This terminal is one of two apps sharing a host and a session. The EMR is the
 * front door: a pharmacist signs in there and is sent straight here, so signing
 * out has to put them back at that same door rather than at this app's own
 * login - otherwise the way out and the way in are two different screens, and
 * the one they know is the one they never see again.
 *
 * Resolved from the host the operator is already on, for the same reason the
 * EMR resolves this app that way: the tenant is in the subdomain, and a
 * configured absolute URL would send Acme's pharmacist to whichever clinic was
 * configured at build time.
 */

/** Explicit origin, for a deployment where the EMR is not this host on a port. */
const EMR_ORIGIN = process.env.NEXT_PUBLIC_EMR_ORIGIN?.trim();

/** The port the tenant frontend binds. */
const EMR_PORT = process.env.NEXT_PUBLIC_EMR_PORT?.trim() || '3000';

function stripTrailingSlash(value: string): string {
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

/**
 * The EMR's sign-in page, or null when this build cannot place it.
 *
 * Null rather than a guess: a sign-out that navigates somewhere wrong is worse
 * than one that stays on this app's own login, because the operator ends up on
 * a page that looks like a different product.
 */
export function resolveEmrLoginUrl(
  location: Pick<Location, 'protocol' | 'hostname'> | null | undefined,
): string | null {
  if (EMR_ORIGIN) {
    return `${stripTrailingSlash(EMR_ORIGIN)}/login`;
  }

  const hostname = location?.hostname?.trim();
  if (!hostname) {
    return null;
  }

  const protocol = location?.protocol === 'https:' ? 'https:' : 'http:';
  return `${protocol}//${hostname}:${EMR_PORT}/login`;
}

/**
 * The EMR's set-a-new-password page for a sign-in that must change its
 * temporary password first. That page finishes the sign-in and sends a
 * pharmacy-only account back here. Null when the EMR cannot be placed.
 */
export function resolvePasswordChangeUrl(
  location: Pick<Location, 'protocol' | 'hostname'> | null | undefined,
  challengeToken: string | null | undefined,
  tenantSlug: string | null | undefined,
): string | null {
  if (!challengeToken) return null;
  const query = new URLSearchParams({ challengeToken });
  if (tenantSlug) query.set('tenantSlug', tenantSlug);
  return resolveEmrUrl(location, `/force-password-change?${query.toString()}`);
}

/**
 * Where signing out lands. A hospital's pharmacist goes back to the EMR, the
 * door they came in through. An outside pharmacy's staff sign in here, to their
 * own app, so they come back here too, not to the hospital's sign-in page.
 */
export function signOutDestination(
  isPharmacyOperator: boolean,
  emrLoginUrl: string | null,
  ownLoginUrl: string,
): string {
  if (isPharmacyOperator) return ownLoginUrl;
  return emrLoginUrl ?? ownLoginUrl;
}

/** The same, against the page the operator is on. Null on the server. */
export function resolveEmrLoginUrlFromWindow(): string | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return resolveEmrLoginUrl(window.location);
}

/**
 * A page of the EMR, for a notification that points there. Same origin rules
 * as the sign-in page; `path` must be a same-site path (see notificationLinks).
 */
export function resolveEmrUrl(
  location: Pick<Location, 'protocol' | 'hostname'> | null | undefined,
  path: string,
): string | null {
  const login = resolveEmrLoginUrl(location);
  if (!login || !path.startsWith('/') || path.startsWith('//')) {
    return null;
  }
  return `${login.slice(0, -'/login'.length)}${path}`;
}
