import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * QA 04-12 #250: a patient added with a document, then opened in Edit, showed
 * only an empty "Choose files to upload" box — the file already on the record
 * was nowhere on the form. The edit form now lists the patient's existing
 * documents (the same list the profile shows) above the upload box.
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "CreatePatientPage.tsx"),
  "utf8",
);

test("the edit form lists the documents already on the record", () => {
  assert.match(
    source,
    /import \{ PatientRecordDocuments \} from "\.\/components\/PatientRecordDocuments";/,
  );
  assert.match(source, /\{isEdit && id \? \([\s\S]*?<PatientRecordDocuments patientId=\{id\} \/>/);
});

test("a new patient form does not try to list documents", () => {
  // No record yet, so there is nothing to list and no id to ask for.
  const uses = source.match(/<PatientRecordDocuments /g) ?? [];
  assert.equal(uses.length, 1);
});
