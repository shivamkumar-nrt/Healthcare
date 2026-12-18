import assert from "node:assert/strict";
import test from "node:test";

import {
  normalizePatientBloodGroup,
  normalizePatientGender,
  PATIENT_PROFILE_MAX_LENGTHS,
  patientProfileSchema,
  resolvePatientProfileServerErrorField,
} from "./patient-profile.validation.ts";

const validBaseProfile = {
  fullName: "Pawan Kumar",
  email: "pawan@example.com",
  phone: "+919876543210",
  gender: "Male",
  dateOfBirth: "1990-01-01",
  bloodGroup: "",
  address: "",
  city: "",
  state: "",
  pincode: "",
  emergencyContact: "",
  emergencyPhone: "",
  relationship: "",
  insuranceProvider: "",
  policyNumber: "",
  insuranceExpiry: "",
  avatar: "",
};

test("patient profile schema rejects relationships longer than the backend limit", () => {
  const result = patientProfileSchema.safeParse({
    ...validBaseProfile,
    relationship: "R".repeat(PATIENT_PROFILE_MAX_LENGTHS.relationship + 1),
  });

  assert.equal(result.success, false);
  if (result.success) {
    return;
  }

  assert.equal(
    result.error.flatten().fieldErrors.relationship?.[0],
    `Relationship must be at most ${PATIENT_PROFILE_MAX_LENGTHS.relationship} characters`,
  );
});

test("patient profile schema rejects policy numbers longer than the backend limit", () => {
  const result = patientProfileSchema.safeParse({
    ...validBaseProfile,
    policyNumber: "9".repeat(PATIENT_PROFILE_MAX_LENGTHS.policyNumber + 1),
  });

  assert.equal(result.success, false);
  if (result.success) {
    return;
  }

  assert.equal(
    result.error.flatten().fieldErrors.policyNumber?.[0],
    `Policy number must be at most ${PATIENT_PROFILE_MAX_LENGTHS.policyNumber} characters`,
  );
});

test("patient profile schema rejects blood groups longer than the backend limit", () => {
  const result = patientProfileSchema.safeParse({
    ...validBaseProfile,
    bloodGroup: "A".repeat(PATIENT_PROFILE_MAX_LENGTHS.bloodGroup + 1),
  });

  assert.equal(result.success, false);
  if (result.success) {
    return;
  }

  assert.equal(
    result.error.flatten().fieldErrors.bloodGroup?.[0],
    `Blood group must be at most ${PATIENT_PROFILE_MAX_LENGTHS.bloodGroup} characters`,
  );
});

test("patient profile server error routing resolves the correct field", () => {
  assert.equal(
    resolvePatientProfileServerErrorField(
      "bloodGroup must be shorter than or equal to 10 characters",
    ),
    "bloodGroup",
  );
  assert.equal(
    resolvePatientProfileServerErrorField(
      "policyNumber must be shorter than or equal to 120 characters",
    ),
    "policyNumber",
  );
  assert.equal(
    resolvePatientProfileServerErrorField("Profile image is too large"),
    "avatar",
  );
});

test("patient profile schema accepts image data urls within the avatar limit", () => {
  const result = patientProfileSchema.safeParse({
    ...validBaseProfile,
    avatar: "data:image/png;base64,abc123",
  });

  assert.equal(result.success, true);
});

test("patient profile schema accepts an empty optional insurance expiry", () => {
  const result = patientProfileSchema.safeParse({
    ...validBaseProfile,
    insuranceExpiry: "",
  });

  assert.equal(result.success, true);
});

function firstError(values: Record<string, string>, field: string) {
  const result = patientProfileSchema.safeParse({
    ...validBaseProfile,
    ...values,
  });
  if (result.success) {
    return undefined;
  }
  return (result.error.flatten().fieldErrors as Record<string, string[]>)[
    field
  ]?.[0];
}

test("patient profile schema only accepts a gender from the list", () => {
  assert.equal(
    firstError({ gender: "623464363" }, "gender"),
    "Select a gender from the list",
  );
  assert.equal(firstError({ gender: "Female" }, "gender"), undefined);
});

test("patient profile schema only accepts a blood group from the list", () => {
  assert.equal(
    firstError({ bloodGroup: "3218778433" }, "bloodGroup"),
    "Select a blood group from the list",
  );
  assert.equal(firstError({ bloodGroup: "AB-" }, "bloodGroup"), undefined);
});

test("patient profile schema keeps name-like fields to letters", () => {
  assert.equal(
    firstError({ relationship: "Brother1" }, "relationship"),
    "Relationship can contain only letters and spaces",
  );
  assert.equal(firstError({ relationship: "Brother" }, "relationship"), undefined);
  assert.equal(
    firstError({ fullName: "12345" }, "fullName"),
    "Full name can contain only letters, spaces and . ' -",
  );
  assert.equal(
    firstError({ city: "Pune#1" }, "city"),
    "City can contain only letters and spaces",
  );
});

test("patient profile schema checks policy number and PIN code format", () => {
  assert.equal(
    firstError({ policyNumber: "POL@#$" }, "policyNumber"),
    "Policy number can contain only letters, digits, spaces and - / .",
  );
  assert.equal(firstError({ policyNumber: "HDFC/2026-001" }, "policyNumber"), undefined);
  assert.equal(
    firstError({ pincode: "40A001" }, "pincode"),
    "Enter a valid PIN code (digits only)",
  );
});

test("patient profile schema refuses a date of birth in the future", () => {
  assert.equal(
    firstError({ dateOfBirth: "2999-01-01" }, "dateOfBirth"),
    "Date of birth cannot be in the future",
  );
});

test("a server message that names no field is not pinned on Full name", () => {
  assert.equal(
    resolvePatientProfileServerErrorField("Request body is too large"),
    null,
  );
});

test("stored gender and blood group are read in the list's spelling", () => {
  assert.equal(normalizePatientGender("male"), "Male");
  assert.equal(normalizePatientBloodGroup("b +ve"), "B+");
  assert.equal(normalizePatientBloodGroup("O negative"), "O-");
  assert.equal(normalizePatientBloodGroup("AB+"), "AB+");
});

test("occupation and alternate number can be added or left blank (A206)", () => {
  assert.equal(
    patientProfileSchema.safeParse({
      ...validBaseProfile,
      occupation: "School teacher",
      alternatePhone: "+919876543211",
    }).success,
    true,
  );
  assert.equal(
    patientProfileSchema.safeParse({
      ...validBaseProfile,
      occupation: "",
      alternatePhone: "",
    }).success,
    true,
  );

  const tooLong = patientProfileSchema.safeParse({
    ...validBaseProfile,
    occupation: "O".repeat(PATIENT_PROFILE_MAX_LENGTHS.occupation + 1),
  });
  assert.equal(tooLong.success, false);
  const digitsOnly = patientProfileSchema.safeParse({
    ...validBaseProfile,
    occupation: "12345",
  });
  assert.equal(digitsOnly.success, false);
});

test("a server refusal of the alternate or emergency number lands on that field", () => {
  assert.equal(
    resolvePatientProfileServerErrorField(
      "alternatePhone must be a valid Indian phone number.",
    ),
    "alternatePhone",
  );
  assert.equal(
    resolvePatientProfileServerErrorField(
      "emergencyPhone must be a valid Indian phone number.",
    ),
    "emergencyPhone",
  );
  assert.equal(
    resolvePatientProfileServerErrorField(
      "phone must be a valid 10-digit Indian mobile number.",
    ),
    "phone",
  );
  assert.equal(
    resolvePatientProfileServerErrorField(
      "occupation must be shorter than or equal to 120 characters",
    ),
    "occupation",
  );
});
