import assert from "node:assert/strict";
import test from "node:test";

import { secondsUntil } from "./onboarding-verify-email.ts";

test("counts whole seconds up to the server's resend time", () => {
  const now = Date.parse("2026-10-15T06:00:00.000Z");
  assert.equal(secondsUntil("2026-10-15T06:00:30.000Z", now), 30);
  assert.equal(secondsUntil("2026-10-15T06:00:00.200Z", now), 1);
});

test("is zero once the time has passed or is unknown", () => {
  const now = Date.parse("2026-10-15T06:00:00.000Z");
  assert.equal(secondsUntil("2026-10-15T05:59:00.000Z", now), 0);
  assert.equal(secondsUntil(undefined, now), 0);
  assert.equal(secondsUntil("not a date", now), 0);
});
