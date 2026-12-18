import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * "Mandatory sign not showing" on Appointment Booking > Add Patient: the
 * required fields were only revealed by the errors a failed save printed under
 * them. Every field the schema requires now carries the mark, and only those.
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "QuickAddPatientDialog.tsx"),
  "utf8",
);

const requiredInSchema = (field: string) =>
  new RegExp(`${field}: z\\s*\\.string\\(\\)\\s*\\.trim\\(\\)\\s*\\.min\\(1,`).test(source);

const fieldTag = (label: string) =>
  source.match(new RegExp(`<QuickField\\s+label="${label}"[^>]*>`))?.[0] ?? "";

test("every field the schema requires is marked, and the optional one is not", () => {
  for (const [label, field] of [
    ["Full name", "name"],
    ["Phone", "phone"],
    ["Gender", "gender"],
    ["Date of birth", "dateOfBirth"],
  ] as const) {
    assert.ok(requiredInSchema(field), `${field} is required by the schema`);
    assert.match(fieldTag(label), /\brequired\b/, `${label} shows the mark`);
  }
  const emailTag = fieldTag("Email \\(optional\\)");
  assert.notEqual(emailTag, "", "the email field is found");
  assert.doesNotMatch(emailTag, /\brequired\b/);
});

test("the mark is visible and also announced", () => {
  assert.match(source, /<span aria-hidden="true" className="ml-0\.5 text-destructive">\s*\*\s*<\/span>/);
  assert.match(source, /<span className="sr-only"> \(required\)<\/span>/);
});
