import assert from "node:assert/strict";
import test from "node:test";
import { isDoctorRoleName } from "./tenant-doctor-role.ts";

test("isDoctorRoleName matches doctor + clinician role names", () => {
  assert.equal(isDoctorRoleName("Doctor"), true);
  assert.equal(isDoctorRoleName("  doctor  "), true);
  assert.equal(isDoctorRoleName("Senior Doctor"), true);
  assert.equal(isDoctorRoleName("Dermatologist"), true);
  assert.equal(isDoctorRoleName("Aesthetic Consultant / Counsellor"), true);
  assert.equal(isDoctorRoleName("Therapist"), true);
});

test("isDoctorRoleName rejects admin + non-clinician roles", () => {
  assert.equal(isDoctorRoleName("Owner Super Admin"), false);
  assert.equal(isDoctorRoleName("Clinic Coordinator / Branch Manager"), false);
  assert.equal(isDoctorRoleName("Billing Cashier"), false);
  assert.equal(isDoctorRoleName("Reception Front Desk- Dermatology"), false);
  assert.equal(isDoctorRoleName(""), false);
  assert.equal(isDoctorRoleName(null), false);
  assert.equal(isDoctorRoleName(undefined), false);
});
