import test from "node:test";
import assert from "node:assert/strict";
import {
  donorFormSchema,
  donorValuesFromPatient,
  emptyDonorFormValues,
  toDonorPayload,
  validateDateOfBirth,
} from "./donor.validation.ts";

const valid = {
  ...emptyDonorFormValues,
  fullName: "Asha Rao",
  dateOfBirth: "1990-04-21",
  gender: "Female",
  bloodGroup: "O+",
};

function issuePaths(values: unknown): string[] {
  const result = donorFormSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((i) => String(i.path[0]));
}

test("accepts a complete donor", () => {
  assert.equal(donorFormSchema.safeParse(valid).success, true);
});

test("rejects blank required fields", () => {
  const paths = issuePaths(emptyDonorFormValues);
  for (const field of ["fullName", "dateOfBirth", "gender", "bloodGroup"]) {
    assert.ok(paths.includes(field), `${field} should be required`);
  }
});

test("date of birth must be a real date in the past", () => {
  const today = "2026-10-05";
  assert.equal(validateDateOfBirth("2026-10-05", today), "Date of birth must be in the past");
  assert.equal(validateDateOfBirth("2027-01-01", today), "Date of birth must be in the past");
  assert.equal(validateDateOfBirth("2026-02-30", today), "Enter a valid date of birth");
  assert.equal(validateDateOfBirth("1850-01-01", today), "Date of birth is not plausible");
  assert.equal(validateDateOfBirth("", today), "Date of birth is required");
  assert.equal(validateDateOfBirth("2026-10-04", today), null);
});

test("schema rejects a future date of birth", () => {
  assert.ok(issuePaths({ ...valid, dateOfBirth: "2999-01-01" }).includes("dateOfBirth"));
});

test("rejects an unknown blood group and a bad contact number", () => {
  assert.ok(issuePaths({ ...valid, bloodGroup: "C+" }).includes("bloodGroup"));
  assert.ok(issuePaths({ ...valid, contactNumber: "abc" }).includes("contactNumber"));
  assert.equal(
    donorFormSchema.safeParse({ ...valid, contactNumber: "+91 98765 43210" }).success,
    true,
  );
});

test("payload nulls empty optional text and omits a blank patient link", () => {
  const payload = toDonorPayload({ ...valid, fullName: "  Asha Rao " });
  assert.equal(payload.fullName, "Asha Rao");
  assert.equal(payload.contactNumber, null);
  assert.equal("patientId" in payload, false);
  assert.equal(toDonorPayload({ ...valid, patientId: "p-1" }).patientId, "p-1");
});

test("patient prefill keeps only values the donor form can hold", () => {
  const values = donorValuesFromPatient({
    id: "p-1",
    name: "Ravi",
    dateOfBirth: "1985-02-03T00:00:00.000Z",
    gender: "male",
    bloodGroup: "ab-",
  });
  assert.deepEqual(values, {
    patientId: "p-1",
    fullName: "Ravi",
    dateOfBirth: "1985-02-03",
    gender: "Male",
    bloodGroup: "AB-",
  });
  const unknown = donorValuesFromPatient({
    id: "p-2",
    name: "X",
    dateOfBirth: "",
    gender: "Unknown",
    bloodGroup: "Unknown",
  });
  assert.equal(unknown.gender, "");
  assert.equal(unknown.bloodGroup, "");
  assert.equal(unknown.dateOfBirth, "");
});
