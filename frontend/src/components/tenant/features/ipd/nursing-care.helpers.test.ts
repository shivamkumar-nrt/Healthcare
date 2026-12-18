import assert from "node:assert/strict";
import test from "node:test";
import type { WorklistRow } from "../../../../services/ipd-nursing.service.ts";
import { attentionItems, describeBalance, formatBalance, isNewsUrgent, vitalsDueLabel } from "./nursing-care.helpers.ts";

const NOW = Date.parse("2026-10-07T10:00:00.000Z");
const at = (minutes: number) => new Date(NOW + minutes * 60000).toISOString();

const row = (overrides: Partial<WorklistRow> = {}): WorklistRow => ({
  admissionId: "a",
  patientName: "P",
  patientUhid: null,
  ward: "W",
  bedNumber: "B1",
  newsScore: 0,
  newsBand: "Low",
  lastVitalsAt: at(-60),
  vitalsDueAt: at(180),
  vitalsStatus: "ok",
  vitalsEveryMinutes: null,
  overdueDoses: 0,
  dueSoonDoses: 0,
  unacknowledgedAlerts: 0,
  handoverPending: false,
  carePlansOverdue: 0,
  ...overrides,
});

test("only Medium and High scores are urgent", () => {
  assert.equal(isNewsUrgent("High"), true);
  assert.equal(isNewsUrgent("Medium"), true);
  assert.equal(isNewsUrgent("Low-medium"), false);
  assert.equal(isNewsUrgent(null), false);
});

test("balances read with a sign", () => {
  assert.equal(formatBalance(300), "+300 ml");
  assert.equal(formatBalance(-150), "-150 ml");
  assert.equal(formatBalance(0), "0 ml");
  assert.equal(describeBalance({ intakeMl: 500, outputMl: 200, balanceMl: 300 }), "In 500 ml · Out 200 ml · +300 ml");
});

test("vitals due labels say how late or soon", () => {
  assert.equal(vitalsDueLabel(row({ vitalsStatus: "none", vitalsDueAt: null }), NOW), "No vitals yet");
  assert.equal(vitalsDueLabel(row({ vitalsStatus: "overdue", vitalsDueAt: at(-20) }), NOW), "Vitals overdue by 20 min");
  assert.equal(vitalsDueLabel(row({ vitalsStatus: "due-soon", vitalsDueAt: at(35) }), NOW), "Vitals due in 35 min");
  assert.equal(vitalsDueLabel(row({ vitalsStatus: "ok", vitalsDueAt: at(190) }), NOW), "Vitals due in 3 h 10 min");
});

test("a calm patient has nothing needing attention", () => {
  assert.deepEqual(attentionItems(row(), NOW), []);
});

test("attention items are listed most urgent first", () => {
  const items = attentionItems(
    row({
      unacknowledgedAlerts: 2,
      overdueDoses: 1,
      vitalsStatus: "overdue",
      vitalsDueAt: at(-10),
      dueSoonDoses: 3,
      handoverPending: true,
      carePlansOverdue: 1,
    }),
    NOW,
  );
  assert.deepEqual(
    items.map((i) => i.label),
    [
      "2 urgent notes to acknowledge",
      "1 dose overdue",
      "Vitals overdue by 10 min",
      "3 doses due within the hour",
      "Handover to acknowledge",
      "1 care plan review overdue",
    ],
  );
  assert.deepEqual(items.map((i) => i.tone), ["red", "red", "red", "amber", "amber", "gray"]);
});
