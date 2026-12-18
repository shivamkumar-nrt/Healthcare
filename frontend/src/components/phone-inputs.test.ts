import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("admin user form normalizes and formats phone numbers with india-first helpers", () => {
  const filePath = path.join(
    import.meta.dirname,
    "admin",
    "pages",
    "users",
    "CreateUserPage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /formatPhoneForInput\(existingUser\.phoneNumber\)/);
  assert.match(source, /normalizeOptionalPhoneForApi\(values\.phoneNumber\)/);
});

test("tenant patient portal form formats stored phones and normalizes submits", () => {
  const filePath = path.join(
    import.meta.dirname,
    "tenant",
    "features",
    "patient-portal",
    "PatientProfilePage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /phone: formatPhoneForInput\(patient\.phone, phoneCurrency\)/);
  assert.match(
    source,
    /emergencyPhone: formatPhoneForInput\(patient\.emergencyPhone, phoneCurrency\)/,
  );
  assert.match(source, /normalizePhoneForApi\(values\.phone, phoneCurrency\)/);
});

test("appointment booking keeps phone formatting in the form and normalizes patient creation submits", () => {
  const formFilePath = path.join(
    import.meta.dirname,
    "tenant",
    "features",
    "schedule",
    "AppointmentBookingForm.tsx",
  );
  const pageFilePath = path.join(
    import.meta.dirname,
    "tenant",
    "features",
    "schedule",
    "CreateAppointmentPage.tsx",
  );

  const formSource = fs.readFileSync(formFilePath, "utf8");
  const pageSource = fs.readFileSync(pageFilePath, "utf8");

  assert.match(formSource, /formatPhoneForInput\(event\.target\.value\)/);
  assert.match(pageSource, /phone: normalizePhoneForApi\(payload\.patientPhone\)/);
});

test("create appointment page keeps a stable currentDate across rerenders", () => {
  const filePath = path.join(
    import.meta.dirname,
    "tenant",
    "features",
    "schedule",
    "CreateAppointmentPage.tsx",
  );
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const \[currentDate\] = useState\(\(\) => new Date\(\)\)/);
  assert.match(source, /currentDate=\{currentDate\}/);
});
