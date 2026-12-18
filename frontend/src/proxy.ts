import { NextRequest, NextResponse } from "next/server";
import {
  getAuthCookieLookupNames,
  getScopedAuthCookieName,
  LEGACY_AUTH_COOKIE_NAME,
  resolveAuthCookieStorageScope,
} from "@/lib/auth-cookie";
import { stripLoginCredentialQueryParams } from "@/lib/auth-url-sanitizer";
import {
  isKnownPatientPortalPath,
  isPatientAuthPortalPath,
  isPatientPublicPortalPath,
  normalizePatientPortalPath,
  patientPortalRoutes,
  toLegacyPatientPortalPath,
} from "@/lib/patient-portal-paths";
import {
  extractProxyAuthMetadata,
  isTenantLoginMismatch,
  shouldHandleProxyAuthCookie,
  stripTrustedDeviceMetadata,
} from "@/lib/proxy-auth-response";
import {
  resolveStaffSessionRequestDecision,
  type StaffSessionRequestDecision,
} from "@/lib/session-host-guard";
import { isTenantPublicClinicPath } from "@/lib/tenant-public-paths";
import { isPlatformPublicPath } from "@/lib/platform-public-paths";
import { TENANT_MODULE_PATH_SEGMENTS } from "@/lib/tenant-module-segments";

type AuthMeProfile = {
  userType?: string | null;
  tenantStatus?: string | null;
  requiresPaymentGate?: boolean;
  subscriptionActive?: boolean | null;
  tenant?: {
    slug?: string | null;
    status?: string | null;
  } | null;
};

// Auth cookies are https-only in production. COOKIE_SECURE=false overrides
// that for a production build served over plain http on this machine
// (docker-compose.built.yml).
const SECURE_COOKIES = process.env.COOKIE_SECURE
  ? process.env.COOKIE_SECURE === "true"
  : process.env.NODE_ENV === "production";

const TRUSTED_DEVICE_COOKIE_PREFIX = "trusted_device__";

// Every dashboard module segment is spread in from one shared list. A module
// missing from any one of these three sets is read as a branch slug and
// stripped from the path, which walks the user out of the app onto the public
// clinic site with no error raised anywhere.
function getTrustedDeviceCookieName(scope: string | null | undefined): string {
  const normalized = (scope || "admin")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "_");
  return `${TRUSTED_DEVICE_COOKIE_PREFIX}${normalized || "admin"}`;
}

export function getSubdomain(host: string | null) {
  if (!host) return null;

  // Clean host (remove port if present)
  const hostname = host.split(":")[0];

  // List of root domains to ignore (localhost, example.com, etc.)
  // Adjust these based on your actual deployment domains
  const rootDomains = [
    "localhost",
    process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost",
    "klinivate.com",
  ];

  // Check if the hostname is a root domain
  if (rootDomains.includes(hostname)) {
    return null; // No subdomain
  }

  // Extract subdomain
  const subdomain = hostname.split(".")[0];
  return subdomain;
}

function resolveCookieDomain(host: string | null): string | undefined {
  if (!host) return undefined;

  const hostname = host.split(":")[0]?.toLowerCase();
  if (!hostname) return undefined;

  const isLocalHost =
    hostname === "localhost" || hostname.endsWith(".localhost");
  const isLocalTestHost =
    hostname === "localtest.me" || hostname.endsWith(".localtest.me");
  const isIpAddress = /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname);
  if (isLocalHost || isLocalTestHost || isIpAddress) {
    return undefined;
  }

  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN?.toLowerCase().trim();
  if (
    rootDomain &&
    (hostname === rootDomain || hostname.endsWith(`.${rootDomain}`))
  ) {
    return rootDomain;
  }

  return undefined;
}

function clearCookieByName(
  response: NextResponse,
  cookieName: string,
  cookieDomain?: string,
): void {
  const baseCookie = {
    httpOnly: true,
    secure: SECURE_COOKIES,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  };

  // Clear host-only cookie variant.
  response.cookies.set(cookieName, "", baseCookie);

  // Clear domain-scoped cookie variant if configured.
  if (cookieDomain) {
    response.cookies.set(cookieName, "", {
      ...baseCookie,
      domain: cookieDomain,
    });
  }
}

function clearAuthTokenCookie(
  response: NextResponse,
  cookieDomain: string | undefined,
  detectedSubdomain: string | null,
  options?: { includePatientScope?: boolean },
): void {
  const cookieNames = [
    ...getAuthCookieLookupNames(detectedSubdomain, options),
  ];
  for (const cookieName of Array.from(new Set(cookieNames))) {
    clearCookieByName(response, cookieName, cookieDomain);
  }
}

function readAuthTokenFromRequest(
  req: NextRequest,
  detectedSubdomain: string | null,
  options?: {
    includePatientScope?: boolean;
    preferPatientScope?: boolean;
  },
): string | undefined {
  const cookieNames = [
    ...getAuthCookieLookupNames(detectedSubdomain, options),
  ];
  for (const cookieName of Array.from(new Set(cookieNames))) {
    const cookieValue = req.cookies.get(cookieName)?.value;
    if (cookieValue) {
      return cookieValue;
    }
  }

  return undefined;
}

// Only a definite "not authenticated" answer from /auth/me ends the session.
function isDefiniteSessionRejection(status: number): boolean {
  return status === 401 || status === 403;
}

async function validateStaffSessionForHost(params: {
  authToken: string;
  backendBaseUrl: string;
  detectedSubdomain: string | null;
  headers: Headers;
  pathname: string;
}): Promise<StaffSessionRequestDecision> {
  const failedDecision = resolveStaffSessionRequestDecision({
    pathname: params.pathname,
    detectedSubdomain: params.detectedSubdomain,
    hasAuthToken: true,
  });

  if (!failedDecision.shouldValidate) {
    return failedDecision;
  }

  // /auth/me was rate limited (429), failed (5xx), timed out or could not be
  // reached: that says nothing about the token. All staff of a clinic share
  // one rate-limit budget there, so reading it as "logged out" signed whole
  // clinics out at random. Keep the cookie and let the page load as signed
  // in; the backend still authorizes every API call. The payment and
  // subscription gates need a real answer, so they are not forced.
  const unknownDecision: StaffSessionRequestDecision = {
    ...failedDecision,
    shouldTreatAsAuthenticated: true,
    shouldClearCookie: false,
    requiresPaymentGate: false,
    requiresSubscriptionGate: false,
  };

  try {
    const sessionHeaders = new Headers(params.headers);
    sessionHeaders.set("authorization", `Bearer ${params.authToken}`);

    const response = await fetch(
      new URL("/api/v1/auth/me", params.backendBaseUrl).toString(),
      {
        method: "GET",
        headers: sessionHeaders,
        cache: "no-store",
      },
    );

    if (!response.ok) {
      return isDefiniteSessionRejection(response.status)
        ? failedDecision
        : unknownDecision;
    }

    const data = await response.json().catch(() => null);
    const payload = (data?.data ?? null) as AuthMeProfile | null;

    return resolveStaffSessionRequestDecision({
      pathname: params.pathname,
      detectedSubdomain: params.detectedSubdomain,
        hasAuthToken: true,
      userType: payload?.userType ?? null,
      tenantSlug: payload?.tenant?.slug ?? null,
      tenantStatus: payload?.tenantStatus ?? payload?.tenant?.status ?? null,
      requiresPaymentGate: payload?.requiresPaymentGate ?? false,
      subscriptionActive:
        typeof payload?.subscriptionActive === "boolean"
          ? payload.subscriptionActive
          : null,
    });
  } catch {
    // Network error or timeout: unknown, not logged out.
    return unknownDecision;
  }
}

async function validatePatientSessionForHost(params: {
  authToken: string;
  backendBaseUrl: string;
  headers: Headers;
}) {
  try {
    const sessionHeaders = new Headers(params.headers);
    sessionHeaders.set("authorization", `Bearer ${params.authToken}`);

    const response = await fetch(
      new URL("/api/v1/patient-auth/me", params.backendBaseUrl).toString(),
      {
        method: "GET",
        headers: sessionHeaders,
        cache: "no-store",
      },
    );

    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Sends an old branch-prefixed link to the same page without the prefix.
 *
 * Branch URLs are gone, but links to them were shared, so `/mg-road/opd/queue`
 * still has to land on `/opd/queue`. Recognised by a **positive** test — the
 * second segment must be a real module — rather than the negative one this
 * replaces, which asked whether the first segment was *not* in an allowlist of
 * module names kept in three copies. A module missing from any one of them was
 * read as a branch and stripped, walking the user out of the app onto the
 * public clinic site with nothing raising an error.
 *
 * Temporary. Delete once the links in circulation have aged out.
 */
function resolveLegacyBranchPrefixRedirect(pathname: string): string | null {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) {
    return null;
  }

  const moduleSegments: readonly string[] = TENANT_MODULE_PATH_SEGMENTS;
  const [first, second] = segments;
  if (
    moduleSegments.includes(first) ||
    !moduleSegments.includes(second)
  ) {
    return null;
  }

  return `/${segments.slice(1).join("/")}`;
}

export default async function proxy(req: NextRequest) {
  const backendBaseUrl =
    process.env.BACKEND_INTERNAL_URL || "http://localhost:3010";
  const headers = new Headers(req.headers);
  const hostname = req.headers.get("host");
  const cookieDomain = resolveCookieDomain(hostname);
  const detectedSubdomain = getSubdomain(hostname);
  const isPatientHost = detectedSubdomain === "patient";
  const isTenantSubdomain =
    Boolean(detectedSubdomain) &&
    detectedSubdomain !== "admin" &&
    detectedSubdomain !== "www" &&
    detectedSubdomain !== "patient";
  const tenantHeaderSubdomain = isTenantSubdomain ? detectedSubdomain : null;
  const subdomain = detectedSubdomain ?? "admin";
  const isPatientPortalApiRequest =
    req.nextUrl.pathname.startsWith("/api/v1/patient-auth/") ||
    req.nextUrl.pathname.startsWith("/api/v1/patient-portal/");
  const isLegacyPatientPortalPath =
    req.nextUrl.pathname === "/patient" ||
    req.nextUrl.pathname.startsWith("/patient/");
  const shouldIncludePatientCookieScope =
    isPatientHost || isLegacyPatientPortalPath || isPatientPortalApiRequest;
  if (isTenantSubdomain && !req.nextUrl.pathname.startsWith("/api")) {
    const legacyRedirect = resolveLegacyBranchPrefixRedirect(
      req.nextUrl.pathname,
    );
    if (legacyRedirect) {
      const target = req.nextUrl.clone();
      target.pathname = legacyRedirect;
      return NextResponse.redirect(target, 308);
    }
  }

  const shouldPreferPatientCookieScope =
    isPatientHost || isLegacyPatientPortalPath || isPatientPortalApiRequest;

  if (tenantHeaderSubdomain) {
    headers.set("x-tenant-subdomain", tenantHeaderSubdomain);
  }

  const requestId = req.headers.get("x-request-id") ?? crypto.randomUUID();
  headers.set("x-request-id", requestId);

  if (req.nextUrl.pathname === "/api/v1/pharmacy/medicines/import") {
    return NextResponse.next({
      request: {
        headers,
      },
    });
  }

  if (req.nextUrl.pathname.startsWith("/api/revalidate/")) {
    return NextResponse.next({
      request: {
        headers,
      },
    });
  }

  // Inject secret header and proxy for Swagger and API routes
  if (
    req.nextUrl.pathname.startsWith("/swagger") ||
    req.nextUrl.pathname.startsWith("/api") ||
    req.nextUrl.pathname.startsWith("/public")
  ) {
    if (req.nextUrl.pathname.startsWith("/swagger")) {
      const swaggerSecret = process.env.SWAGGER_SECRET;
      if (!swaggerSecret) {
        return NextResponse.json(
          { message: "SWAGGER_SECRET is not configured" },
          { status: 500 },
        );
      }

      headers.set("x-internal-proxy-secret", swaggerSecret);
    }

    const authToken = readAuthTokenFromRequest(req, detectedSubdomain, {
      includePatientScope: shouldIncludePatientCookieScope,
      preferPatientScope: shouldPreferPatientCookieScope,
    });
    if (authToken) {
      headers.set("authorization", `Bearer ${authToken}`);
    }

    if (req.nextUrl.pathname.includes("/auth/login")) {
      const trustedDeviceToken = req.cookies.get(
        getTrustedDeviceCookieName(detectedSubdomain),
      )?.value;
      if (trustedDeviceToken) {
        headers.set("x-trusted-device-token", trustedDeviceToken);
      }
    }

    // Proxy to backend (assumed port 3010)
    let targetPath = req.nextUrl.pathname;

    // Map /public/ paths to the backend assets endpoint, retaining the sub-folder
    if (targetPath.startsWith("/public/uploads/")) {
      targetPath = targetPath.replace(
        "/public/uploads/",
        "/api/v1/assets/uploads/",
      );
    }

    const backendUrl = new URL(targetPath, backendBaseUrl);
    backendUrl.search = req.nextUrl.search;
    const hasRequestBody = !["GET", "HEAD"].includes(req.method.toUpperCase());
    // Buffered rather than streamed for every method, not just multipart: the
    // edge runtime's `req.body` stream comes back already disturbed under
    // Next 16's experimental proxyClientMaxBodySize inspection, so forwarding
    // it live throws "expected non-null body source" on every JSON POST
    // (login included). Bodies here are capped at proxyClientMaxBodySize
    // (16mb), so buffering costs nothing streaming would have saved.
    const requestBody = hasRequestBody ? await req.arrayBuffer() : undefined;

    // Next truncates a buffered body at experimental.proxyClientMaxBodySize
    // rather than failing. Forwarding the short buffer under the original
    // content-length corrupts the upstream request: the backend sees a torn
    // multipart stream ("Premature close") and the browser gets an HTML error
    // page instead of the API envelope. Fail here with the envelope intact.
    if (requestBody instanceof ArrayBuffer) {
      const declaredLength = Number(headers.get("content-length"));
      if (
        Number.isFinite(declaredLength) &&
        requestBody.byteLength < declaredLength
      ) {
        return NextResponse.json(
          {
            statusCode: 413,
            message:
              "Upload is too large to process. Please upload a smaller file.",
            data: null,
            error: "PAYLOAD_TOO_LARGE",
          },
          { status: 413 },
        );
      }
      headers.set("content-length", String(requestBody.byteLength));
    }

    const res = await fetch(backendUrl.toString(), {
      method: req.method,
      headers: headers,
      ...(requestBody !== undefined ? { body: requestBody } : {}),
      // important to forward redirect behavior
      redirect: "manual",
    });

    // Intercept auth verification endpoints to set HttpOnly Cookie
    const shouldHandleAuthCookie = shouldHandleProxyAuthCookie(
      req.nextUrl.pathname,
    );

    if (shouldHandleAuthCookie && res.ok && req.method === "POST") {
      // Clone response to read body
      const data = await res.clone().json();
      const metadata = extractProxyAuthMetadata(data, {
        isPatientAuthResponse: req.nextUrl.pathname.includes("/patient-auth/"),
      });

      if (
        isTenantLoginMismatch({
          detectedSubdomain,
              isTenantSubdomain,
          loginUserType: metadata.userType,
          loginTenantSlug: metadata.tenantSlug,
          loginParentTenantSlug: metadata.parentTenantSlug,
        })
      ) {
        const response = NextResponse.json(
          {
            statusCode: 403,
            message:
              "This account is not allowed on the current tenant subdomain.",
            data: null,
            error: "FORBIDDEN",
          },
          { status: 403 },
        );

          clearAuthTokenCookie(response, cookieDomain, detectedSubdomain, {
            includePatientScope: shouldIncludePatientCookieScope,
                });

        return response;
      }

      const token = metadata.accessToken;

      if (token) {
        const cookieScope = resolveAuthCookieStorageScope({
          detectedSubdomain,
          userType: metadata.userType,
          tenantSlug: metadata.tenantSlug,
        });
        const cookieName = getScopedAuthCookieName(cookieScope);
        const trustedDeviceCookieName = getTrustedDeviceCookieName(cookieScope);
        const sanitizedData = stripTrustedDeviceMetadata(data);

        // Create a sanitized response so browser JavaScript never receives the
        // raw trusted-device token; only the HttpOnly cookie stores it.
        const response = NextResponse.json(sanitizedData, {
          status: res.status,
          statusText: res.statusText,
        });

        // Clear the legacy shared cookie so older sessions do not override the
        // tenant-scoped cookie strategy on future requests.
        clearCookieByName(response, LEGACY_AUTH_COOKIE_NAME, cookieDomain);

        // Set HttpOnly Cookie
        response.cookies.set(cookieName, token, {
          httpOnly: true,
          secure: SECURE_COOKIES,
          sameSite: "lax",
          ...(cookieDomain ? { domain: cookieDomain } : {}),
          path: "/",
          maxAge: 7 * 24 * 60 * 60, // 7 days
        });

        if (metadata.trustedDeviceToken && metadata.trustedDeviceExpiresAt) {
          const trustedExpiresAt = Date.parse(metadata.trustedDeviceExpiresAt);
          const trustedMaxAge = Number.isFinite(trustedExpiresAt)
            ? Math.max(0, Math.floor((trustedExpiresAt - Date.now()) / 1000))
            : 0;
          if (trustedMaxAge > 0) {
            response.cookies.set(
              trustedDeviceCookieName,
              metadata.trustedDeviceToken,
              {
                httpOnly: true,
                secure: SECURE_COOKIES,
                sameSite: "lax",
                ...(cookieDomain ? { domain: cookieDomain } : {}),
                path: "/",
                maxAge: trustedMaxAge,
              },
            );
          }
        }

        return response;
      }
    }

    // Intercept logout to clear HttpOnly auth cookie
    if (
      (req.nextUrl.pathname.includes("/auth/logout") ||
        req.nextUrl.pathname.includes("/patient-auth/logout")) &&
      req.method === "POST"
    ) {
      const response = new NextResponse(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers: res.headers,
      });

      clearAuthTokenCookie(response, cookieDomain, detectedSubdomain, {
        includePatientScope: shouldIncludePatientCookieScope,
        });
      clearCookieByName(
        response,
        getTrustedDeviceCookieName(detectedSubdomain),
        cookieDomain,
      );

      return response;
    }

    return new NextResponse(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: res.headers,
    });
  }

  // Exclude static files and APIs from rewriting
  if (
    (req.nextUrl.pathname.startsWith("/_next") ||
      req.nextUrl.pathname.startsWith("/static") ||
      req.nextUrl.pathname.includes(".")) &&
    !req.nextUrl.pathname.startsWith("/public")
  ) {
    return NextResponse.next({
      request: {
        headers,
      },
    });
  }

  // Route Guarding Logic
  let authToken = readAuthTokenFromRequest(req, detectedSubdomain, {
    includePatientScope: shouldIncludePatientCookieScope,
    preferPatientScope: shouldPreferPatientCookieScope,
  });
  const url = req.nextUrl;
  const path = req.nextUrl.pathname;
  const normalizedPath = (
    path.startsWith("/admin") ? path.slice(6) || "/" : path
  ).replace(/\/+$/, "") || "/";
  const isDetailsPath =
    normalizedPath === "/details" || normalizedPath === "/details.html";
  const normalizedPatientPortalPath =
    normalizePatientPortalPath(normalizedPath);
  const isPatientAuthPath = isPatientAuthPortalPath(normalizedPath);
  // Privacy Policy / Terms: readable on the patient host without a session.
  const isPatientPublicPath = isPatientPublicPortalPath(normalizedPath);
  const isTopLevelAuthPath =
    normalizedPath === "/login" ||
    normalizedPath === "/otp-verification" ||
    normalizedPath === "/forgot-password" ||
    normalizedPath === "/reset-password" ||
    normalizedPath === "/force-password-change" ||
    normalizedPath === "/authenticator-setup";
  const isTopLevelPublicPath =
    normalizedPath === "/" ||
    isDetailsPath ||
    normalizedPath === "/public" ||
    normalizedPath.startsWith("/onboarding") ||
    // A staff member completing onboarding from an emailed link has no
    // session yet; the link's token is what authorises the page.
    normalizedPath === "/staff-onboarding" ||
    isTopLevelAuthPath;
  const isTenantPublicClinicPage = isTenantPublicClinicPath(normalizedPath);
  const isAdminHost = subdomain === "admin";
  let shouldClearInvalidSessionCookie = false;
  let shouldForcePendingPaymentGate = false;
  let shouldForceSubscriptionGate = false;

  if (normalizedPath === "/login") {
    const sanitized = stripLoginCredentialQueryParams(req.nextUrl);
    if (sanitized.changed) {
      return NextResponse.redirect(sanitized.url);
    }
  }

  const buildTenantVisibleUrl = (pathname: string) => {
    const visiblePath = pathname;
    return new URL(visiblePath, req.url);
  };

  const buildPatientHostUrl = (
    pathname: string,
    search: string,
    tenantSlug?: string | null,
  ) => {
    const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost";
    const currentHost = hostname?.split(":")[0] ?? rootDomain;
    const portSegment =
      (rootDomain === "localhost" || rootDomain.endsWith("localtest.me")) &&
      req.nextUrl.port
        ? `:${req.nextUrl.port}`
        : "";
    const cleanPatientPath = normalizePatientPortalPath(pathname);

    if (rootDomain === "localhost" || currentHost === "localhost") {
      const fallbackUrl = new URL(`${cleanPatientPath}${search}`, req.url);
      if (tenantSlug && !fallbackUrl.searchParams.has("tenantSlug")) {
        fallbackUrl.searchParams.set("tenantSlug", tenantSlug);
      }
      return fallbackUrl;
    }

    const patientUrl = new URL(
      `${req.nextUrl.protocol}//patient.${rootDomain}${portSegment}${cleanPatientPath}${search}`,
    );
    if (tenantSlug && !patientUrl.searchParams.has("tenantSlug")) {
      patientUrl.searchParams.set("tenantSlug", tenantSlug);
    }
    return patientUrl;
  };

  if (!isPatientHost && isLegacyPatientPortalPath) {
    return NextResponse.redirect(
      buildPatientHostUrl(path, req.nextUrl.search, detectedSubdomain),
    );
  }

  const shouldForcePatientLogin =
    isPatientHost &&
    isPatientAuthPath &&
    req.nextUrl.searchParams.get("forceLogin") === "1";

  if (authToken) {
    if (shouldForcePatientLogin) {
      authToken = undefined;
      shouldClearInvalidSessionCookie = true;
    } else if (isPatientHost) {
      const hasValidPatientSession = await validatePatientSessionForHost({
        authToken,
        backendBaseUrl,
        headers,
      });

      if (!hasValidPatientSession) {
        authToken = undefined;
        shouldClearInvalidSessionCookie = true;
      }
    } else {
      const sessionDecision = await validateStaffSessionForHost({
        authToken,
        backendBaseUrl,
        detectedSubdomain,
        headers,
        pathname: path,
      });

      if (!sessionDecision.shouldTreatAsAuthenticated) {
        authToken = undefined;
      }

      shouldClearInvalidSessionCookie = sessionDecision.shouldClearCookie;
      shouldForcePendingPaymentGate = sessionDecision.requiresPaymentGate;
      shouldForceSubscriptionGate = sessionDecision.requiresSubscriptionGate;
    }
  }

  const finalizePageResponse = (response: NextResponse) => {
    if (shouldClearInvalidSessionCookie) {
      clearAuthTokenCookie(response, cookieDomain, detectedSubdomain, {
        includePatientScope: shouldIncludePatientCookieScope,
      });
    }

    return response;
  };

  // Admin Guard
  // The root domain also serves the public marketing site and the
  // hospital/doctor directory (explicit allow-list, admin host only).
  if (
    isAdminHost &&
    !isTopLevelPublicPath &&
    !isPlatformPublicPath(normalizedPath)
  ) {
    if (!authToken) {
      const loginUrl = new URL("/login", req.url);
      return finalizePageResponse(NextResponse.redirect(loginUrl));
    }
  }

  if (isPatientHost) {
    if (normalizedPatientPortalPath !== normalizedPath) {
      return finalizePageResponse(
        NextResponse.redirect(
          buildPatientHostUrl(
            normalizedPatientPortalPath,
            req.nextUrl.search,
            req.nextUrl.searchParams.get("tenantSlug"),
          ),
        ),
      );
    }

    if (
      !authToken &&
      normalizedPatientPortalPath === patientPortalRoutes.home
    ) {
      const redirectUrl = new URL(patientPortalRoutes.login, req.url);
      const tenantSlug = req.nextUrl.searchParams.get("tenantSlug");
      if (tenantSlug) {
        redirectUrl.searchParams.set("tenantSlug", tenantSlug);
      }
      return finalizePageResponse(NextResponse.redirect(redirectUrl));
    }

    if (!authToken && !isPatientAuthPath && !isPatientPublicPath) {
      const loginUrl = new URL(patientPortalRoutes.login, req.url);
      const tenantSlug = req.nextUrl.searchParams.get("tenantSlug");
      if (tenantSlug) {
        loginUrl.searchParams.set("tenantSlug", tenantSlug);
      }
      if (
        normalizedPatientPortalPath !== patientPortalRoutes.home &&
        isKnownPatientPortalPath(normalizedPatientPortalPath)
      ) {
        loginUrl.searchParams.set("next", normalizedPatientPortalPath);
      }

      return finalizePageResponse(NextResponse.redirect(loginUrl));
    }

    if (authToken && isPatientAuthPath) {
      const nextPath = req.nextUrl.searchParams.get("next");
      const patientUrl = new URL(patientPortalRoutes.home, req.url);
      const tenantSlug = req.nextUrl.searchParams.get("tenantSlug");
      if (tenantSlug) {
        patientUrl.searchParams.set("tenantSlug", tenantSlug);
      }
      if (
        nextPath &&
        isKnownPatientPortalPath(nextPath) &&
        !isPatientAuthPortalPath(nextPath)
      ) {
        return finalizePageResponse(
          NextResponse.redirect(
            buildPatientHostUrl(nextPath, patientUrl.search, tenantSlug),
          ),
        );
      }
      return finalizePageResponse(NextResponse.redirect(patientUrl));
    }
  }

  // Tenant Guard (assuming tenant pages start with /tenant or root of tenant subdomain)
  if (isTenantSubdomain) {
    const isPublic = isTopLevelPublicPath || isTenantPublicClinicPage;
    if (!isPublic && !authToken) {
      const loginUrl = buildTenantVisibleUrl("/login");
      return finalizePageResponse(NextResponse.redirect(loginUrl));
    }

    if (
      authToken &&
      shouldForcePendingPaymentGate &&
      !isPublic &&
      normalizedPath !== "/billing/pending-payment"
    ) {
      const pendingUrl = buildTenantVisibleUrl("/billing/pending-payment");
      return finalizePageResponse(NextResponse.redirect(pendingUrl));
    }

    if (
      authToken &&
      shouldForceSubscriptionGate &&
      !isPublic &&
      normalizedPath !== "/billing/subscription"
    ) {
      const subscriptionUrl = buildTenantVisibleUrl("/billing/subscription");
      return finalizePageResponse(NextResponse.redirect(subscriptionUrl));
    }
  }

  const res = finalizePageResponse(
    NextResponse.next({
      request: {
        headers,
      },
    }),
  );

  // ... existing rewrite logic ...

  // Public paths bypass subdomain rewrites
  const isAuthPath = isTopLevelAuthPath && !isPatientHost;
  if (isAuthPath) {
    // ALWAYS serve the admin auth pages for logging in, regardless of domain
    if (!url.pathname.startsWith("/admin")) {
      url.pathname = `/admin${req.nextUrl.pathname}`;
    }
    return finalizePageResponse(
      NextResponse.rewrite(url, {
        request: {
          headers,
        },
      }),
    );
  }

  if (isDetailsPath) {
    return res;
  }

  if (isPatientHost) {
    if (url.pathname.startsWith("/tenant")) {
      return res;
    }

    url.pathname = `/tenant${toLegacyPatientPortalPath(url.pathname)}`;
    return finalizePageResponse(
      NextResponse.rewrite(url, {
        request: {
          headers,
        },
      }),
    );
  }

  // Admin Subdomain Logic
  if (subdomain === "admin") {
    // Already on /admin path, let it through
    if (url.pathname.startsWith("/admin")) {
      return res;
    }

    // Root of admin subdomain -> rewrite to admin landing page
    if (url.pathname === "/" || url.pathname === "") {
      url.pathname = "/admin";
      return finalizePageResponse(
        NextResponse.rewrite(url, {
          request: {
            headers,
          },
        }),
      );
    }

    // Rewrite to (admin)/admin folder
    url.pathname = `/admin${url.pathname}`;
    return finalizePageResponse(
      NextResponse.rewrite(url, {
        request: {
          headers,
        },
      }),
    );
  } else {
    // Tenant Subdomain

    // Tenant Subdomain Logic (everything else)
    // Already on /tenant path, let it through
    if (req.nextUrl.pathname.startsWith("/tenant")) {
      return res;
    }

    // Rewrite to the (tenant)/tenant folder. The path is taken as it stands:
    // no leading segment is read as a branch any more.
    url.pathname = `/tenant${req.nextUrl.pathname}`;
    return finalizePageResponse(
      NextResponse.rewrite(url, {
        request: {
          headers,
        },
      }),
    );
  }
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
