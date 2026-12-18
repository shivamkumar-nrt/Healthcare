import assert from "node:assert/strict";
import test from "node:test";
import type { RecoveryStay } from "../../../../services/ipd-ot-recovery.service.ts";
import {
  ALDRETE_ITEMS,
  aldreteTone,
  bloodPressure,
  dischargeError,
  dischargeNeedsReason,
  emptyObservationForm,
  formAldreteTotal,
  formatStay,
  observationErrors,
  observationPayload,
  sortBoard,
  type ObservationForm,
} from "./recovery.helpers.ts";

const scored = (over: Partial<ObservationForm> = {}): ObservationForm => ({
  ...emptyObservationForm(),
  scores: { activity: 2, respiration: 2, circulation: 1, consciousness: 2, oxygenation: 2 },
  ...over,
});

const stay = (over: Partial<RecoveryStay> = {}): RecoveryStay => ({
  id: "r1",
  caseId: "case-1",
  admissionId: "adm-1",
  admissionNumber: "IPD-2026-000031",
  patientName: "Meera Iyer",
  patientUhid: null,
  procedureName: "Lap chole",
  status: "InRecovery",
  arrivedAt: "2026-12-10T10:00:00.000Z",
  receivedByName: "Asha Nair",
  arrivalNote: null,
  dischargedAt: null,
  dischargedByName: null,
  destination: null,
  dischargeAldrete: null,
  overrideReason: null,
  handoverNote: null,
  minutesInRecovery: 20,
  latestAldrete: 9,
  meetsDischargeCriteria: true,
  nextObservationDue: "2026-12-10T10:30:00.000Z",
  observationOverdue: false,
  observations: [{} as RecoveryStay["observations"][number]],
  ...over,
});

test("the Aldrete score has five items of three levels", () => {
  assert.equal(ALDRETE_ITEMS.length, 5);
  for (const item of ALDRETE_ITEMS) assert.equal(item.levels.length, 3);
});

test("the form total waits until every item is scored", () => {
  assert.equal(formAldreteTotal(emptyObservationForm()), null);
  assert.equal(formAldreteTotal(scored()), 9);
});

test("a form with no vitals but a full score can be sent", () => {
  assert.deepEqual(observationErrors(scored()), {});
});

test("an unscored item is named", () => {
  const form = scored();
  form.scores.consciousness = null;
  form.scores.oxygenation = null;
  assert.equal(observationErrors(form).aldrete, "Score consciousness, oxygen saturation");
});

test("vitals out of range or the wrong kind are refused", () => {
  const errors = observationErrors(scored({ systolic: "400", pulse: "72.5", spo2: "abc", temperature: "98.6" }));
  assert.match(errors.systolic, /between 40 and 300/);
  assert.match(errors.pulse, /whole number/);
  assert.match(errors.spo2, /between 0 and 100/);
  assert.equal(errors.temperature, undefined);
});

test("diastolic must be lower than systolic", () => {
  assert.equal(observationErrors(scored({ systolic: "90", diastolic: "95" })).diastolic, "Diastolic must be lower than systolic");
});

test("the payload sends only what was entered", () => {
  const payload = observationPayload(scored({ systolic: " 118 ", temperature: "97.9", nausea: true, notes: "  drowsy " }));
  assert.deepEqual(payload, {
    activity: 2,
    respiration: 2,
    circulation: 1,
    consciousness: 2,
    oxygenation: 2,
    nausea: true,
    systolic: 118,
    temperature: 97.9,
    notes: "drowsy",
  });
});

test("leaving under 9 needs a reason of 10 characters", () => {
  assert.equal(dischargeNeedsReason(stay({ latestAldrete: 9 })), false);
  assert.equal(dischargeNeedsReason(stay({ latestAldrete: 8 })), true);
  assert.equal(dischargeError(stay({ latestAldrete: 9 }), ""), null);
  assert.match(dischargeError(stay({ latestAldrete: 7 }), "short") ?? "", /Aldrete score is 7, below 9/);
  assert.equal(dischargeError(stay({ latestAldrete: 7 }), "Planned ICU ventilation"), null);
});

test("leaving needs at least one observation", () => {
  assert.match(dischargeError(stay({ observations: [], latestAldrete: null }), "") ?? "", /at least one set/);
});

test("score tones follow the threshold", () => {
  assert.equal(aldreteTone(null), "none");
  assert.equal(aldreteTone(10), "good");
  assert.equal(aldreteTone(9), "good");
  assert.equal(aldreteTone(7), "watch");
  assert.equal(aldreteTone(4), "poor");
});

test("time in recovery reads as minutes, then hours", () => {
  assert.equal(formatStay(45), "45 min");
  assert.equal(formatStay(65), "1 h 05 min");
  assert.equal(formatStay(-3), "0 min");
});

test("blood pressure shows what was taken", () => {
  assert.equal(bloodPressure({ systolic: 120, diastolic: 80 }), "120/80");
  assert.equal(bloodPressure({ systolic: 120, diastolic: null }), "120/-");
  assert.equal(bloodPressure({ systolic: null, diastolic: null }), "-");
});

test("the board puts overdue patients first, then the soonest due", () => {
  const sorted = sortBoard([
    stay({ id: "later", nextObservationDue: "2026-12-10T11:00:00.000Z" }),
    stay({ id: "late", observationOverdue: true, nextObservationDue: "2026-12-10T10:15:00.000Z" }),
    stay({ id: "soon", nextObservationDue: "2026-12-10T10:30:00.000Z" }),
  ]);
  assert.deepEqual(sorted.map((s) => s.id), ["late", "soon", "later"]);
});
