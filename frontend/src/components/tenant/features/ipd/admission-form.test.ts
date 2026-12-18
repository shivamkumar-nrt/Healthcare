import assert from "node:assert/strict";
import test from "node:test";

import {
  createAdmissionSchema,
  emptyForm,
  mapServerError,
  type AdmissionFormField,
} from "./admission-form";

const validForm = {
  ...emptyForm,
  patientId: "patient-1",
  admittedOn: "2026-09-26T10:30",
  admissionType: "Planned",
  doctorId: "doctor-1",
  ward: "General",
  bedId: "bed-1",
  provisionalDiagnosis: "Unstable Angina",
  paymentMode: "Cash",
  emergencyContact: "Priya Sharma",
  emergencyPhone: "98765 43211",
  attendantName: "Priya Sharma",
  attendantPhone: "98765 43211",
  attendantRelationship: "Spouse",
  attendantGender: "Female",
  attendantAge: "34",
  attendantIdProofType: "Aadhaar",
  attendantIdNumber: "2345 6789 1234",
  attendantAddress: "12, MG Road, Bengaluru",
  consentObtained: true,
  consentGivenBy: "Attendant",
  consentSignerName: "Priya Sharma",
};

const schema = createAdmissionSchema("INR");

function fieldErrors(values: typeof validForm) {
  const result = schema.safeParse(values);
  if (result.success) return {};
  return Object.fromEntries(
    result.error.issues.map((issue) => [issue.path[0], issue.message]),
  );
}

test("a complete admission passes and trims the free-text fields", () => {
  const result = schema.safeParse({
    ...validForm,
    provisionalDiagnosis: "  Unstable Angina  ",
    emergencyContact: " Priya Sharma ",
  });

  assert.equal(result.success, true);
  assert.equal(result.data?.provisionalDiagnosis, "Unstable Angina");
  assert.equal(result.data?.emergencyContact, "Priya Sharma");
});

test("every required field reports its own message", () => {
  const errors = fieldErrors({ ...emptyForm });

  assert.deepEqual(Object.keys(errors).sort(), [
    "admissionType",
    "admittedOn",
    "attendantAddress",
    "attendantAge",
    "attendantGender",
    "attendantIdNumber",
    "attendantIdProofType",
    "attendantName",
    "attendantPhone",
    "attendantRelationship",
    "bedId",
    "consentGivenBy",
    "consentObtained",
    "consentSignerName",
    "doctorId",
    "emergencyContact",
    "emergencyPhone",
    "patientId",
    "paymentMode",
    "provisionalDiagnosis",
  ]);
  assert.equal(errors.patientId, "Search for and select a patient first");
  assert.equal(errors.bedId, "Select a bed");
});

test("whitespace-only diagnosis and contact are rejected", () => {
  const errors = fieldErrors({
    ...validForm,
    provisionalDiagnosis: "   ",
    emergencyContact: "  ",
  });

  assert.equal(errors.provisionalDiagnosis, "Enter a provisional diagnosis");
  assert.equal(errors.emergencyContact, "Enter an emergency contact name");
});

test("an invalid date, phone or negative deposit is refused", () => {
  const errors = fieldErrors({
    ...validForm,
    admittedOn: "not-a-date",
    emergencyPhone: "123",
    advanceDeposit: "-500",
  });

  assert.equal(errors.admittedOn, "Enter a valid admission date and time");
  assert.equal(
    errors.emergencyPhone,
    "Enter a valid emergency contact phone number",
  );
  assert.equal(errors.advanceDeposit, "Enter a valid deposit amount");
});

test("API rejections land on the field they are about", () => {
  const cases: Array<[string, AdmissionFormField | null]> = [
    ["Patient already has an active admission", "patientId"],
    ["Patient not found", "patientId"],
    ["Bed is not available", "bedId"],
    ["Doctor not found", "doctorId"],
    ["Department not found", "departmentId"],
    ["emergencyPhone must be a string", "emergencyPhone"],
    ["Attendant idNumber is not a valid Aadhaar number", "attendantIdNumber"],
    ["attendant.phone must be shorter than or equal to 30 characters", "attendantPhone"],
    ["attendant.age must not be greater than 120", "attendantAge"],
    ["attendant should not be null or undefined", "attendantName"],
    ["consentObtained: general admission consent must be obtained", "consentObtained"],
    ["consentGivenBy must be one of the following values: Patient, Attendant", "consentGivenBy"],
    ["consentSignerName should not be empty", "consentSignerName"],
    ["mlcNumber should not be empty", "mlcNumber"],
    ["mlcPoliceStation should not be empty", "mlcPoliceStation"],
    ["Branch is required.", null],
  ];

  for (const [message, expected] of cases) {
    const calls: Array<[string, { type: string; message: string }]> = [];
    const mapped = mapServerError(message, ((field, error) => {
      calls.push([field, error as { type: string; message: string }]);
    }) as Parameters<typeof mapServerError>[1]);

    if (expected) {
      assert.equal(mapped, true, message);
      assert.deepEqual(calls, [[expected, { type: "server", message }]]);
    } else {
      assert.equal(mapped, false, message);
      assert.equal(calls.length, 0);
    }
  }
});

test("the attendant's ID number is checked against the chosen document", () => {
  const cases: Array<[string, string, boolean]> = [
    ["Aadhaar", "2345 6789 1234", true],
    ["Aadhaar", "1234 5678 9012", false],
    ["Aadhaar", "2345 6789", false],
    ["PAN", "abcde1234f", true],
    ["PAN", "ABCDE12345", false],
    ["Voter ID", "ABC1234567", true],
    ["Driving Licence", "KA01 2019 0001234", true],
    ["Passport", "K1234567", true],
    ["Passport", "12345678", false],
  ];

  for (const [type, idNumber, valid] of cases) {
    const errors = fieldErrors({
      ...validForm,
      attendantIdProofType: type,
      attendantIdNumber: idNumber,
    });
    assert.equal(!errors.attendantIdNumber, valid, `${type} ${idNumber}`);
  }
});

test("the attendant's age must be a whole number from 1 to 120", () => {
  for (const age of ["0", "121", "12.5", "abc"]) {
    assert.equal(
      fieldErrors({ ...validForm, attendantAge: age }).attendantAge,
      "Enter an age between 1 and 120",
      age,
    );
  }
  assert.equal(fieldErrors({ ...validForm, attendantAge: "18" }).attendantAge, undefined);
});

test("consent must be ticked, with who gave it and who signed", () => {
  const errors = fieldErrors({
    ...validForm,
    consentObtained: false,
    consentGivenBy: "",
    consentSignerName: "   ",
  });

  assert.equal(errors.consentObtained, "General admission consent must be obtained");
  assert.equal(errors.consentGivenBy, "Select who gave consent");
  assert.equal(errors.consentSignerName, "Enter the name of the person signing consent");
});

test("an MLC admission needs its number and police station", () => {
  const errors = fieldErrors({ ...validForm, isMlc: true });

  assert.equal(errors.mlcNumber, "Enter the MLC number");
  assert.equal(errors.mlcPoliceStation, "Enter the police station");
  assert.deepEqual(
    fieldErrors({
      ...validForm,
      isMlc: true,
      mlcNumber: "MLC/2026/0045",
      mlcPoliceStation: "Sector 18 PS",
    }),
    {},
  );
});

test("MLC details are not asked for when the case is not MLC", () => {
  assert.deepEqual(fieldErrors({ ...validForm, isMlc: false }), {});
});

test("MLC errors show alongside other missing fields, not after them", () => {
  const errors = fieldErrors({ ...validForm, isMlc: true, bedId: "" });

  assert.equal(errors.bedId, "Select a bed");
  assert.equal(errors.mlcNumber, "Enter the MLC number");
});
