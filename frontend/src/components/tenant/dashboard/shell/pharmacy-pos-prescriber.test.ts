import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The counter can name the prescriber, and actually sends it.
 *
 * The API accepted `doctorId` / `doctorName` / `doctorRegistrationNo` from the
 * day the field was added to the sale, and the POS never sent any of them. So
 * the Schedule H1 register's prescriber column — the first thing a drug
 * inspector reads — was blank on every counter sale against an outside
 * prescription. Nothing failed; the field simply did not exist on screen.
 */
const POS = fs.readFileSync(
  path.join(import.meta.dirname, "PharmacyPOS.tsx"),
  "utf8",
);

describe("the counter records who prescribed", () => {
  test("there is a prescriber control", () => {
    assert.match(POS, /Prescribed by/);
    assert.match(POS, /aria-label="Prescribing doctor"/);
  });

  test("an outside doctor can be named with a registration number", () => {
    assert.match(POS, /aria-label="Outside doctor name"/);
    assert.match(POS, /aria-label="Outside doctor registration number"/);
  });

  test("the checkout actually sends it", () => {
    assert.match(POS, /doctorId: prescriberId/);
    assert.match(POS, /doctorName: outsideDoctorName\.trim\(\)/);
    assert.match(POS, /doctorRegistrationNo: outsideDoctorRegNo\.trim\(\)/);
  });

  // With a consultation attached the API resolves the doctor from the
  // prescription, which is the more trustworthy source. Asking again invites a
  // second, disagreeing answer on a statutory register.
  test("it is not asked for when a consultation is already attached", () => {
    assert.match(POS, /\{!activePrescriptionContext && \(/);
    assert.match(POS, /activePrescriptionContext\s*\n?\s*\?\s*\{\}/);
  });

  // A counter that cannot reach the list must keep billing; the outside-doctor
  // fields do not depend on it.
  test("a failed options load does not break the counter", () => {
    assert.match(POS, /listPrescriberOptions\(\)/);
    assert.match(POS, /\.catch\(\(\) => \{\s*\n\s*if \(!cancelled\) setPrescriberOptions\(\[\]\);/);
  });
});
