import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { afterEach, test } from "node:test";

import type { NextResponse } from "next/server";

/**
 * The proxy checks every staff page request against GET /api/v1/auth/me.
 * Only a definite "not authenticated" answer (401 or 403) may log the user
 * out. A rate limit (429), a backend error (5xx), a timeout or a network
 * failure says nothing about the token: all staff of a clinic share one
 * budget on that route, so reading a 429 as "logged out" signed busy clinics
 * out at random. Those answers keep the cookie and let the page load.
 */

type ResolveHook = (
  specifier: string,
  context: unknown,
  nextResolve: (specifier: string, context: unknown) => unknown,
) => unknown;

// `next/server` has no package "exports" map, so Node's ESM resolver cannot
// find it without the extension Next's bundler fills in. Test-only: point the
// bare specifier at the file before the proxy loads. `registerHooks` is in the
// Node these tests run on (24) but not in the @types/node 20 used for tsc.
const { registerHooks } = nodeModule as unknown as {
  registerHooks(hooks: { resolve: ResolveHook }): void;
};
registerHooks({
  resolve(specifier, context, nextResolve) {
    return nextResolve(
      specifier === "next/server" ? "next/server.js" : specifier,
      context,
    );
  },
});

const { NextRequest } = await import("next/server");
const { default: proxy } = await import("./proxy");

const TENANT_HOST = "test.localtest.me:3005";
const TENANT_ORIGIN = `http://${TENANT_HOST}`;
const AUTH_COOKIE = "auth_token__test";

const realFetch = globalThis.fetch;
let backendCalls: string[] = [];

afterEach(() => {
  globalThis.fetch = realFetch;
  backendCalls = [];
});

/** Answers the proxy's /auth/me call the way the backend would. */
function stubAuthMe(answer: () => Response | Promise<Response>): void {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    backendCalls.push(input instanceof Request ? input.url : String(input));
    return answer();
  }) as typeof fetch;
}

function staffPageRequest(pathname = "/opd/queue") {
  return new NextRequest(`${TENANT_ORIGIN}${pathname}`, {
    headers: {
      host: TENANT_HOST,
      cookie: `${AUTH_COOKIE}=staff-token`,
    },
  });
}

function assertAuthMeWasAsked(): void {
  assert.equal(backendCalls.length, 1);
  assert.match(backendCalls[0], /\/api\/v1\/auth\/me$/);
}

function assertStaysSignedIn(response: NextResponse): void {
  assertAuthMeWasAsked();
  // No redirect: not to /login, and no forced payment/subscription gate.
  assert.equal(response.headers.get("location"), null);
  // The login cookie is left alone.
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.cookies.get(AUTH_COOKIE), undefined);
  // The page request goes on to the tenant app as usual.
  assert.match(
    response.headers.get("x-middleware-rewrite") ?? "",
    /\/tenant\/opd\/queue$/,
  );
}

function assertSignedOut(response: NextResponse): void {
  assertAuthMeWasAsked();
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), `${TENANT_ORIGIN}/login`);
  const cleared = response.cookies.get(AUTH_COOKIE);
  assert.equal(cleared?.value, "");
  assert.equal(cleared?.maxAge, 0);
}

test("a 429 from /auth/me keeps the cookie and does not redirect to /login", async () => {
  stubAuthMe(() => new Response("Too Many Requests", { status: 429 }));

  assertStaysSignedIn(await proxy(staffPageRequest()));
});

test("a 503 from /auth/me keeps the cookie and does not redirect to /login", async () => {
  stubAuthMe(() => new Response("Service Unavailable", { status: 503 }));

  assertStaysSignedIn(await proxy(staffPageRequest()));
});

test("a 500 from /auth/me keeps the cookie and does not redirect to /login", async () => {
  stubAuthMe(() => new Response("Internal Server Error", { status: 500 }));

  assertStaysSignedIn(await proxy(staffPageRequest()));
});

test("a network error on /auth/me keeps the cookie and does not redirect to /login", async () => {
  stubAuthMe(() => {
    throw new TypeError("fetch failed");
  });

  assertStaysSignedIn(await proxy(staffPageRequest()));
});

test("a timeout on /auth/me keeps the cookie and does not redirect to /login", async () => {
  stubAuthMe(() => {
    throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
  });

  assertStaysSignedIn(await proxy(staffPageRequest()));
});

test("a 401 from /auth/me still clears the cookie and redirects to /login", async () => {
  stubAuthMe(() => new Response("Unauthorized", { status: 401 }));

  assertSignedOut(await proxy(staffPageRequest()));
});

test("a 403 from /auth/me still clears the cookie and redirects to /login", async () => {
  stubAuthMe(() => new Response("Forbidden", { status: 403 }));

  assertSignedOut(await proxy(staffPageRequest()));
});

test("a 200 for this clinic's staff member still lets the page load", async () => {
  stubAuthMe(() =>
    Response.json({
      data: { userType: "TENANT", tenant: { slug: "test", status: "active" } },
    }),
  );

  assertStaysSignedIn(await proxy(staffPageRequest()));
});
