import { NextRequest, NextResponse } from 'next/server';
import {
  getAuthCookieLookupNames,
  getScopedAuthCookieName,
  buildClearedAuthCookieHeaders,
  resolveAuthCookieStorageScope,
  shouldEndSessionOnUnauthorized,
} from '@/lib/authCookie';
import { resolveCookieDomain, resolveTenantSubdomain } from '@/lib/tenantHost';
import { isHardReload, POS_FRESH_COOKIE } from '@/lib/posDraft';

/**
 * The single door between this app's browser code and the Klinivate backend.
 *
 * Everything the counter does goes out as a relative `/api/v1/...` request.
 * This middleware is what turns that into an authenticated, tenant-scoped call
 * to the backend, and it is the only place the session token is ever handled -
 * the token lives in an httpOnly cookie the page's JavaScript cannot read, so
 * a script injected into a POS screen cannot walk off with a pharmacist's
 * session.
 */

// Auth cookies are https-only in production. COOKIE_SECURE=false overrides
// that for a production build served over plain http on this machine
// (docker-compose.built.yml).
const SECURE_COOKIES = process.env.COOKIE_SECURE
  ? process.env.COOKIE_SECURE === 'true'
  : process.env.NODE_ENV === 'production';

const AUTH_COOKIE_ISSUING_PATHS = [
  '/auth/login',
  '/auth/verify-otp',
  '/auth/verify-authenticator',
  '/auth/authenticator-enrollment/verify',
  '/auth/complete-initial-password-change',
];

function isAuthCookieIssuingPath(pathname: string): boolean {
  return AUTH_COOKIE_ISSUING_PATHS.some((path) => pathname.includes(path));
}

function readAuthToken(req: NextRequest, scope: string | null): string | undefined {
  for (const name of getAuthCookieLookupNames(scope)) {
    const value = req.cookies.get(name)?.value;
    if (value) return value;
  }
  return undefined;
}

function baseCookieOptions(cookieDomain?: string) {
  return {
    httpOnly: true,
    secure: SECURE_COOKIES,
    sameSite: 'lax' as const,
    path: '/',
    ...(cookieDomain ? { domain: cookieDomain } : {}),
  };
}

function clearAuthCookies(
  response: NextResponse,
  scope: string | null,
  cookieDomain?: string,
): void {
  // Appended as raw headers, not set through `response.cookies`, which keys by
  // cookie name and would keep only the last variant of each. See
  // `buildClearedAuthCookieHeaders`.
  for (const header of buildClearedAuthCookieHeaders({
    scope,
    cookieDomain,
    secure: SECURE_COOKIES,
  })) {
    response.headers.append('set-cookie', header);
  }
}

type AuthPayload = {
  accessToken: string | null;
  userType: string | null;
  tenantSlug: string | null;
};

function stripTrustedDeviceMetadata(body: unknown): unknown {
  const envelope = (body ?? {}) as Record<string, unknown>;
  const data = envelope.data as Record<string, unknown> | undefined;
  if (!data || typeof data !== 'object') return body;

  const sanitized = { ...data };
  delete sanitized.trustedDeviceToken;
  delete sanitized.trustedDeviceExpiresAt;
  return { ...envelope, data: sanitized };
}

function extractAuthPayload(body: unknown): AuthPayload {
  const envelope = (body ?? {}) as Record<string, unknown>;
  const data = (envelope.data ?? envelope) as Record<string, unknown>;
  const user = (data.user ?? {}) as Record<string, unknown>;

  const asString = (value: unknown): string | null =>
    typeof value === 'string' && value.trim() ? value : null;

  return {
    accessToken: asString(envelope.access_token) ?? asString(data.access_token),
    userType: (asString(data.userType) ?? asString(user.userType))?.toUpperCase() ?? null,
    tenantSlug: (asString(data.tenantSlug) ?? asString(user.tenant))?.toLowerCase() ?? null,
  };
}

export default async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const host = req.headers.get('host');
  const tenantSubdomain = resolveTenantSubdomain(host);
  const cookieDomain = resolveCookieDomain(host);

  // ---- API traffic: forward to the backend -------------------------------
  if (pathname.startsWith('/api/') || pathname.startsWith('/public/')) {
    const backendBaseUrl = process.env.BACKEND_INTERNAL_URL || 'http://localhost:3010';
    const headers = new Headers(req.headers);

    // Hop-by-hop and host headers belong to the browser-to-proxy hop only.
    headers.delete('host');
    headers.delete('connection');
    headers.delete('content-length');
    // Never let a caller forge the identity or tenant of a request.
    headers.delete('authorization');
    headers.delete('x-tenant-subdomain');

    if (tenantSubdomain) {
      headers.set('x-tenant-subdomain', tenantSubdomain);
    }
    headers.set('x-request-id', req.headers.get('x-request-id') ?? crypto.randomUUID());

    const authToken = readAuthToken(req, tenantSubdomain);
    if (authToken) {
      headers.set('authorization', `Bearer ${authToken}`);
    }

    let targetPath = pathname;
    if (targetPath.startsWith('/public/uploads/')) {
      targetPath = targetPath.replace('/public/uploads/', '/api/v1/assets/uploads/');
    }

    const backendUrl = new URL(targetPath, backendBaseUrl);
    backendUrl.search = req.nextUrl.search;

    const hasBody = !['GET', 'HEAD'].includes(req.method.toUpperCase());
    const contentType = req.headers.get('content-type')?.toLowerCase() ?? '';
    const isMultipart = contentType.includes('multipart/form-data');
    // A streamed body cannot be replayed, and it cannot be read to decide
    // cookie handling either. Auth responses are small, so buffer those; large
    // uploads stay streamed.
    const body = hasBody ? (isMultipart ? req.body : await req.arrayBuffer()) : undefined;
    if (body instanceof ArrayBuffer) {
      headers.set('content-length', String(body.byteLength));
    }

    let upstream: Response;
    try {
      upstream = await fetch(backendUrl.toString(), {
        method: req.method,
        headers,
        ...(body !== undefined ? { body } : {}),
        redirect: 'manual',
        ...(isMultipart && body ? { duplex: 'half' } : {}),
      } as RequestInit);
    } catch {
      // The backend being down must still read as the API envelope the client
      // parses, not as a Next HTML error page.
      return NextResponse.json(
        {
          statusCode: 503,
          message: 'Pharmacy backend is unreachable. Please try again.',
          data: null,
          error: 'BACKEND_UNAVAILABLE',
        },
        { status: 503 },
      );
    }

    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.delete('content-encoding');
    responseHeaders.delete('content-length');
    responseHeaders.delete('transfer-encoding');

    // ---- Session issuing ------------------------------------------------
    if (isAuthCookieIssuingPath(pathname) && upstream.ok) {
      const raw = await upstream.text();
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }

      const { accessToken, userType, tenantSlug } = extractAuthPayload(parsed);

      // A trusted-device token is a credential in its own right. This app never
      // asks for one, but if the backend ever returns it, it must not reach
      // page JavaScript.
      const body = parsed ? JSON.stringify(stripTrustedDeviceMetadata(parsed)) : raw;
      const response = new NextResponse(body, {
        status: upstream.status,
        headers: responseHeaders,
      });

      if (accessToken) {
        const scope = resolveAuthCookieStorageScope({
          detectedSubdomain: tenantSubdomain,
          userType,
          tenantSlug,
        });
        response.cookies.set(getScopedAuthCookieName(scope), accessToken, {
          ...baseCookieOptions(cookieDomain),
          maxAge: 60 * 60 * 12,
        });
      }

      return response;
    }

    if (pathname.includes('/auth/logout')) {
      const raw = await upstream.text();
      const response = new NextResponse(raw, {
        status: upstream.status,
        headers: responseHeaders,
      });
      clearAuthCookies(response, tenantSubdomain, cookieDomain);
      return response;
    }

    // An expired or revoked token must not linger - the page guard below only
    // checks that a cookie exists, so a stale one would bounce the operator
    // between /login and / for ever.
    //
    // But only the session probe is allowed to reach that conclusion. This
    // cookie is shared with the main tenant frontend on the same host, so
    // clearing it signs the user out of the whole platform; doing that on any
    // 401 means one endpoint the role happens not to hold - or one blip -
    // throws them out of the EMR they were working in. `/auth/me` asked who
    // this token belongs to and was told nobody, which is the one answer that
    // is actually about the session.
    if (upstream.status === 401) {
      const raw = await upstream.text();
      const response = new NextResponse(raw, {
        status: 401,
        headers: responseHeaders,
      });
      if (shouldEndSessionOnUnauthorized({ pathname, hasToken: Boolean(authToken) })) {
        clearAuthCookies(response, tenantSubdomain, cookieDomain);
      }
      return response;
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  // ---- Page traffic: keep unauthenticated users on the login screen -------
  const isAuthRoute = pathname === '/login' || pathname.startsWith('/login/');
  const hasSession = Boolean(readAuthToken(req, tenantSubdomain));

  if (!hasSession && !isAuthRoute) {
    const loginUrl = req.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search =
      pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + req.nextUrl.search)}`;
    return NextResponse.redirect(loginUrl);
  }

  if (hasSession && isAuthRoute) {
    const homeUrl = req.nextUrl.clone();
    homeUrl.pathname = '/';
    homeUrl.search = '';
    return NextResponse.redirect(homeUrl);
  }

  // A hard reload of the counter starts a clean bill: the page itself cannot
  // tell it from a plain reload, the request headers can (lib/posDraft.ts).
  if (pathname === '/pos' && isHardReload(req.headers)) {
    const response = NextResponse.next();
    response.cookies.set(POS_FRESH_COOKIE, '1', { path: '/', maxAge: 60, sameSite: 'lax' });
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Listed on its own because Next prefixes matchers with the base path: the
    // pattern below becomes `/pharmacy/...` and never matches `/pharmacy` itself,
    // so the dashboard would render to a visitor with no session.
    '/',
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|gif|ico|webp|woff2?)$).*)',
  ],
};
