import assert from "node:assert/strict";
import test from "node:test";

import { nameWithStrength, strengthSuffix } from "./productName";

test("a strength the name already carries is not repeated", () => {
  assert.equal(nameWithStrength("TEST QA Paracetamol 500mg", "500 mg"), "TEST QA Paracetamol 500mg");
  assert.equal(nameWithStrength("Paracetamol 500 MG", "500mg"), "Paracetamol 500 MG");
  assert.equal(nameWithStrength("Amoxicillin 250mg/5ml Syrup", "250 mg/5 ml"), "Amoxicillin 250mg/5ml Syrup");
  assert.equal(nameWithStrength("Betadine 5% Ointment", "5 %"), "Betadine 5% Ointment");
});

test("a strength the name does not carry is appended", () => {
  assert.equal(nameWithStrength("Paracetamol", "500 mg"), "Paracetamol 500 mg");
  assert.equal(nameWithStrength("Paracetamol", " 500mg "), "Paracetamol 500mg");
  // Only a whole token counts: 50mg is not 500mg, 2.5mg is not 5mg.
  assert.equal(nameWithStrength("Crocin 50mg", "500mg"), "Crocin 50mg 500mg");
  assert.equal(nameWithStrength("Crocin 500mg", "50mg"), "Crocin 500mg 50mg");
  assert.equal(nameWithStrength("Amlodipine 2.5mg", "5mg"), "Amlodipine 2.5mg 5mg");
});

test("no strength leaves the name alone", () => {
  assert.equal(nameWithStrength("Paracetamol", null), "Paracetamol");
  assert.equal(nameWithStrength("Paracetamol", undefined), "Paracetamol");
  assert.equal(nameWithStrength("Paracetamol", "  "), "Paracetamol");
  assert.equal(strengthSuffix("Paracetamol 500mg", "500 mg"), "");
  assert.equal(strengthSuffix("Paracetamol", "500 mg"), "500 mg");
});
