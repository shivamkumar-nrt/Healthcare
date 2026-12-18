import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildProfileActivityRows,
  buildTenantPasswordSchema,
  formatProfileDate,
  tenantAuthenticatorSchema,
  tenantPasswordSchema,
  toProfileSessionRows,
} from "./tenantProfile.helpers.ts";

const strictPolicy = {
  minPasswordLength: 10,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSpecialChars: true,
  allowedSpecialChars: "!@#",
};

const session = (id: string, createdAt: string, current: boolean) => ({
  id,
  createdAt,
  lastSeenAt: createdAt,
  expiresAt: createdAt,
  ipAddress: "203.0.113.7",
  deviceLabel: "Chrome on Windows",
  current,
  updatedAt: createdAt,
});

describe("tenant profile helpers", () => {
  test("password schema rejects matching current and new passwords", () => {
    const result = tenantPasswordSchema.safeParse({
      currentPassword: "secret123",
      newPassword: "secret123",
      confirmPassword: "secret123",
    });

    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(
        result.error.issues.some((issue) => issue.path[0] === "newPassword"),
        true,
      );
    }
  });

  test("password schema rejects mismatched confirmation", () => {
    const result = tenantPasswordSchema.safeParse({
      currentPassword: "current123",
      newPassword: "next123",
      confirmPassword: "different123",
    });

    assert.equal(result.success, false);
    if (!result.success) {
      assert.equal(
        result.error.issues.some(
          (issue) => issue.path[0] === "confirmPassword",
        ),
        true,
      );
    }
  });

  test("authenticator schema only accepts 6 digits", () => {
    assert.equal(
      tenantAuthenticatorSchema.safeParse({ code: "123456" }).success,
      true,
    );
    assert.equal(
      tenantAuthenticatorSchema.safeParse({ code: "12ab56" }).success,
      false,
    );
  });

  test("formats profile date consistently", () => {
    assert.equal(formatProfileDate("2026-03-05T00:00:00.000Z"), "Mar 5, 2026");
    assert.equal(formatProfileDate(null), "-");
  });

  test("password schema keeps spaces in passwords rather than trimming them", () => {
    const result = tenantPasswordSchema.safeParse({
      currentPassword: " old secret ",
      newPassword: " New secret1 ",
      confirmPassword: " New secret1 ",
    });
    assert.equal(result.success, true);
    if (result.success) {
      assert.equal(result.data.currentPassword, " old secret ");
      assert.equal(result.data.newPassword, " New secret1 ");
    }
  });

  test("password schema applies the clinic policy once loaded", () => {
    const schema = buildTenantPasswordSchema(strictPolicy);
    const weak = schema.safeParse({
      currentPassword: "anything",
      newPassword: "Password12",
      confirmPassword: "Password12",
    });
    assert.equal(weak.success, false);
    if (!weak.success) {
      assert.match(
        weak.error.issues.find((issue) => issue.path[0] === "newPassword")
          ?.message ?? "",
        /special character/,
      );
    }
    assert.equal(
      schema.safeParse({
        currentPassword: "anything",
        newPassword: "Password12!",
        confirmPassword: "Password12!",
      }).success,
      true,
    );
  });

  test("session rows come from the live sessions, current one marked", () => {
    const rows = toProfileSessionRows([
      session("a", "2026-10-15T06:00:00.000Z", true),
      session("b", "2026-10-14T06:00:00.000Z", false),
    ]);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].current, true);
    assert.equal(rows[0].lastActive, "This device");
    assert.equal(rows[1].current, false);
    assert.equal(rows[1].ipAddress, "203.0.113.7");
  });

  test("activity rows only contain real events, newest first", () => {
    const rows = buildProfileActivityRows({
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
      passwordChangedAt: "2026-09-01T00:00:00.000Z",
      sessions: [session("a", "2026-10-15T06:00:00.000Z", true)],
    });
    assert.deepEqual(
      rows.map((row) => row.action),
      ["Sign-in", "Account updated", "Password set", "Account created"],
    );
    assert.equal(
      rows.some((row) => row.status === "failed"),
      false,
    );
  });
});
