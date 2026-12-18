import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("patient appointment detail page wires a modal reschedule flow", () => {
  const filePath = path.join(
    import.meta.dirname,
    "PatientAppointmentDetailPage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /<Dialog open=\{isRescheduleOpen\}/);
  assert.match(source, /getPatientAppointmentRescheduleAvailability\(/);
  assert.match(source, /reschedulePatientAppointment\(/);
  assert.match(source, /cancelPatientAppointment\(/);
  assert.match(source, /await refresh\(\)/);
  assert.match(source, /Confirm reschedule/);
  assert.match(source, /Appointment cancelled successfully\./);
});

test("patient appointment detail page keeps the reschedule modal scrollable within the viewport", () => {
  const filePath = path.join(
    import.meta.dirname,
    "PatientAppointmentDetailPage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /max-h-\[calc\(100vh-2rem\)\]/);
  assert.match(source, /min-h-0 flex-1 overflow-y-auto/);
  assert.match(source, /grid-cols-2 gap-2 sm:grid-cols-3/);
  // The calendar sits in the dialog, not a popover that the dialog clips.
  assert.doesNotMatch(source, /PopoverContent/);
});

test("patient portal service exposes appointment-scoped reschedule endpoints", () => {
  const filePath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "..",
    "..",
    "services",
    "patient-portal.service.ts",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(
    source,
    /\/patient-portal\/booking\/appointments\/\$\{appointmentId\}\/availability/,
  );
  assert.match(
    source,
    /\/patient-portal\/booking\/appointments\/\$\{appointmentId\}\/reschedule/,
  );
  assert.match(
    source,
    /\/patient-portal\/booking\/appointments\/\$\{appointmentId\}\/cancel/,
  );
  assert.match(source, /canReschedule: record\.canReschedule === true/);
});
