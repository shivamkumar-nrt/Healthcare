import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient booking page wires locked prescription follow-up mode", () => {
  const filePath = path.join(import.meta.dirname, "PatientBookPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /parseLockedPrescriptionFollowUpParams/);
  assert.match(source, /resolveLockedPrescriptionFollowUp/);
  assert.match(source, /setSelectedDoctor\(resolution\.doctorId\)/);
  assert.match(source, /setSelectedLocationId\(resolution\.branchId\)/);
  assert.match(source, /Follow-up Locked From Prescription/);
  assert.match(source, /Follow-up Booking Unavailable/);
});
