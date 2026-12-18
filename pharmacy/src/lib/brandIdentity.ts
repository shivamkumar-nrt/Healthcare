/**
 * Who the clinic is, according to the clinic.
 *
 * The counter used to introduce itself as "TWACHA EMR / Multi-Pharmacy
 * Enterprise / v4.2 RBAC" on every screen, with the browser tab reading
 * "Twacha Pharmacy ERP - Klinivate". None of that came from anywhere: it was
 * one customer's name, a tagline nobody wrote, and a version number this build
 * does not have, typed into the markup. Any other clinic installing this saw
 * somebody else's brand on their own counter.
 *
 * `GET /settings/branding/public` already carries the real answer - it is
 * unauthenticated and tenant-resolved, which is why the colours could already
 * be worn before sign-in - and it returns `appName`, `logoUrl`, `metaTitle`
 * and `currencySymbol` alongside them. Those were being fetched and thrown
 * away. This reads them.
 *
 * What is *not* taken from the tenant is the descriptor under the wordmark.
 * The branding tagline belongs to the clinic's admin dashboard ("Admin
 * Dashboard" for this tenant); saying that at a dispensing counter would be
 * wrong. What this screen is, is this app's own fact, so it stays here.
 */

import { withBasePath } from './basePath';
import { resolveTenantSubdomain } from './tenantHost';

export interface TenantBrandIdentity {
  /** The clinic's product name, as shown in the sidebar and on sign-in. */
  appName: string;
  /** What the browser tab says. */
  metaTitle: string;
  /** A path this app can actually load, or null when the clinic has no logo. */
  logoUrl: string | null;
  currencySymbol: string;
  supportEmail: string | null;
}

/** What this screen is. This app's own fact, not the tenant's. */
export const COUNTER_DESCRIPTOR = 'Pharmacy counter';

/**
 * Used until the call answers, and if it never does.
 *
 * The product's own name rather than any customer's - a terminal that cannot
 * reach the branding endpoint should look unbranded, not look like it belongs
 * to a different clinic.
 */
export const FALLBACK_IDENTITY: TenantBrandIdentity = {
  appName: 'Klinivate',
  metaTitle: 'Klinivate Pharmacy',
  logoUrl: null,
  currencySymbol: '₹',
  supportEmail: null,
};

export interface BrandingPayload {
  appName?: string | null;
  metaTitle?: string | null;
  logoUrl?: string | null;
  currencySymbol?: string | null;
  supportEmail?: string | null;
}

function clean(value: string | null | undefined): string | null {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || null;
}

/**
 * Uploads live on the backend, not in this app's `public/`.
 *
 * The proxy already rewrites `/public/uploads/...` to the backend's asset
 * route, so a stored path is left exactly as it is and an absolute URL is
 * passed through. Anything else - a bare filename, say - is treated as no
 * logo rather than guessed at, because a guessed path renders as a broken
 * image, which looks worse than the mark this app falls back to.
 */
export function resolveBrandLogoUrl(value: string | null | undefined): string | null {
  const trimmed = clean(value);
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/public/') || trimmed.startsWith('/api/')) return withBasePath(trimmed);
  return null;
}

export function toBrandIdentity(payload: BrandingPayload | null | undefined): TenantBrandIdentity {
  const appName = clean(payload?.appName) ?? FALLBACK_IDENTITY.appName;
  return {
    appName,
    // A clinic that set a meta title meant it for the tab; one that did not
    // gets its own name there rather than the product's.
    metaTitle: clean(payload?.metaTitle) ?? appName,
    logoUrl: resolveBrandLogoUrl(payload?.logoUrl),
    currencySymbol: clean(payload?.currencySymbol) ?? FALLBACK_IDENTITY.currencySymbol,
    supportEmail: clean(payload?.supportEmail),
  };
}

/**
 * The same identity, resolved on the server so the browser tab is right on the
 * very first paint rather than after a client fetch.
 *
 * Tenant is carried by `x-tenant-subdomain`, which is exactly what the proxy
 * sets on every browser request - deliberately the same mechanism, so a change
 * to how tenants are resolved cannot fix one path and leave the other behind.
 * Never throws: a terminal whose branding call fails still has to render.
 */
export async function fetchBrandIdentityForHost(
  host: string | null | undefined,
): Promise<TenantBrandIdentity> {
  const subdomain = resolveTenantSubdomain(host);
  const base = process.env.BACKEND_INTERNAL_URL || 'http://localhost:3010';
  try {
    const response = await fetch(`${base}/api/v1/settings/branding/public`, {
      headers: subdomain ? { 'x-tenant-subdomain': subdomain } : {},
      // Branding changes rarely and this runs on every document request.
      next: { revalidate: 300 },
    });
    if (!response.ok) return FALLBACK_IDENTITY;
    const body: unknown = await response.json();
    const data =
      body && typeof body === 'object' && 'data' in body
        ? (body as { data?: BrandingPayload }).data
        : (body as BrandingPayload);
    return toBrandIdentity(data);
  } catch {
    return FALLBACK_IDENTITY;
  }
}
