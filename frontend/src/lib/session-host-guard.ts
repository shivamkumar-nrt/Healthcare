const RESERVED_SUBDOMAINS = new Set(["admin", "www", "patient"]);
const TENANT_PUBLIC_CLINIC_PATHS = new Set([
  "/",
  "/services",
  "/about",
  "/contact",
  "/book-appointment",
  "/clinic",
]);

const STAFF_AUTH_PATHS = new Set([
  "/login",
  "/otp-verification",
  "/forgot-password",
  "/reset-password",
  "/force-password-change",
  "/authenticator-setup",
]);

type SessionHostAccessParams = {
  currentSubdomain: string | null;
  branchSlug?: string | null;
  userType?: string | null;
  tenantSlug?: string | null;
};

type StaffSessionRequestParams = {
  pathname: string;
  detectedSubdomain: string | null;
  branchSlug?: string | null;
  hasAuthToken: boolean;
  userType?: string | null;
  tenantSlug?: string | null;
  tenantStatus?: string | null;
  requiresPaymentGate?: boolean;
  subscriptionActive?: boolean | null;
};

export type StaffSessionRequestDecision = {
  shouldValidate: boolean;
  shouldTreatAsAuthenticated: boolean;
  shouldClearCookie: boolean;
  requiresPaymentGate: boolean;
  requiresSubscriptionGate: boolean;
  tenantStatus: string | null;
};

export function normalizeTenantSubdomain(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  if (!normalized || RESERVED_SUBDOMAINS.has(normalized)) {
    return null;
  }

  return normalized;
}

function normalizeUserType(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toUpperCase();
  return normalized || null;
}

function normalizeGuardPath(pathname: string): string {
  return pathname.startsWith("/admin") ? pathname.slice(6) || "/" : pathname;
}

function normalizeTenantPublicClinicPath(pathname: string): string {
  const normalized = normalizeGuardPath(pathname);

  if (normalized === "/tenant") {
    return "/";
  }

  if (normalized.startsWith("/tenant/")) {
    return normalized.slice("/tenant".length) || "/";
  }

  return normalized || "/";
}

function isTenantPublicClinicPath(pathname: string): boolean {
  const normalized = normalizeTenantPublicClinicPath(pathname);

  return (
    TENANT_PUBLIC_CLINIC_PATHS.has(normalized) ||
    normalized === "/doctors" ||
    normalized.startsWith("/doctors/") ||
    normalized.startsWith("/clinic/")
  );
}

function isPatientPortalPath(pathname: string): boolean {
  return pathname === "/patient" || pathname.startsWith("/patient/");
}

export function shouldValidateStaffSessionForPath(
  pathname: string,
  detectedSubdomain: string | null,
): boolean {
  const normalizedPath = normalizeGuardPath(pathname);
  const currentSubdomain = normalizeTenantSubdomain(detectedSubdomain);

  if (STAFF_AUTH_PATHS.has(normalizedPath)) {
    return true;
  }

  if (
    normalizedPath === "/" ||
    normalizedPath === "/public" ||
    normalizedPath.startsWith("/onboarding") ||
    isPatientPortalPath(normalizedPath)
  ) {
    return false;
  }

  if (currentSubdomain === null) {
    return true;
  }

  return !isTenantPublicClinicPath(normalizedPath);
}

// Security-critical host policy for shared auth cookies. A valid JWT alone is not
// enough: the session must also belong to the current host/subdomain.
export function isSessionAllowedOnHost({
  currentSubdomain,
  branchSlug,
  userType,
  tenantSlug,
}: SessionHostAccessParams): boolean {
  const normalizedCurrentHost = currentSubdomain?.trim().toLowerCase() ?? null;
  if (normalizedCurrentHost === "patient") {
    return false;
  }

  const normalizedCurrentSubdomain = normalizeTenantSubdomain(currentSubdomain);
  const normalizedBranchSlug = normalizeTenantSubdomain(branchSlug);
  const normalizedUserType = normalizeUserType(userType);
  const normalizedTenantSlug = normalizeTenantSubdomain(tenantSlug);

  if (normalizedUserType === "ADMIN") {
    return normalizedCurrentSubdomain === null;
  }

  if (normalizedUserType === "TENANT") {
    if (normalizedBranchSlug) {
      return (
        normalizedTenantSlug === normalizedBranchSlug ||
        (normalizedCurrentSubdomain !== null &&
          normalizedTenantSlug !== null &&
          normalizedCurrentSubdomain === normalizedTenantSlug)
      );
    }

    return (
      normalizedCurrentSubdomain !== null &&
      normalizedTenantSlug !== null &&
      normalizedCurrentSubdomain === normalizedTenantSlug
    );
  }

  return false;
}

export function resolveStaffSessionRequestDecision({
  pathname,
  detectedSubdomain,
  branchSlug,
  hasAuthToken,
  userType,
  tenantSlug,
  tenantStatus,
  requiresPaymentGate,
  subscriptionActive: _subscriptionActive,
}: StaffSessionRequestParams): StaffSessionRequestDecision {
  void _subscriptionActive;

  if (!hasAuthToken) {
    return {
      shouldValidate: false,
      shouldTreatAsAuthenticated: false,
      shouldClearCookie: false,
      requiresPaymentGate: false,
      requiresSubscriptionGate: false,
      tenantStatus: null,
    };
  }

  const shouldValidate = shouldValidateStaffSessionForPath(
    pathname,
    detectedSubdomain,
  );

  if (!shouldValidate) {
    return {
      shouldValidate: false,
      shouldTreatAsAuthenticated: true,
      shouldClearCookie: false,
      requiresPaymentGate: false,
      requiresSubscriptionGate: false,
      tenantStatus: null,
    };
  }

  const isAllowed = isSessionAllowedOnHost({
    currentSubdomain: detectedSubdomain,
    branchSlug,
    userType,
    tenantSlug,
  });
  const isTenantUser = normalizeUserType(userType) === "TENANT";

  return {
    shouldValidate: true,
    shouldTreatAsAuthenticated: isAllowed,
    shouldClearCookie: !isAllowed,
    requiresPaymentGate:
      isAllowed &&
      isTenantUser &&
      Boolean(requiresPaymentGate) &&
      (tenantStatus === "pending_payment" || tenantStatus === "payment_review"),
    requiresSubscriptionGate: false,
    tenantStatus: tenantStatus ?? null,
  };
}
