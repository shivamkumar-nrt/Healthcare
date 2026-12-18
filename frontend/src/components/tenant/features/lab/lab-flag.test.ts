import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { computeLabFlag, LAB_FLAG_LETTER } from "./lab-flag";

test("en-dash and comma ranges flag like hyphen ones (27-10-2026: Hb 5 showed N)", () => {
  assert.equal(computeLabFlag("5", "13.0–17.0"), "Critical");
  assert.equal(computeLabFlag("12", "13.0–17.0"), "Low");
  assert.equal(computeLabFlag("15", "13.0–17.0"), "Normal");
  assert.equal(computeLabFlag("8", "4.5–5.9"), "High");
  assert.equal(computeLabFlag("30000", "4,000–10,000"), "Critical");
  assert.equal(computeLabFlag("120000", "150,000–450,000"), "Low");
  assert.equal(computeLabFlag("10", "2-8"), "High");
  assert.equal(computeLabFlag("0.2", "0–1"), "Normal");
});

test("one-sided limits and unreadable values", () => {
  assert.equal(computeLabFlag("200", "<200"), "High");
  assert.equal(computeLabFlag("200", "≤200"), "Normal");
  assert.equal(computeLabFlag("30", ">40"), "Low");
  assert.equal(computeLabFlag("10", ">40"), "Critical");
  assert.equal(computeLabFlag("Negative", "13.0–17.0"), "Normal");
  assert.equal(computeLabFlag("5", "Negative"), "Normal");
});

test("a bare number is the upper limit (27-10-2026: 300 against 15 showed N)", () => {
  assert.equal(computeLabFlag("300", "15"), "Critical");
  assert.equal(computeLabFlag("18", "15"), "High");
  assert.equal(computeLabFlag("15", "15"), "Normal");
  assert.equal(computeLabFlag("3", "15 ml"), "Normal");
});

test("result entry shows no flag where there is no range", () => {
  const page = readFileSync(new URL("./ResultEntryPage.tsx", import.meta.url), "utf8");
  assert.match(page, /currentValue && parseReferenceRange\(refRange\)/);
});

test("flag letters are L, N, H, C everywhere", () => {
  assert.deepEqual(LAB_FLAG_LETTER, { Normal: "N", High: "H", Low: "L", Critical: "C" });
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
  for (const page of ["./ResultEntryPage.tsx", "./ViewLabOrderPage.tsx"]) {
    assert.doesNotMatch(read(page), /"C!"|"C !!"|"H ↑"|"L ↓"/);
  }
});

test("the backend flags with the same rules", () => {
  const backend = readFileSync(
    new URL("../../../../../../backend/src/modules-tenant/lab/lab-flag.ts", import.meta.url),
    "utf8",
  );
  const frontend = readFileSync(new URL("./lab-flag.ts", import.meta.url), "utf8");
  const rules = (source: string) =>
    (source.match(/const (?:NUM|RANGE|BELOW|ABOVE|BARE) = .*;/g) ?? []).map((line) => line.replace(/'/g, '"'));
  assert.equal(rules(backend).length, 5);
  assert.deepEqual(rules(frontend), rules(backend));
});

test("a value box can be cleared (27-10-2026: it refilled with the saved value)", () => {
  const page = readFileSync(new URL("./ResultEntryPage.tsx", import.meta.url), "utf8");
  assert.match(page, /const currentValue = typedValue \?\? existingResult\?\.value \?\? "";/);
  assert.doesNotMatch(page, /\[param\.name\] \|\| existingResult/);
});
