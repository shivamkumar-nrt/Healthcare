import assert from "node:assert/strict";
import test from "node:test";
import type { IpdOrder, OrderSafety } from "../../../../services/ipd-orders.service.ts";
import { blockingAlerts, doseTiming, groupOrders, orderSummary, timingLabel } from "./ipd-orders.helpers.ts";

const NOW = Date.parse("2026-10-07T10:00:00.000Z");
const at = (minutes: number) => new Date(NOW + minutes * 60000).toISOString();

test("a dose is overdue once its time has passed, due within the hour, otherwise upcoming", () => {
  assert.equal(doseTiming(at(-1), NOW), "overdue");
  assert.equal(doseTiming(at(0), NOW), "due");
  assert.equal(doseTiming(at(60), NOW), "due");
  assert.equal(doseTiming(at(61), NOW), "upcoming");
});

test("timing reads naturally in both directions", () => {
  assert.equal(timingLabel(at(-15), NOW), "15 min late");
  assert.equal(timingLabel(at(-120), NOW), "2 h late");
  assert.equal(timingLabel(at(40), NOW), "in 40 min");
  assert.equal(timingLabel(at(190), NOW), "in 3 h 10 min");
});

const order = (overrides: Partial<IpdOrder>): IpdOrder => ({
  id: "o",
  admissionId: "a",
  orderType: "Medication",
  status: "Active",
  priority: "Routine",
  orderedByName: "Dr A",
  orderedAt: at(0),
  startAt: at(0),
  stopAt: null,
  instruction: null,
  medication: null,
  doses: null,
  lab: null,
  statusHistory: [],
  ...overrides,
});

test("an order is summarised in one line", () => {
  const medication = {
    medicineId: "m",
    medicineName: "Paracetamol",
    genericName: null,
    doseAmount: 650,
    doseUnit: "mg",
    route: "Oral",
    frequency: "BD" as const,
    frequencyLabel: "Twice a day",
    durationDays: 3,
    isPrn: false,
    prnIndication: null,
    indication: null,
    instructions: null,
    isHighAlert: false,
    overrideReason: null,
  };
  assert.equal(orderSummary(order({ medication })), "650 mg · Oral · BD · 3 days");
  assert.equal(
    orderSummary(order({ medication: { ...medication, frequency: "PRN", isPrn: true, durationDays: null } })),
    "650 mg · Oral · PRN",
  );
  assert.equal(orderSummary(order({ orderType: "Diet", instruction: "Soft diet" })), "Soft diet");
});

test("current orders come before finished ones, newest first", () => {
  const grouped = groupOrders([
    order({ id: "old-active", orderedAt: at(-60) }),
    order({ id: "stopped", status: "Stopped", orderedAt: at(-10) }),
    order({ id: "held", status: "Held", orderedAt: at(-5) }),
    order({ id: "done", status: "Completed", orderedAt: at(-90) }),
  ]);
  assert.deepEqual(grouped.current.map((o) => o.id), ["held", "old-active"]);
  assert.deepEqual(grouped.past.map((o) => o.id), ["stopped", "done"]);
});

test("allergies, duplicates and major interactions block; minor ones do not", () => {
  const safety: OrderSafety = {
    patientAllergies: ["Penicillin"],
    allergies: [{ allergy: "Penicillin", reason: "class" }],
    interactions: [
      { severity: "Major", effect: "Bleeding", advice: null, withMedicine: "Aspirin" },
      { severity: "Moderate", effect: "Drowsiness", advice: null, withMedicine: "Cetirizine" },
    ],
    duplicates: [{ orderId: "o1", medicineName: "Mox 250" }],
    isHighAlert: false,
    requiresOverride: true,
  };
  assert.deepEqual(blockingAlerts(safety), [
    "Patient is allergic to Penicillin",
    "Already ordered: Mox 250",
    "Major interaction with Aspirin: Bleeding",
  ]);
});
