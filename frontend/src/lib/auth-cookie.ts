export const LEGACY_AUTH_COOKIE_NAME = "auth_token";
const SCOPED_AUTH_COOKIE_PREFIX = "auth_token__";
const ADMIN_COOKIE_SCOPE = "admin";
export const PATIENT_COOKIE_SCOPE = "patient";

type AuthCookieStorageScopeParams = {
  detectedSubdomain: string | null;
  userType?: string | null;
  tenantSlug?: string | null;
};

type AuthCookieLookupOptions = {
  includePatientScope?: boolean;
  preferPatientScope?: boolean;
};

export function normalizeAuthCookieScope(
  value: string | null | undefined,
): string {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || normalized === "www") {
    return ADMIN_COOKIE_SCOPE;
  }

  return normalized;
}

export function getScopedAuthCookieName(scope: string): string {
  return `${SCOPED_AUTH_COOKIE_PREFIX}${normalizeAuthCookieScope(scope)}`;
}

export function getAuthCookieLookupNames(
  detectedSubdomain: string | null | undefined,
  options: AuthCookieLookupOptions = {},
): string[] {
  const currentScope = normalizeAuthCookieScope(detectedSubdomain);
  const patientCookieName = getScopedAuthCookieName(PATIENT_COOKIE_SCOPE);
  const scopedCookieName = getScopedAuthCookieName(currentScope);

  return Array.from(
    new Set(
      options.includePatientScope && options.preferPatientScope
        ? [patientCookieName, scopedCookieName, LEGACY_AUTH_COOKIE_NAME]
        : [
            scopedCookieName,
            ...(options.includePatientScope ? [patientCookieName] : []),
            LEGACY_AUTH_COOKIE_NAME,
          ],
    ),
  );
}

// Security-sensitive cookie routing. Sessions are stored per tenant/admin scope
// so one browser can keep separate authenticated contexts simultaneously.
export function resolveAuthCookieStorageScope({
  detectedSubdomain,
  userType,
  tenantSlug,
}: AuthCookieStorageScopeParams): string {
  const normalizedUserType = userType?.trim().toUpperCase() ?? null;

  if (normalizedUserType === "ADMIN") {
    return ADMIN_COOKIE_SCOPE;
  }

  if (normalizedUserType === "PATIENT") {
    return PATIENT_COOKIE_SCOPE;
  }

  if (normalizedUserType === "TENANT" && tenantSlug) {
    return normalizeAuthCookieScope(tenantSlug);
  }

  return normalizeAuthCookieScope(detectedSubdomain);
}
