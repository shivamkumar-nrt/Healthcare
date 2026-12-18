// Security-critical helpers for proxy auth responses. The proxy must normalize
// backend auth payloads before it decides cookie scope or cross-tenant access.
type ProxyAuthMetadataOptions = {
  isPatientAuthResponse?: boolean;
};

type ProxyAuthMismatchParams = {
  detectedSubdomain: string | null;
  branchSlug?: string | null;
  isTenantSubdomain: boolean;
  loginUserType: string | null;
  loginTenantSlug: string | null;
  loginParentTenantSlug?: string | null;
};

type UnknownRecord = Record<string, unknown>;

export type ProxyAuthMetadata = {
  accessToken: string | null;
  userType: string | null;
  tenantSlug: string | null;
  branchSlug: string | null;
  parentTenantSlug: string | null;
  tenantStatus: string | null;
  requiresPaymentGate: boolean;
  trustedDeviceToken: string | null;
  trustedDeviceExpiresAt: string | null;
};

function asRecord(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === "object"
    ? (value as UnknownRecord)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asBoolean(value: unknown): boolean {
  return value === true;
}

function normalizeUserType(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toUpperCase();
  return normalized || null;
}

export function normalizeProxyTenantSlug(
  value: string | null | undefined,
): string | null {
  if (!value) {
    return null;
  }

  const normalized = value.trim().toLowerCase();
  return normalized || null;
}

export function shouldHandleProxyAuthCookie(pathname: string): boolean {
  return (
    pathname.includes("/auth/login") ||
    pathname.includes("/auth/verify-otp") ||
    pathname.includes("/auth/complete-initial-password-change") ||
    pathname.includes("/patient-auth/login") ||
    pathname.includes("/patient-auth/register/verify-otp") ||
    pathname.includes("/patient-auth/setup-password/complete") ||
    pathname.includes("/patient-auth/reset-password") ||
    pathname.includes("/patient-auth/verify-otp") ||
    pathname.includes("/auth/verify-authenticator") ||
    pathname.includes("/auth/authenticator-enrollment/verify")
  );
}

export function extractProxyAuthMetadata(
  responseBody: unknown,
  options: ProxyAuthMetadataOptions = {},
): ProxyAuthMetadata {
  const responseRecord = asRecord(responseBody);
  const payload = asRecord(responseRecord?.data) ?? responseRecord;
  const userRecord = asRecord(payload?.user);

  const userType = options.isPatientAuthResponse
    ? "PATIENT"
    : normalizeUserType(
        asString(payload?.userType) ?? asString(userRecord?.userType),
      );

  return {
    accessToken:
      asString(responseRecord?.access_token) ?? asString(payload?.access_token),
    userType,
    tenantSlug: normalizeProxyTenantSlug(
      asString(payload?.tenantSlug) ?? asString(userRecord?.tenant),
    ),
    branchSlug: normalizeProxyTenantSlug(asString(payload?.branchSlug)),
    parentTenantSlug: normalizeProxyTenantSlug(
      asString(payload?.parentTenantSlug),
    ),
    tenantStatus:
      asString(payload?.tenantStatus) ?? asString(userRecord?.tenantStatus),
    requiresPaymentGate: asBoolean(payload?.requiresPaymentGate),
    trustedDeviceToken: asString(payload?.trustedDeviceToken),
    trustedDeviceExpiresAt: asString(payload?.trustedDeviceExpiresAt),
  };
}

export function stripTrustedDeviceMetadata(responseBody: unknown): unknown {
  const responseRecord = asRecord(responseBody);
  const payload = asRecord(responseRecord?.data);
  if (!payload) {
    return responseBody;
  }

  const sanitizedPayload = { ...payload };
  delete sanitizedPayload.trustedDeviceToken;
  delete sanitizedPayload.trustedDeviceExpiresAt;

  return {
    ...responseRecord,
    data: sanitizedPayload,
  };
}

export function isTenantLoginMismatch({
  detectedSubdomain,
  branchSlug,
  isTenantSubdomain,
  loginUserType,
  loginTenantSlug,
  loginParentTenantSlug,
}: ProxyAuthMismatchParams): boolean {
  if (!isTenantSubdomain) {
    return false;
  }

  const currentSubdomain = normalizeProxyTenantSlug(detectedSubdomain);
  const currentBranch = normalizeProxyTenantSlug(branchSlug);
  if (loginUserType === "ADMIN") {
    return true;
  }

  if (currentBranch) {
    return loginTenantSlug !== null && loginTenantSlug !== currentBranch;
  }

  return (
    loginTenantSlug !== null &&
    currentSubdomain !== null &&
    loginTenantSlug !== currentSubdomain &&
    normalizeProxyTenantSlug(loginParentTenantSlug) !== currentSubdomain
  );
}
