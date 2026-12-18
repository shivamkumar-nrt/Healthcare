import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/*
 * Source contracts for the patient-portal QA fixes of 25-11-2026 (sheet
 * AdminDoctor_Bug, rows A206-A215). Behaviour lives in the helpers and their
 * own tests; these pin how the screens use them.
 */

const read = (relativePath: string) =>
  fs.readFileSync(path.join(import.meta.dirname, relativePath), "utf8");

const rail = read("desktop/portal-rail.tsx");
const profile = read("PatientProfilePage.tsx");
const appointmentDetail = read("PatientAppointmentDetailPage.tsx");
const validation = read("patient-profile.validation.ts");

test("Home's rail and the Profile read one health summary (A207, A209)", () => {
  for (const source of [rail, profile]) {
    assert.match(source, /buildPortalHealthSummary\(/);
    assert.match(source, /pickPortalClinicRecord\(/);
  }
  assert.match(rail, /healthSummary\.medications/);
  assert.match(rail, /healthSummary\.diagnoses/);

  // The Profile no longer reads the registration-only lists.
  assert.doesNotMatch(profile, /items: patient\.allergies/);
  assert.doesNotMatch(profile, /items: patient\.currentMedications/);
  assert.match(profile, /items: healthSummary\.allergies/);
  assert.match(profile, /items: healthSummary\.conditions/);
  assert.match(
    profile,
    /items: healthSummary\.medications\.map\(\(medication\) => medication\.name\)/,
  );
});

test("Last contact counts the clinic's chat, not only logged calls (A208)", () => {
  assert.match(rail, /clinicRecord\?\.lastContactDate/);
});

test("a diagnosis name wraps instead of being cut off (A214)", () => {
  const card = rail.slice(
    rail.indexOf('title="Active diagnoses"'),
    rail.indexOf('title="Active package"'),
  );
  assert.ok(card.length > 0);
  assert.doesNotMatch(card, /truncate/);
  assert.match(card, /break-words/);
});

test("occupation and alternate number are editable; age follows the date of birth (A206)", () => {
  assert.match(profile, /label: "Occupation",[^}]*key: "occupation"/);
  assert.match(profile, /label: "Alternate No\.",[^}]*key: "alternatePhone"/);
  assert.doesNotMatch(profile, /label: "Occupation",[^}]*readOnly: true/);
  assert.doesNotMatch(profile, /label: "Alternate No\.",[^}]*readOnly: true/);
  // Age is worked out from the date of birth being edited, as the clinic's form does.
  assert.match(profile, /useWatch\(\{ control, name: "dateOfBirth" \}\)/);
  assert.match(profile, /formatPortalAge\(/);
  // A newborn's age of 0 used to read "Not added".
  assert.doesNotMatch(profile, /patient\.age \? `\$\{patient\.age\} years`/);
  // An emptied alternate number is cleared, not silently kept.
  assert.match(
    profile,
    /alternatePhone:\s*normalizeOptionalPhoneForApi\([^)]*\) \?\? null/,
  );

  assert.match(validation, /occupation: z/);
  assert.match(validation, /alternatePhone: z/);
});

test("profile labels are dark enough to read (A210)", () => {
  // The field labels used the faint gray-400 of placeholder text.
  assert.doesNotMatch(
    profile,
    /uppercase tracking-wider text-gray-400/,
  );
  assert.match(profile, /uppercase tracking-wider text-gray-600/);

  // The chat's info panel headings the QA screenshot marked.
  const chat = read("PatientChatPage.tsx");
  for (const heading of ["Shared Files", "Your Info"]) {
    assert.match(
      chat,
      new RegExp(
        `text-gray-600 dark:text-zinc-400 uppercase tracking-wider mb-2"\\s*style=\\{\\{ fontWeight: 600 \\}\\}\\s*>\\s*${heading}`,
      ),
      heading,
    );
  }
});

test("the appointment's notes read as labelled sections, not raw markers (A215)", () => {
  assert.match(appointmentDetail, /toHumanReadableEmrText\(apt\.notes\)/);
  assert.match(appointmentDetail, /whitespace-pre-line/);
});
