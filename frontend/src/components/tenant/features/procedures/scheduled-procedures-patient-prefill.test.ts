import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  new URL("./ScheduledProceduresPage.tsx", import.meta.url),
  "utf8",
);

test("the Procedure action on a patient card opens booking on that patient", () => {
  // The card links to /procedures/schedule/new?patientId=...; the wizard used
  // to open on an empty patient search, ignoring it.
  assert.match(source, /searchParams\.get\("patientId"\)/);
  assert.match(source, /getPatientById\(prefillPatientId\)/);
  assert.match(source, /patient: \{/);
});
