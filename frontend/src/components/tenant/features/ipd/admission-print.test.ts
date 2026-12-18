import assert from "node:assert/strict";
import test from "node:test";

import {
  admissionQrPayload,
  formatAgeGender,
  formatPrintDate,
  formatPrintDateTime,
  generalConsentText,
} from "./admission-print";

test("the wristband QR carries the admission number and UHID only", () => {
  assert.equal(
    admissionQrPayload({
      admissionNumber: "IPD-DEL-2026-000123",
      patientUhid: "000123",
    }),
    "IPD-DEL-2026-000123|UHID:000123",
  );
  assert.equal(
    admissionQrPayload({
      admissionNumber: "IPD-2026-000001",
      patientUhid: null,
    }),
    "IPD-2026-000001",
  );
});

test("age and gender print whichever half is known", () => {
  assert.equal(formatAgeGender(45, "Male"), "45 Y / Male");
  assert.equal(formatAgeGender(0, null), "0 Y");
  assert.equal(formatAgeGender(null, "Female"), "Female");
  assert.equal(formatAgeGender(null, null), "—");
});

test("missing or invalid dates print as a dash, not 'Invalid Date'", () => {
  assert.equal(formatPrintDateTime(null), "—");
  assert.equal(formatPrintDateTime("not-a-date"), "—");
  assert.equal(formatPrintDate(undefined), "—");
  assert.match(formatPrintDate("2026-09-28"), /2026/);
});

test("the consent names the hospital, or falls back to a generic line", () => {
  assert.match(generalConsentText("City Care Hospital"), /City Care Hospital/);
  assert.match(generalConsentText(null), /this hospital/);
});
