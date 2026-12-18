import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import {
  clientApi,
  clientPaginatedApi,
  setClientSubscriptionReadOnlyMode,
} from "./client-api.ts";
import {
  isCriticalNoStoreEndpoint,
  normalizeEndpointPath,
  shouldApplyNoStoreCache,
} from "./cache-policy.ts";

type FetchCall = { input: RequestInfo | URL; init?: RequestInit };

const originalFetch = globalThis.fetch;

function createJsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFetchWith(body: unknown) {
  const calls: FetchCall[] = [];
  globalThis.fetch = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    calls.push({ input, init });
    return createJsonResponse(body);
  }) as typeof fetch;
  return calls;
}

afterEach(() => {
  globalThis.fetch = originalFetch;
  setClientSubscriptionReadOnlyMode(false);
});

describe("cache policy helpers", () => {
  test("normalizes /api/v1 path and query params", () => {
    assert.equal(
      normalizeEndpointPath("/api/v1/settings/branding?x=1"),
      "/settings/branding",
    );
  });

  test("matches critical endpoint prefixes only", () => {
    assert.equal(isCriticalNoStoreEndpoint("/settings/security"), true);
    assert.equal(isCriticalNoStoreEndpoint("/patient-portal/dashboard"), true);
    assert.equal(isCriticalNoStoreEndpoint("/tenants/options"), true);
    assert.equal(
      isCriticalNoStoreEndpoint("/subscriptions/abc/invoices"),
      true,
    );
    assert.equal(isCriticalNoStoreEndpoint("/users"), false);
    assert.equal(isCriticalNoStoreEndpoint("/tenant-profile"), false);
  });

  test("applies no-store only for critical GET without explicit cache", () => {
    assert.equal(shouldApplyNoStoreCache("/settings/branding"), true);
    assert.equal(shouldApplyNoStoreCache("/patient-portal/dashboard"), true);
    assert.equal(
      shouldApplyNoStoreCache("/settings/branding", { method: "PATCH" }),
      false,
    );
    assert.equal(
      shouldApplyNoStoreCache("/settings/branding", { cache: "force-cache" }),
      false,
    );
    assert.equal(shouldApplyNoStoreCache("/users"), false);
  });
});

describe("clientApi no-store policy", () => {
  test("critical GET without explicit cache sends no-store", async () => {
    const calls = mockFetchWith({
      statusCode: 200,
      message: "ok",
      data: { id: "1" },
      error: null,
    });

    await clientApi<{ id: string }>("/settings/branding");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.cache, "no-store");
  });

  test("non-critical GET keeps cache unset", async () => {
    const calls = mockFetchWith({
      statusCode: 200,
      message: "ok",
      data: { id: "1" },
      error: null,
    });

    await clientApi<{ id: string }>("/users");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.cache, undefined);
  });

  test("critical GET preserves explicit cache option", async () => {
    const calls = mockFetchWith({
      statusCode: 200,
      message: "ok",
      data: { id: "1" },
      error: null,
    });

    await clientApi<{ id: string }>("/settings/branding", {
      cache: "force-cache",
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.cache, "force-cache");
  });

  test("critical non-GET does not force no-store", async () => {
    const calls = mockFetchWith({
      statusCode: 200,
      message: "ok",
      data: { id: "1" },
      error: null,
    });

    await clientApi<{ id: string }>("/settings/branding", {
      method: "PATCH",
      body: JSON.stringify({ id: "1" }),
    });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.cache, undefined);
  });

  test("subscription read-only mode blocks mutating tenant writes", async () => {
    const calls = mockFetchWith({
      statusCode: 200,
      message: "ok",
      data: { id: "1" },
      error: null,
    });
    setClientSubscriptionReadOnlyMode(true);

    await assert.rejects(
      clientApi<{ id: string }>("/patients", {
        method: "POST",
        body: JSON.stringify({ id: "1" }),
      }),
      /Subscription paused/,
    );
    assert.equal(calls.length, 0);
  });

  test("subscription read-only mode allows renewal endpoints", async () => {
    const calls = mockFetchWith({
      statusCode: 200,
      message: "ok",
      data: { id: "1" },
      error: null,
    });
    setClientSubscriptionReadOnlyMode(true);

    await clientApi<{ id: string }>(
      "/billing/subscription/plan-change/create-order",
      {
        method: "POST",
        body: JSON.stringify({ planId: "plan-1" }),
      },
    );
    assert.equal(calls.length, 1);
  });
});

describe("clientPaginatedApi no-store policy", () => {
  test("critical GET without explicit cache sends no-store", async () => {
    const calls = mockFetchWith({
      statusCode: 200,
      message: "ok",
      data: [],
      error: null,
      meta: { itemsPerPage: 10, totalItems: 0, currentPage: 1, totalPages: 0 },
      links: {},
    });

    await clientPaginatedApi<unknown>("/subscriptions?page=1");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init?.cache, "no-store");
  });
});
