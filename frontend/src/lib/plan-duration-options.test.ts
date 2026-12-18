import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  findDuplicateDurations,
  hasVaryingMonthlyPrice,
  isDuplicateDurationError,
  lowestMonthlyPrice,
} from "./plan-duration-options";

describe("findDuplicateDurations", () => {
  test("flags a duration that appears twice", () => {
    const duplicates = findDuplicateDurations([
      { duration: 1 },
      { duration: 1 },
      { duration: 3 },
    ]);
    assert.deepEqual([...duplicates], [1]);
  });

  test("is empty when every duration is distinct", () => {
    assert.equal(
      findDuplicateDurations([{ duration: 1 }, { duration: 6 }, { duration: 12 }]).size,
      0,
    );
  });
});

describe("isDuplicateDurationError", () => {
  test("recognises the server's duplicate-duration message", () => {
    assert.equal(
      isDuplicateDurationError(
        "Duration 1 month is added more than once. Each duration can appear only once per plan.",
      ),
      true,
    );
    assert.equal(isDuplicateDurationError("Plan name already exists."), false);
    assert.equal(isDuplicateDurationError(null), false);
  });
});

describe("lowestMonthlyPrice", () => {
  test("advertises the cheapest monthly price across durations", () => {
    assert.equal(
      lowestMonthlyPrice([
        { pricePerMonth: 1200 },
        { pricePerMonth: 1100 },
        { pricePerMonth: 1000 },
      ]),
      1000,
    );
  });

  test("falls back when there are no options", () => {
    assert.equal(lowestMonthlyPrice([], 1200), 1200);
  });

  test("ignores unusable prices", () => {
    assert.equal(
      lowestMonthlyPrice([{ pricePerMonth: Number.NaN }, { pricePerMonth: 900 }]),
      900,
    );
  });
});

describe("hasVaryingMonthlyPrice", () => {
  test("is true only when durations are priced differently", () => {
    assert.equal(
      hasVaryingMonthlyPrice([{ pricePerMonth: 1200 }, { pricePerMonth: 1000 }]),
      true,
    );
    assert.equal(
      hasVaryingMonthlyPrice([{ pricePerMonth: 1200 }, { pricePerMonth: 1200 }]),
      false,
    );
    assert.equal(hasVaryingMonthlyPrice([{ pricePerMonth: 1200 }]), false);
  });
});

const readSource = (...segments: string[]) =>
  fs.readFileSync(path.join(import.meta.dirname, "..", ...segments), "utf8");

test("signup plan cards price each plan at its lowest monthly rate", () => {
  const source = readSource("components", "admin", "onboarding", "SelectPlan.tsx");
  assert.match(source, /pricePerMonth: lowestMonthlyPrice\(durationOptions, basePrice\)/);
  assert.doesNotMatch(source, /pricePerMonth: Number\(plan\.basePrice/);
});

test("plan form blocks duplicate durations and maps the server rejection", () => {
  const source = readSource("components", "admin", "pages", "plans", "CreatePlanPage.tsx");
  assert.match(source, /findDuplicateDurations\(durationOptions\)/);
  assert.match(source, /isDuplicateDurationError\(message\)/);
});
