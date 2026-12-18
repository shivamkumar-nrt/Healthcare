import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { mapUserListItemToStaffRow } from "./staff-model.ts";
import type { UserListEntity } from "@/services/users.service";

/**
 * "Last Active" has to mean last active.
 *
 * Reported from the clinic: a doctor created that morning, who had never signed
 * in, showed "6 hours ago" in the staff list. The column was reading
 * `updatedAt` — when the RECORD was last written — because there was no
 * sign-in timestamp anywhere in the system to read instead.
 *
 * That is wrong in both directions, and the second is the one an administrator
 * would never catch: someone who logged in five minutes ago but whose record
 * nobody had edited read as weeks idle. So the column now reads `lastLoginAt`,
 * written on every path that issues a session, and says "Never" when there is
 * none — which for a brand new staff member is the honest answer.
 */

const userRow = (overrides: Record<string, unknown> = {}) =>
  ({
    id: "u1",
    email: "new.doctor@example.com",
    isActive: true,
    roleId: "r1",
    createdAt: "2026-09-15T06:40:00.000Z",
    updatedAt: "2026-09-15T06:40:00.000Z",
    lastLoginAt: null,
    profile: null,
    role: { id: "r1", name: "Doctors" },
    ...overrides,
  }) as unknown as UserListEntity;

describe("the staff list's Last Active column", () => {
  test("a staff member who has never signed in reads Never", () => {
    // The reported case exactly: created hours ago, never logged in. It used to
    // report the age of the record as though it were activity.
    const row = mapUserListItemToStaffRow(userRow());

    assert.equal(row.lastActive, "Never");
  });

  test("it does not fall back to when the record was last written", () => {
    /*
     * The record edited moments ago by an administrator must not read as the
     * staff member having just been here. This is the half that made the column
     * quietly untrustworthy rather than visibly wrong.
     */
    const row = mapUserListItemToStaffRow(
      userRow({ updatedAt: new Date().toISOString(), lastLoginAt: null }),
    );

    assert.equal(row.lastActive, "Never");
  });

  test("a real sign-in is reported as how long ago it was", () => {
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const row = mapUserListItemToStaffRow(
      userRow({ lastLoginAt: twoHoursAgo.toISOString() }),
    );

    assert.match(row.lastActive, /^2 hours ago$/);
  });

  test("a sign-in is reported even when the record is far older", () => {
    // Proves the column follows the sign-in rather than the record: the row was
    // written a year ago, the person was here a minute ago.
    const row = mapUserListItemToStaffRow(
      userRow({
        updatedAt: "2025-09-15T06:40:00.000Z",
        lastLoginAt: new Date(Date.now() - 60 * 1000).toISOString(),
      }),
    );

    assert.match(row.lastActive, /minute/);
  });

  test("an unparseable timestamp is not printed as a date", () => {
    const row = mapUserListItemToStaffRow(
      userRow({ lastLoginAt: "not-a-date" }),
    );

    assert.equal(row.lastActive, "-");
  });
});
