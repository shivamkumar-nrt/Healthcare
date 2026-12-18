import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  emptyStaffOnboardingValues,
  staffOnboardingSchema,
} from "./staff-onboarding.schema.ts";

/**
 * A staff member cannot be born in the future.
 *
 * Reported from the clinic: the date-of-birth picker in Register a staff member
 * listed years up to 2030, and the form accepted one. The schema was
 * `z.string().trim()` with no rule at all, so a future birth date saved
 * happily and then reads as a negative age wherever one is derived from it.
 *
 * Both halves are needed and neither is sufficient. `max` stops the picker
 * OFFERING a future year, which is what makes the field feel right; the schema
 * refuses one that is typed or pasted straight into the input, which `max`
 * does not prevent.
 */

const IDENTITY_STEP = fs.readFileSync(
  path.join(import.meta.dirname, "staff-wizard", "StaffIdentityStep.tsx"),
  "utf8",
);

const shiftDays = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(
    2,
    "0",
  )}-${`${date.getDate()}`.padStart(2, "0")}`;
};

const parseWithDob = (dateOfBirth: string) =>
  staffOnboardingSchema.safeParse({
    ...emptyStaffOnboardingValues(),
    dateOfBirth,
  });

describe("the staff date of birth", () => {
  test("refuses tomorrow", () => {
    const result = parseWithDob(shiftDays(1));

    assert.equal(result.success, false);
    if (!result.success) {
      assert.match(
        JSON.stringify(result.error.issues),
        /cannot be in the future/,
      );
    }
  });

  test("refuses a year the picker was offering", () => {
    // 2027 through 2030 were all selectable in the reported screenshot.
    assert.equal(parseWithDob("2030-01-01").success, false);
  });

  test("accepts today and any date before it", () => {
    assert.equal(parseWithDob(shiftDays(0)).success, true);
    assert.equal(parseWithDob("1985-07-19").success, true);
  });

  test("stays optional, because it always was", () => {
    // The rule refuses an impossible date; it does not start demanding one.
    assert.equal(parseWithDob("").success, true);
  });

  test("the picker itself will not offer a future date", () => {
    /*
     * Pinned in the markup as well as the schema: without `max` the field still
     * LOOKS like 2030 is a legitimate choice, and the person filling it in only
     * discovers otherwise when the form refuses them.
     */
    const input = IDENTITY_STEP.slice(
      IDENTITY_STEP.indexOf('id="staff-dob"'),
      IDENTITY_STEP.indexOf('id="staff-dob"') + 220,
    );
    assert.match(input, /max=\{getTodayIsoDate\(\)\}/);
  });
});
