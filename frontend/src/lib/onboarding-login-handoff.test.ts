import assert from "node:assert/strict";
import test from "node:test";

import {
  buildOnboardedLoginHash,
  parseOnboardedLoginHash,
} from "./onboarding-login-handoff.ts";

test("carries the new owner's email to the login page in the fragment", () => {
  const hash = buildOnboardedLoginHash(" Owner@Clinic.in ");
  assert.ok(hash.startsWith("#"));
  assert.deepEqual(parseOnboardedLoginHash(hash), {
    onboarded: true,
    email: "owner@clinic.in",
  });
});

test("still says welcome when there is no email to fill in", () => {
  assert.deepEqual(parseOnboardedLoginHash(buildOnboardedLoginHash(null)), {
    onboarded: true,
    email: null,
  });
});

test("ignores a fragment that is not the onboarding handoff", () => {
  assert.equal(parseOnboardedLoginHash(""), null);
  assert.equal(parseOnboardedLoginHash("#section"), null);
  assert.equal(parseOnboardedLoginHash("#email=a@b.co"), null);
});

test("does not put something that is not an email into the field", () => {
  assert.deepEqual(parseOnboardedLoginHash("#onboarded=1&email=<script>"), {
    onboarded: true,
    email: null,
  });
});
