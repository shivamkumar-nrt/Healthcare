import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient portal service maps invoice and clinic currency fields", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /currency:\s*asString\(record\.currency,\s*"INR"\)/);
  assert.match(source, /currency:\s*"INR"/);
});

test("patient portal booking doctor mapping includes schedule-backed locations", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /locations:\s*Array\.isArray\(record\.locations\)/);
  assert.match(source, /branchId:\s*asString\(entry\.branchId\)/);
  assert.match(source, /departmentId:\s*asString\(entry\.departmentId\)/);
});

test("patient portal service exposes appointment cancellation endpoint mapping", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(
    source,
    /\/patient-portal\/booking\/appointments\/\$\{appointmentId\}\/cancel/,
  );
  assert.match(source, /status:\s*"Cancelled"/);
});

test("patient portal service maps patient appointment meeting links", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /meeting:\s*\{/);
  assert.match(source, /joinUrl:/);
  assert.match(source, /provider:\s*asString\(meeting\.provider\)/);
});

test("patient portal service maps refund fields from invoice payloads", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /refundStatus:/);
  assert.match(source, /refundAmount:/);
  assert.match(source, /refundRequestedDate:/);
  assert.match(source, /refundProcessedDate:/);
});

test("patient portal service exposes prescription pdf endpoint mapping", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /getPatientPrescriptionPdfUrl/);
  assert.match(
    source,
    /\/api\/v1\/patient-portal\/prescriptions\/\$\{prescriptionId\}\/pdf/,
  );
});

test("patient portal prescriptions carry dispense status and the open reorder request", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /dispenseStatus:\s*asDispenseStatus\(record\.dispenseStatus\)/);
  assert.match(source, /refillRequestedAt:\s*record\.refillRequestedAt == null/);
});

test("patient portal service exposes appointment summary pdf endpoint mapping", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /getPatientAppointmentSummaryPdfUrl/);
  assert.match(
    source,
    /\/api\/v1\/patient-portal\/appointments\/\$\{appointmentId\}\/summary\/pdf/,
  );
});

test("patient portal service exposes vital pdf endpoint mapping", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /getPatientVitalPdfUrl/);
  assert.match(source, /\/api\/v1\/patient-portal\/vitals\/\$\{vitalId\}\/pdf/);
});

test("patient portal service exposes EMR pdf endpoint mapping", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /getPatientEmrPdfUrl/);
  assert.match(source, /\/api\/v1\/patient-portal\/emr\/pdf/);
});

test("patient portal service maps EMR vitals ids and nullable sugar values", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /id:\s*asString\(record\.id\)/);
  assert.match(source, /sugar:\s*asNullableNumber\(record\.sugar\)/);
});

test("patient portal service maps enriched prescription fields for readable follow-ups", () => {
  const servicePath = path.join(
    import.meta.dirname,
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(servicePath, "utf8");

  assert.match(source, /time:\s*asString\(record\.time\)/);
  assert.match(source, /tenantId:\s*asString\(record\.tenantId\)/);
  assert.match(source, /tenantSlug:\s*asString\(record\.tenantSlug\)/);
  assert.match(source, /branchId:\s*asString\(record\.branchId\)/);
  assert.match(source, /departmentId:\s*asString\(record\.departmentId\)/);
  assert.match(source, /clinicalNotes:\s*asString\(record\.clinicalNotes\)/);
  assert.match(source, /symptoms:\s*asStringArray\(record\.symptoms\)/);
  assert.match(source, /allergies:\s*asStringArray\(record\.allergies\)/);
  assert.match(source, /followUpNotes:\s*asString\(record\.followUpNotes\)/);
  assert.match(
    source,
    /type:\s*entry\.type == null \? null : String\(entry\.type\)/,
  );
  assert.match(
    source,
    /frequency:\s*entry\.frequency == null \? null : String\(entry\.frequency\)/,
  );
  assert.match(
    source,
    /route:\s*entry\.route == null \? null : String\(entry\.route\)/,
  );
  assert.match(
    source,
    /quantity:\s*entry\.quantity == null \? null : String\(entry\.quantity\)/,
  );
  assert.match(
    source,
    /refills:\s*entry\.refills == null \? null : String\(entry\.refills\)/,
  );
});
