import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  describeCodeDelivery,
  parsePatientIdentifier,
  profileToUseAutomatically,
  selectableProfiles,
} from "./patient-identifier.ts";

test("a mobile number signs in however it is typed", () => {
  for (const typed of [
    "98765 43210",
    "+91 98765 43210",
    "919876543210",
    "09876543210",
  ]) {
    assert.deepEqual(parsePatientIdentifier(typed), {
      kind: "mobile",
      value: "9876543210",
    });
  }
  assert.deepEqual(parsePatientIdentifier(" Riya@Example.com "), {
    kind: "email",
    value: "riya@example.com",
  });
  assert.equal(parsePatientIdentifier("12345"), null);
  assert.equal(parsePatientIdentifier("riya@"), null);
  assert.equal(parsePatientIdentifier(""), null);
});

test("the patient is told where the code actually went", () => {
  const mobile = { kind: "mobile", value: "9876543210" } as const;
  assert.match(
    describeCodeDelivery({
      identifier: mobile,
      deliveredVia: "sms",
      maskedPhone: "+91 ******3210",
    }),
    /SMS to \+91 \*{6}3210/,
  );
  assert.match(
    describeCodeDelivery({ identifier: mobile, deliveredVia: "email" }),
    /emailed the code/,
  );
  // By email the server answers alike for every address: no promise here.
  const email = describeCodeDelivery({
    identifier: { kind: "email", value: "riya@example.com" },
  });
  assert.match(email, /^If riya@example\.com belongs to a patient account/);
  assert.doesNotMatch(email, /^Verification code sent/);
});

const profiles = [
  {
    patientId: "mom",
    fullName: "Asha",
    patientNumber: "001",
    relation: "Self",
    hasPassword: true,
  },
  {
    patientId: "kid",
    fullName: "Tara",
    patientNumber: "002",
    relation: "Daughter",
    hasPassword: false,
  },
];

test("setup offers only people without a password; reset offers everyone", () => {
  assert.deepEqual(
    selectableProfiles(profiles, "password_setup").map((p) => p.patientId),
    ["kid"],
  );
  // One person still needs a password: no need to ask.
  assert.equal(profileToUseAutomatically(profiles, "password_setup"), "kid");
  // Two people on the number: the patient must choose whose password to reset.
  assert.equal(profileToUseAutomatically(profiles, "password_reset"), null);
});

test("login, setup, forgot and reset all take a mobile number", () => {
  for (const file of [
    "PatientLoginPage.tsx",
    "PatientSetupPasswordPage.tsx",
    "PatientForgotPasswordPage.tsx",
  ]) {
    const source = fs.readFileSync(
      path.join(import.meta.dirname, file),
      "utf8",
    );
    assert.match(
      source,
      /Mobile Number or Email/,
      `${file} asks for email only`,
    );
    assert.match(source, /parsePatientIdentifier/, `${file} skips the rules`);
  }
  for (const file of [
    "PatientSetupPasswordPage.tsx",
    "PatientResetPasswordPage.tsx",
  ]) {
    const source = fs.readFileSync(
      path.join(import.meta.dirname, file),
      "utf8",
    );
    assert.match(source, /verifyPatientMobileCode/);
    assert.match(source, /<PatientProfileChooser/);
  }
});
