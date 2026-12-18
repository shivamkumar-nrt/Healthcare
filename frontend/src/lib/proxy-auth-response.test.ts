import assert from "node:assert/strict";
import test from "node:test";

import {
  getScopedAuthCookieName,
  resolveAuthCookieStorageScope,
} from "./auth-cookie.ts";
import {
  extractProxyAuthMetadata,
  isTenantLoginMismatch,
  shouldHandleProxyAuthCookie,
  stripTrustedDeviceMetadata,
} from "./proxy-auth-response.ts";

test("stores a root-host tenant login under the tenant-scoped auth cookie", () => {
  const metadata = extractProxyAuthMetadata({
    statusCode: 200,
    data: {
      challengeType: "LOGIN_SUCCESS",
        access_token: "tenant-token",
        tenantSlug: "tenant-a",
        branchSlug: "tenant-a",
        parentTenantSlug: "parent-a",
        user: {
          id: "user-1",
          email: "staff@example.com",
        userType: "TENANT",
        tenant: "tenant-a",
        tenantStatus: "active",
      },
    },
  });

  const cookieScope = resolveAuthCookieStorageScope({
    detectedSubdomain: null,
    userType: metadata.userType,
    tenantSlug: metadata.tenantSlug,
  });

  assert.equal(metadata.accessToken, "tenant-token");
  assert.equal(metadata.userType, "TENANT");
  assert.equal(metadata.tenantSlug, "tenant-a");
  assert.equal(metadata.branchSlug, "tenant-a");
  assert.equal(metadata.parentTenantSlug, "parent-a");
  assert.equal(getScopedAuthCookieName(cookieScope), "auth_token__tenant-a");
});

test("stores a root-host admin login under the admin-scoped auth cookie", () => {
  const metadata = extractProxyAuthMetadata({
    statusCode: 200,
    data: {
      challengeType: "LOGIN_SUCCESS",
      access_token: "admin-token",
      user: {
        id: "user-1",
        email: "admin@example.com",
        userType: "ADMIN",
        tenant: null,
      },
    },
  });

  const cookieScope = resolveAuthCookieStorageScope({
    detectedSubdomain: null,
    userType: metadata.userType,
    tenantSlug: metadata.tenantSlug,
  });

  assert.equal(getScopedAuthCookieName(cookieScope), "auth_token__admin");
});

test("keeps tenant-subdomain logins on the matching tenant scope", () => {
  const metadata = extractProxyAuthMetadata({
    statusCode: 200,
    data: {
      challengeType: "LOGIN_SUCCESS",
      access_token: "tenant-token",
      tenantSlug: "tenant-a",
      user: {
        userType: "TENANT",
        tenant: "tenant-a",
      },
    },
  });

  const cookieScope = resolveAuthCookieStorageScope({
    detectedSubdomain: "tenant-a",
    userType: metadata.userType,
    tenantSlug: metadata.tenantSlug,
  });

  assert.equal(getScopedAuthCookieName(cookieScope), "auth_token__tenant-a");
  assert.equal(
    isTenantLoginMismatch({
      detectedSubdomain: "tenant-a",
      isTenantSubdomain: true,
      loginUserType: metadata.userType,
      loginTenantSlug: metadata.tenantSlug,
    }),
    false,
  );
});

test("handles complete-initial-password-change token responses with tenant scope", () => {
  const metadata = extractProxyAuthMetadata({
    statusCode: 200,
    data: {
      challengeType: "LOGIN_SUCCESS",
      access_token: "tenant-token",
      tenantSlug: "tenant-a",
      user: {
        userType: "TENANT",
        tenant: "tenant-a",
      },
    },
  });

  const cookieScope = resolveAuthCookieStorageScope({
    detectedSubdomain: null,
    userType: metadata.userType,
    tenantSlug: metadata.tenantSlug,
  });

  assert.equal(
    shouldHandleProxyAuthCookie(
      "/api/v1/auth/complete-initial-password-change",
    ),
    true,
  );
  assert.equal(getScopedAuthCookieName(cookieScope), "auth_token__tenant-a");
});

test("rejects wrong-tenant and admin logins on tenant subdomains", () => {
  assert.equal(
    isTenantLoginMismatch({
      detectedSubdomain: "tenant-a",
      isTenantSubdomain: true,
      loginUserType: "TENANT",
      loginTenantSlug: "tenant-b",
    }),
    true,
  );

  assert.equal(
    isTenantLoginMismatch({
      detectedSubdomain: "tenant-a",
      isTenantSubdomain: true,
      loginUserType: "ADMIN",
      loginTenantSlug: null,
    }),
    true,
  );
});

test("allows tenant login on matching branch path slug under parent subdomain", () => {
  assert.equal(
    isTenantLoginMismatch({
      detectedSubdomain: "apollo",
      branchSlug: "indiranagar",
      isTenantSubdomain: true,
      loginUserType: "TENANT",
      loginTenantSlug: "indiranagar",
    }),
    false,
  );
});

test("allows branch tenant login from parent tenant login page", () => {
  assert.equal(
    isTenantLoginMismatch({
      detectedSubdomain: "apollo",
      isTenantSubdomain: true,
      loginUserType: "TENANT",
      loginTenantSlug: "indiranagar",
      loginParentTenantSlug: "apollo",
    }),
    false,
  );
});

test("rejects tenant login on mismatched branch path slug", () => {
  assert.equal(
    isTenantLoginMismatch({
      detectedSubdomain: "apollo",
      branchSlug: "koramangala",
      isTenantSubdomain: true,
      loginUserType: "TENANT",
      loginTenantSlug: "indiranagar",
    }),
    true,
  );
});

test("extracts and strips trusted-device metadata from auth responses", () => {
  const responseBody = {
    statusCode: 200,
    data: {
      challengeType: "LOGIN_SUCCESS",
      access_token: "tenant-token",
      tenantSlug: "tenant-a",
      trustedDeviceToken: "raw-trusted-token",
      trustedDeviceExpiresAt: "2026-04-28T00:00:00.000Z",
      user: {
        userType: "TENANT",
        tenant: "tenant-a",
      },
    },
    error: null,
  };

  const metadata = extractProxyAuthMetadata(responseBody);
  const sanitized = stripTrustedDeviceMetadata(
    responseBody,
  ) as typeof responseBody;

  assert.equal(metadata.trustedDeviceToken, "raw-trusted-token");
  assert.equal(metadata.trustedDeviceExpiresAt, "2026-04-28T00:00:00.000Z");
  assert.equal("trustedDeviceToken" in sanitized.data, false);
  assert.equal("trustedDeviceExpiresAt" in sanitized.data, false);
  assert.equal(sanitized.data.access_token, "tenant-token");
});
