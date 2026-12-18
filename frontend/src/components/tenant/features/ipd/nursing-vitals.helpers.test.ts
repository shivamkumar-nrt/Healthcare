import assert from "node:assert/strict";
import test from "node:test";
import {
  bpLevel,
  emptyVitalsForm,
  isVitalsCritical,
  systolicOf,
  vitalsFormPayload,
  vitalsSummary,
  type VitalsForm,
} from "./nursing-vitals.helpers.ts";

// No vital is mandatory (decision 11-12-2026): record whatever was measured.
const form = (patch: Partial<VitalsForm>): VitalsForm => ({ ...emptyVitalsForm, admissionId: "adm-1", ...patch });

test("a temperature alone is enough; BP and pulse are left out", () => {
  const result = vitalsFormPayload(form({ temp: "100.2" }));
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.payload.temperature, 100.2);
  assert.equal(result.payload.systolic, undefined);
  assert.equal(result.payload.diastolic, undefined);
  assert.equal(result.payload.pulse, undefined);
});

test("any single measurement is accepted", () => {
  for (const patch of [
    { pulse: "88" },
    { spo2: "95" },
    { rr: "18" },
    { painScore: "0" },
    { weight: "61.5" },
    { bloodSugar: "140" },
    { consciousness: "Confusion" },
    { bp: "130/85" },
  ]) {
    assert.equal(vitalsFormPayload(form(patch)).ok, true, JSON.stringify(patch));
  }
});

test("an empty form, or one with only oxygen ticked, is refused", () => {
  assert.deepEqual(vitalsFormPayload(form({})), { ok: false, problem: "Record at least one vital sign." });
  assert.deepEqual(vitalsFormPayload(form({ onOxygen: true })), { ok: false, problem: "Record at least one vital sign." });
});

test("consciousness starts as not assessed, so nothing is claimed by default", () => {
  assert.equal(emptyVitalsForm.consciousness, "");
  const result = vitalsFormPayload(form({ pulse: "70" }));
  assert.equal(result.ok && result.payload.consciousness, undefined);
});

test("needs a patient, a well-formed BP and numbers", () => {
  assert.deepEqual(vitalsFormPayload({ ...emptyVitalsForm, pulse: "70" }), { ok: false, problem: "Select a patient." });
  assert.equal(vitalsFormPayload(form({ bp: "120" })).ok, false);
  assert.equal(vitalsFormPayload(form({ bp: "120/" })).ok, false);
  assert.deepEqual(vitalsFormPayload(form({ bp: "80/120" })), { ok: false, problem: "Diastolic pressure must be lower than systolic." });
  assert.deepEqual(vitalsFormPayload(form({ pulse: "fast" })), { ok: false, problem: "Pulse must be a number." });
  const spaced = vitalsFormPayload(form({ bp: " 118 / 76 " }));
  assert.equal(spaced.ok && `${spaced.payload.systolic}/${spaced.payload.diastolic}`, "118/76");
});

test("sugar timing and oxygen flow only travel with their reading", () => {
  const noSugar = vitalsFormPayload(form({ pulse: "70", glucoseType: "Fasting", oxygenFlow: "2" }));
  assert.equal(noSugar.ok && noSugar.payload.glucoseType, undefined);
  assert.equal(noSugar.ok && noSugar.payload.oxygenFlowLpm, undefined);
  const withBoth = vitalsFormPayload(form({ bloodSugar: "150", glucoseType: "Fasting", onOxygen: true, oxygenFlow: "2" }));
  assert.equal(withBoth.ok && withBoth.payload.glucoseType, "Fasting");
  assert.equal(withBoth.ok && withBoth.payload.oxygenFlowLpm, 2);
});

test("displays leave out what was not measured", () => {
  assert.equal(vitalsSummary({ bp: "120/80", pulse: 72, spo2: 98, temperature: null }), "BP 120/80 · P 72 · SpO2 98%");
  assert.equal(vitalsSummary({ bp: null, pulse: null, spo2: null, temperature: 99.1 }), "T 99.1°F");
  assert.equal(vitalsSummary({ bp: null, pulse: null, spo2: null, temperature: null }), "Other vitals only");
  assert.equal(systolicOf(null), null);
  assert.equal(systolicOf("150/95"), 150);
  assert.equal(bpLevel(null), null);
  assert.equal(bpLevel("142/80"), "high");
  assert.equal(bpLevel("132/80"), "elevated");
  assert.equal(bpLevel("118/76"), "normal");
});

test("critical flags judge only what was measured", () => {
  assert.equal(isVitalsCritical({ bp: null, pulse: null, spo2: null }), false);
  assert.equal(isVitalsCritical({ bp: null, pulse: 120, spo2: null }), true);
  assert.equal(isVitalsCritical({ bp: "150/90", pulse: null, spo2: null }), true);
  assert.equal(isVitalsCritical({ bp: null, pulse: null, spo2: 90 }), true);
});
