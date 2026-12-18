import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  getStaffInviteDepartmentError,
  getStaffInviteDesignationError,
  resolveStaffInviteErrorField,
  staffInviteSchema,
} from "./staff-invite.schema.ts";
import {
  buildSelfOnboardingPasswordSchema,
  readOnboardingToken,
  selfOnboardingPasswordSchema,
  toSelfOnboardingPayload,
} from "./staff-self-onboarding.helpers.ts";
import { emptyStaffOnboardingValues } from "./staff-onboarding.schema.ts";
import { emptyStaffFormValues } from "./staff-form.ts";
import { resolveStaffStatus } from "./staff-model.ts";

describe("staff invite form", () => {
  test("asks only for name, email, role and primary branch", () => {
    const parsed = staffInviteSchema.safeParse({
      fullName: "Neha Gupta",
      email: "neha@clinic.com",
      roleId: "role-1",
      primaryBranchId: "branch-1",
    });
    assert.equal(parsed.success, true);
  });

  test("refuses a missing branch or a bad email", () => {
    const parsed = staffInviteSchema.safeParse({
      fullName: "Neha Gupta",
      email: "not-an-email",
      roleId: "role-1",
      primaryBranchId: "",
    });
    assert.equal(parsed.success, false);
    const paths = parsed.success
      ? []
      : parsed.error.issues.map((issue) => issue.path.join("."));
    assert.deepEqual(paths.sort(), ["email", "primaryBranchId"]);
  });

  test("needs a designation for doctors only", () => {
    assert.equal(
      getStaffInviteDesignationError({ designation: "" }, false),
      null,
    );
    assert.match(
      getStaffInviteDesignationError({ designation: " " }, true) ?? "",
      /Designation/,
    );
    assert.equal(
      getStaffInviteDesignationError({ designation: "Consultant" }, true),
      null,
    );
  });

  test("puts a server refusal on the field it is about", () => {
    assert.equal(resolveStaffInviteErrorField("Email already exists"), "email");
    assert.equal(
      resolveStaffInviteErrorField("Branch is outside your scope"),
      "primaryBranchId",
    );
    assert.equal(resolveStaffInviteErrorField("Something broke"), null);
  });
});

describe("staff self-onboarding", () => {
  test("never sends the clinic's fields or a status", () => {
    const payload = toSelfOnboardingPayload({
      ...emptyStaffFormValues,
      fullName: "  Neha Gupta ",
      email: "neha@clinic.com",
      roleId: "role-1",
      designation: "Consultant",
      branchIds: ["b1"],
      primaryBranchId: "b1",
      specialization: "Dermatology",
      onboarding: {
        ...emptyStaffOnboardingValues(),
        reportsToUserId: "boss",
        employeeCode: "EMP-7",
      },
    });

    assert.equal(payload.fullName, "Neha Gupta");
    assert.equal(payload.specialization, "Dermatology");
    for (const key of [
      "email",
      "roleId",
      "designation",
      "branchIds",
      "primaryBranchId",
      "isActive",
      "password",
    ]) {
      assert.equal(key in payload, false, key);
    }
    for (const key of ["onboardingStatus", "reportsToUserId", "employeeCode"]) {
      assert.equal(key in payload.staffOnboarding, false, key);
    }
  });

  test("password must be long enough and confirmed", () => {
    assert.equal(
      selfOnboardingPasswordSchema.safeParse({
        password: "Str0ng#Pass",
        confirmPassword: "Str0ng#Pass",
      }).success,
      true,
    );
    const mismatch = selfOnboardingPasswordSchema.safeParse({
      password: "Str0ng#Pass",
      confirmPassword: "Str0ng#Pas",
    });
    assert.equal(mismatch.success, false);
    assert.equal(
      mismatch.success ? "" : mismatch.error.issues[0].path.join("."),
      "confirmPassword",
    );
    assert.equal(
      selfOnboardingPasswordSchema.safeParse({
        password: "short",
        confirmPassword: "short",
      }).success,
      false,
    );
  });

  test("password follows the clinic's own policy from the session", () => {
    const schema = buildSelfOnboardingPasswordSchema({
      minPasswordLength: 10,
      requireUppercase: true,
      requireLowercase: true,
      requireNumbers: true,
      requireSpecialChars: true,
      allowedSpecialChars: "!@#",
    });
    const tooShort = schema.safeParse({ password: "Str0ng#Pa", confirmPassword: "Str0ng#Pa" });
    assert.equal(tooShort.success, false);
    assert.match(
      tooShort.success ? "" : tooShort.error.issues[0].message,
      /at least 10 characters/,
    );
    const noSpecial = schema.safeParse({ password: "Str0ngPass1", confirmPassword: "Str0ngPass1" });
    assert.equal(noSpecial.success, false);
    assert.equal(
      schema.safeParse({ password: "Str0ng#Pass", confirmPassword: "Str0ng#Pass" }).success,
      true,
    );
  });

  test("reads the token from the link", () => {
    const params = new URLSearchParams(`token=${"x".repeat(43)}`);
    assert.equal(readOnboardingToken(params), "x".repeat(43));
    assert.equal(readOnboardingToken(new URLSearchParams("token=abc")), null);
    assert.equal(readOnboardingToken(new URLSearchParams("")), null);
    assert.equal(readOnboardingToken(null), null);
  });
});

describe("staff list status", () => {
  test("shows where an inactive member is in onboarding", () => {
    assert.equal(resolveStaffStatus(true, "submitted"), "Active");
    assert.equal(resolveStaffStatus(false, "invited"), "Invited");
    assert.equal(resolveStaffStatus(false, "submitted"), "Awaiting approval");
    // Sent back after a submission, and turned down (16-10-2026).
    assert.equal(
      resolveStaffStatus(false, "invited", "correction"),
      "Correction requested",
    );
    assert.equal(resolveStaffStatus(false, "rejected", "rejected"), "Rejected");
    assert.equal(
      resolveStaffStatus(false, "submitted", "correction"),
      "Awaiting approval",
    );
    assert.equal(resolveStaffStatus(false, "verified"), "Inactive");
    assert.equal(resolveStaffStatus(false, null), "Inactive");
  });
});

test("an invited doctor needs a department, set by the clinic on the invite", () => {
  assert.equal(
    getStaffInviteDepartmentError({ departmentId: "" }, true),
    "Department is required for doctors",
  );
  assert.equal(getStaffInviteDepartmentError({ departmentId: "d1" }, true), null);
  assert.equal(getStaffInviteDepartmentError({ departmentId: "" }, false), null);
  assert.equal(
    resolveStaffInviteErrorField("Invalid department selected."),
    "departmentId",
  );
});

describe("self-onboarding: clinic-owned fields and password on resubmit", () => {
  test("never sends a date of joining; the clinic sets it", () => {
    const payload = toSelfOnboardingPayload({
      ...emptyStaffFormValues,
      fullName: "Neha Gupta",
      email: "neha@clinic.com",
      roleId: "role-1",
      onboarding: {
        ...emptyStaffOnboardingValues(),
        dateOfJoining: "2026-01-01",
      },
    });
    assert.equal(
      (payload.staffOnboarding as Record<string, unknown>).dateOfJoining,
      undefined,
    );
  });

  test("a first submit still needs a password", () => {
    const schema = buildSelfOnboardingPasswordSchema(null);
    const parsed = schema.safeParse({ password: "", confirmPassword: "" });
    assert.equal(parsed.success, false);
  });

  test("after a correction, empty boxes keep the current password", () => {
    const schema = buildSelfOnboardingPasswordSchema(null, { optional: true });
    assert.equal(
      schema.safeParse({ password: "", confirmPassword: "" }).success,
      true,
    );
  });

  test("after a correction, a new password is still checked", () => {
    const schema = buildSelfOnboardingPasswordSchema(null, { optional: true });
    const short = schema.safeParse({ password: "abc", confirmPassword: "abc" });
    assert.equal(short.success, false);
    const mismatch = schema.safeParse({
      password: "Secret#123",
      confirmPassword: "Secret#124",
    });
    assert.equal(mismatch.success, false);
    assert.equal(
      schema.safeParse({
        password: "Secret#123",
        confirmPassword: "Secret#123",
      }).success,
      true,
    );
  });
});
