import assert from "node:assert/strict";
import test from "node:test";

import {
  ApiError,
  BACKEND_UNREACHABLE_MESSAGE,
  NETWORK_UNREACHABLE_MESSAGE,
  SERVER_ERROR_MESSAGE,
  apiGet,
  apiGetAllPagesSafe,
  failureMessage,
} from "./http";

/**
 * A list shown as "the queue" or "the staff" has to be all of it.
 *
 * The API caps a page at 100 and clamps anything larger without refusing it,
 * so a single request for 200 quietly returns the first hundred. These run the
 * helper against a stubbed `fetch` that pages the way the API does.
 */

function pagedFetch(total: number, pageSize: number, failPage?: number) {
  const requested: string[] = [];
  const fetchStub = async (input: string | URL | Request) => {
    const url = new URL(String(input), "http://counter.test");
    requested.push(url.pathname + url.search);
    const page = Number(url.searchParams.get("page") ?? 1);
    if (page === failPage) {
      return new Response(JSON.stringify({ statusCode: 500, message: "boom" }), {
        status: 500,
        headers: { "content-type": "application/json" },
      });
    }
    const start = (page - 1) * pageSize;
    const data = Array.from({ length: Math.max(0, Math.min(pageSize, total - start)) }, (_, i) => ({
      id: start + i + 1,
    }));
    return new Response(
      JSON.stringify({
        statusCode: 200,
        message: "ok",
        data,
        meta: {
          itemsPerPage: pageSize,
          totalItems: total,
          currentPage: page,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  return { fetchStub, requested };
}

test("fetches every page and returns the whole list", async (t) => {
  const { fetchStub, requested } = pagedFetch(250, 100);
  t.mock.method(globalThis, "fetch", fetchStub);

  const result = await apiGetAllPagesSafe<{ id: number }>((page) => `/users?limit=100&page=${page}`);

  assert.equal(result.rows.length, 250);
  assert.equal(result.totalItems, 250);
  assert.equal(result.isComplete, true);
  assert.equal(requested.length, 3);
  assert.equal(result.rows.at(-1)?.id, 250);
});

test("one page is one request", async (t) => {
  const { fetchStub, requested } = pagedFetch(40, 100);
  t.mock.method(globalThis, "fetch", fetchStub);

  const result = await apiGetAllPagesSafe<{ id: number }>((page) => `/roles?page=${page}`);

  assert.equal(result.rows.length, 40);
  assert.equal(requested.length, 1);
});

test("says the list is incomplete when a page could not be read", async (t) => {
  const { fetchStub } = pagedFetch(250, 100, 2);
  t.mock.method(globalThis, "fetch", fetchStub);
  t.mock.method(console, "warn", () => {});

  const result = await apiGetAllPagesSafe<{ id: number }>((page) => `/users?page=${page}`);

  assert.equal(result.totalItems, 250);
  assert.equal(result.rows.length, 150);
  assert.equal(result.isComplete, false);
});

/**
 * "The backend is unreachable" is for when it could not be reached. A 500 from
 * one report must not read as the server being down, or the counter stops
 * billing over a bug in a screen it does not need.
 */
function envelope(status: number, message: string, error = "INTERNAL_ERROR") {
  return { statusCode: status, message, data: null, error };
}

test("failureMessage: the proxy's own 'backend down' answer stays 'unreachable'", () => {
  const body = envelope(503, BACKEND_UNREACHABLE_MESSAGE, "BACKEND_UNAVAILABLE");
  assert.equal(failureMessage(503, body, "x"), BACKEND_UNREACHABLE_MESSAGE);
});

test("failureMessage: an unhandled 500 reads as a server error, not unreachable", () => {
  assert.equal(failureMessage(500, envelope(500, "Internal server error"), "x"), SERVER_ERROR_MESSAGE);
});

test("failureMessage: a deliberate 5xx message from the envelope is kept", () => {
  const body = envelope(503, "Payment gateway is not configured for this clinic.");
  assert.equal(failureMessage(503, body, "x"), "Payment gateway is not configured for this clinic.");
});

test("failureMessage: a gateway's HTML page is never shown as text", () => {
  assert.equal(failureMessage(502, { message: "<html>Bad Gateway</html>" }, "x"), BACKEND_UNREACHABLE_MESSAGE);
  assert.equal(failureMessage(504, null, "x"), BACKEND_UNREACHABLE_MESSAGE);
  assert.equal(failureMessage(500, { message: "<html>oops</html>" }, "x"), SERVER_ERROR_MESSAGE);
  assert.equal(failureMessage(500, envelope(500, "<b>boom</b>"), "x"), SERVER_ERROR_MESSAGE);
});

test("failureMessage: 4xx keeps the envelope message", () => {
  assert.equal(failureMessage(400, envelope(400, "Quantity must be positive", "VALIDATION_ERROR"), "x"), "Quantity must be positive");
  assert.equal(failureMessage(404, null, "fallback"), "fallback");
});

test("a network failure is 'unreachable' with status 0", async (t) => {
  t.mock.method(globalThis, "fetch", async () => {
    throw new TypeError("Failed to fetch");
  });
  await assert.rejects(apiGet("/anything"), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 0);
    assert.equal(error.message, NETWORK_UNREACHABLE_MESSAGE);
    return true;
  });
});

test("a 500 through apiGet surfaces the server-error wording", async (t) => {
  t.mock.method(globalThis, "fetch", async () =>
    new Response(JSON.stringify(envelope(500, "Internal server error")), {
      status: 500,
      headers: { "content-type": "application/json" },
    }),
  );
  await assert.rejects(apiGet("/anything"), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 500);
    assert.equal(error.message, SERVER_ERROR_MESSAGE);
    return true;
  });
});
