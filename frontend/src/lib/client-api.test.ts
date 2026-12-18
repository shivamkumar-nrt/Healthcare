import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildClientApiUrl,
  describeApiError,
  isSessionEndedResponse,
  SESSION_EXPIRED_MESSAGE,
} from "./client-api.ts";

/*
 * These used to assert which leading path segments were *not* mistaken for a
 * branch — `/setup-password`, `/login`, `/procedure-master` and the rest — a
 * list that had to be kept in step by hand, and whose gaps sent a client call
 * to `/setup-password/api/v1/...`, which redirected to an HTML page and
 * surfaced as "Unexpected token '<' ... is not valid JSON".
 *
 * No segment is read as a branch any more, so the whole class is gone and what
 * is left to hold is that the URL is built from the endpoint alone.
 */
test("builds an API url from the endpoint alone", () => {
  assert.equal(buildClientApiUrl("/users"), "/api/v1/users");
  assert.equal(buildClientApiUrl("users"), "/api/v1/users");
});

test("does not double the api prefix a caller already supplied", () => {
  assert.equal(buildClientApiUrl("/api/v1/users"), "/api/v1/users");
});

test("never prefixes a path segment, whatever it is", () => {
  assert.equal(
    buildClientApiUrl("/appointments?filter=today"),
    "/api/v1/appointments?filter=today",
  );
  // The shape that used to become `/smkind/api/v1/...`.
  assert.equal(buildClientApiUrl("/smkind"), "/api/v1/smkind");
});

test("a 429 never shows the throttler's own words", () => {
  assert.equal(
    describeApiError(429, { message: "ThrottlerException: Too Many Requests" }),
    "Too many attempts. Please wait a few minutes and try again.",
  );
  assert.equal(
    describeApiError(429, {}, "42"),
    "Too many attempts. Please wait 42 seconds and try again.",
  );
  assert.equal(
    describeApiError(429, { message: "Too Many Requests" }, "600"),
    "Too many attempts. Please wait 10 minutes and try again.",
  );
});

test("a 429 the backend already worded is shown as it came", () => {
  assert.equal(
    describeApiError(429, {
      message: "Too many attempts. Please wait 5 minutes and try again.",
    }),
    "Too many attempts. Please wait 5 minutes and try again.",
  );
});

/*
 * 04-11-2026: an open tab outlived its one-day access token and the bell
 * showed passport's bare "Unauthorized". A 401 on a signed-in call means the
 * session is over, so it says so and the app sends the user to sign in.
 */
test("a bare 401 says the session expired", () => {
  assert.equal(
    describeApiError(401, { message: "Unauthorized" }),
    SESSION_EXPIRED_MESSAGE,
  );
  assert.equal(describeApiError(401, {}), SESSION_EXPIRED_MESSAGE);
});

test("a 401 the backend worded is shown as it came", () => {
  assert.equal(
    describeApiError(401, {
      message: "Your session has ended. Please sign in again.",
    }),
    "Your session has ended. Please sign in again.",
  );
});

test("a 401 ends the session, except on the sign-in calls themselves", () => {
  assert.equal(isSessionEndedResponse(401, "/notifications"), true);
  assert.equal(isSessionEndedResponse(401, "/notifications/unread-count"), true);
  // A wrong password is a 401 too; it must not bounce the login page.
  assert.equal(isSessionEndedResponse(401, "/auth/login"), false);
  assert.equal(isSessionEndedResponse(401, "/patient-auth/verify-otp"), false);
  assert.equal(isSessionEndedResponse(403, "/notifications"), false);
});

test("the signed-in app listens for the session ending", () => {
  const auth = fs.readFileSync(
    path.join(import.meta.dirname, "../contexts/AuthContext.tsx"),
    "utf8",
  );
  assert.match(auth, /addEventListener\(\s*SESSION_EXPIRED_EVENT/);
});

test("other errors keep the backend message, then the error, then a default", () => {
  assert.equal(describeApiError(400, { message: "Bad code" }), "Bad code");
  assert.equal(describeApiError(500, { error: "Boom" }), "Boom");
  assert.equal(describeApiError(500, {}), "An error occurred");
});
