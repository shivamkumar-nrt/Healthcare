import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const pagePath = path.join(import.meta.dirname, "NursingStationPage.tsx");

// QA 04-12-2026: no vital is mandatory anywhere, so BP and Pulse are optional.
test("nursing station vitals form does not require BP or Pulse", () => {
  const source = fs.readFileSync(pagePath, "utf8");

  assert.doesNotMatch(source, /mandatory vitals/i);
  assert.doesNotMatch(source, /!vitalsForm\.bp\b/);
  assert.doesNotMatch(source, /!vitalsForm\.pulse\b/);
  assert.doesNotMatch(source, /key: "bp"[^}]*required: true/);
  assert.doesNotMatch(source, /key: "pulse"[^}]*required: true/);
});
