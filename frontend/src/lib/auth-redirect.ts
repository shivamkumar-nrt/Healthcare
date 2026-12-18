"use client";

type LoginLikeResponse = {
  tenantSlug?: string | null;
  userType?: string | null;
  tenant?: {
    slug?: string | null;
  } | null;
  user?: {
    tenant?: string | null;
  } | null;
};

export function resolveTenantSlug(
  response: LoginLikeResponse,
): string | undefined {
  const normalizedUserType = response.userType?.toUpperCase();
  if (normalizedUserType === "ADMIN") {
    return undefined;
  }

  const slug =
    response.tenantSlug ??
    response.tenant?.slug ??
    response.user?.tenant ??
    undefined;
  if (!slug) return undefined;

  const normalized = slug.trim().toLowerCase();
  if (!normalized || normalized === "admin" || normalized === "www") {
    return undefined;
  }

  return normalized;
}

function normalizeSlug(value: string | null | undefined): string | undefined {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || normalized === "admin" || normalized === "www") {
    return undefined;
  }

  return normalized;
}

/**
 * Where to send someone after they sign in.
 *
 * Their clinic's host, and that is all. This used to also build a
 * branch-prefixed path and, off a branch host, an absolute URL onto the parent
 * clinic — the redirect half of a branch being a tenant with a login of its
 * own. One login per clinic now, so one destination.
 */
export function buildTenantAwareRedirect(
  pathWithQuery: string,
  tenantSlug?: string,
): string {
  const currentHost = window.location.host;
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost";
  const isLocalhost = currentHost.includes("localhost");
  const portSegment = window.location.port ? `:${window.location.port}` : "";
  const protocol = window.location.protocol;
  const cleanPath = pathWithQuery.replace("/admin", "");

  if (isLocalhost || !tenantSlug) {
    return pathWithQuery;
  }

  return `${protocol}//${tenantSlug}.${rootDomain}${portSegment}${cleanPath}`;
}

export function navigateClient(
  target: string,
  push: (href: string) => void,
): void {
  if (!target.startsWith("http")) {
    push(target);
    return;
  }

  const url = new URL(target);
  if (
    url.host === window.location.host &&
    url.protocol === window.location.protocol
  ) {
    push(`${url.pathname}${url.search}${url.hash}`);
    return;
  }

  window.location.href = target;
}

/**
 * Where a completed sign-in goes: a full page load, never a client-side push.
 *
 * The permission and menu state in memory was loaded before the session
 * existed (or for the previous user); a fresh load makes the app read the new
 * session's role, permissions and plan from scratch, so the menus are right on
 * the first screen.
 */
export function navigateAfterSignIn(target: string): void {
  window.location.assign(target);
}
