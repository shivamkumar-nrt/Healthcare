/**
 * Tenant resolution from the request host.
 *
 * Mirrors the backend's TenancyMiddleware: a bare host (localhost, an IP, the
 * apex domain) carries no tenant, and anything with an extra label in front
 * resolves to that label. When the terminal is reached on a bare host - the
 * usual case for a counter machine bookmarked as localhost:3020 - the
 * PHARMACY_TENANT_SUBDOMAIN env var stands in.
 */

const RESERVED_SUBDOMAINS = new Set(['www', 'admin', 'patient']);

export function getSubdomainFromHost(host: string | null | undefined): string | null {
  if (!host) return null;

  const hostname = host.split(':')[0]?.toLowerCase();
  if (!hostname) return null;

  const isIpAddress = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  if (isIpAddress || hostname === 'localhost') return null;

  const rootDomain = (process.env.ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN)
    ?.trim()
    .toLowerCase();

  if (rootDomain && hostname === rootDomain) return null;

  const labels = hostname.split('.').filter(Boolean);
  // `foo.localhost` is a valid dev tenant host even though it has two labels.
  if (hostname.endsWith('.localhost')) {
    return labels[0] ?? null;
  }
  if (labels.length <= 2) return null;

  return labels[0] ?? null;
}

/**
 * The tenant slug this request runs as, or null for none. Reserved hosts
 * (www/admin/patient) are not tenants.
 */
export function resolveTenantSubdomain(host: string | null | undefined): string | null {
  const fromHost = getSubdomainFromHost(host);
  if (fromHost && !RESERVED_SUBDOMAINS.has(fromHost)) {
    return fromHost;
  }
  if (fromHost && RESERVED_SUBDOMAINS.has(fromHost)) {
    return null;
  }

  const configured = process.env.PHARMACY_TENANT_SUBDOMAIN?.trim().toLowerCase();
  return configured && !RESERVED_SUBDOMAINS.has(configured) ? configured : null;
}

/**
 * Cookie domain to write the session under. Undefined means host-only, which
 * is what localhost and raw IPs require - a Domain attribute they cannot match
 * makes the browser drop the cookie silently.
 */
export function resolveCookieDomain(host: string | null | undefined): string | undefined {
  if (!host) return undefined;

  const hostname = host.split(':')[0]?.toLowerCase();
  if (!hostname) return undefined;

  const isLocalHost = hostname === 'localhost' || hostname.endsWith('.localhost');
  const isIpAddress = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  if (isLocalHost || isIpAddress) return undefined;

  const rootDomain = (process.env.ROOT_DOMAIN || process.env.NEXT_PUBLIC_ROOT_DOMAIN)
    ?.trim()
    .toLowerCase();
  if (rootDomain && (hostname === rootDomain || hostname.endsWith(`.${rootDomain}`))) {
    return rootDomain;
  }

  return undefined;
}
