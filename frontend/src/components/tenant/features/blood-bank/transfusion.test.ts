import test from "node:test";
import assert from "node:assert/strict";
import {
  observationSchema,
  transfusionStartSchema,
  transfusionStopSchema,
} from "./transfusion.validation.ts";
import {
  buildMonitoringRows,
  getTransfusionActions,
  parseTransfusionTab,
  toObservation,
  toObservationPayload,
  TRANSFUSION_PERMISSIONS,
} from "./transfusion.helpers.ts";

const allow = (...slugs: string[]) => (slug: string) => slugs.includes(slug);
const emptyObs = {
  temperature: "",
  pulse: "",
  bloodPressure: "",
  respiratoryRate: "",
  spo2: "",
  note: "",
  recordedAt: "",
};

test("start requires an issue and rejects a future start time", () => {
  assert.equal(
    transfusionStartSchema.safeParse({ issueId: "i1", startedAt: "", remarks: "" }).success,
    true,
  );
  assert.equal(
    transfusionStartSchema.safeParse({ issueId: "", startedAt: "", remarks: "" }).success,
    false,
  );
  assert.equal(
    transfusionStartSchema.safeParse({
      issueId: "i1",
      startedAt: "2999-01-01T10:00",
      remarks: "",
    }).success,
    false,
  );
  assert.equal(
    transfusionStartSchema.safeParse({
      issueId: "i1",
      startedAt: "2020-01-01T10:00",
      remarks: "",
    }).success,
    true,
  );
});

test("observation needs at least one reading or note", () => {
  assert.equal(observationSchema.safeParse(emptyObs).success, false);
  assert.equal(observationSchema.safeParse({ ...emptyObs, note: "calm" }).success, true);
  assert.equal(observationSchema.safeParse({ ...emptyObs, pulse: "72" }).success, true);
});

test("observation numeric fields must be non-negative numbers; BP is free text", () => {
  assert.equal(observationSchema.safeParse({ ...emptyObs, pulse: "abc" }).success, false);
  assert.equal(observationSchema.safeParse({ ...emptyObs, spo2: "-1" }).success, false);
  assert.equal(
    observationSchema.safeParse({ ...emptyObs, bloodPressure: "120/80" }).success,
    true,
  );
});

test("observation maps to a free-form object with numbers and no blanks", () => {
  assert.deepEqual(
    toObservation({
      ...emptyObs,
      temperature: " 37.2 ",
      pulse: "80",
      bloodPressure: "120/80",
      note: " ok ",
    }),
    { temperature: 37.2, pulse: 80, bloodPressure: "120/80", note: "ok" },
  );
  const payload = toObservationPayload({ ...emptyObs, pulse: "70", recordedAt: "2020-01-01T10:00" });
  assert.deepEqual(payload.observation, { pulse: 70 });
  assert.ok(typeof payload.recordedAt === "string" && payload.recordedAt.endsWith("Z"));
  assert.equal("recordedAt" in toObservationPayload({ ...emptyObs, pulse: "70" }), false);
});

test("stop needs a reason of 3+ characters", () => {
  assert.equal(transfusionStopSchema.safeParse({ reason: "ab" }).success, false);
  assert.equal(transfusionStopSchema.safeParse({ reason: "   " }).success, false);
  assert.equal(transfusionStopSchema.safeParse({ reason: "Patient request" }).success, true);
});

test("action matrix by status and permission", () => {
  const all = allow(TRANSFUSION_PERMISSIONS.update, TRANSFUSION_PERMISSIONS.reactionCreate);
  assert.deepEqual(getTransfusionActions("STARTED", all), [
    "view",
    "observe",
    "complete",
    "stop",
    "reportReaction",
  ]);
  for (const status of ["COMPLETED", "STOPPED", "REACTION"]) {
    assert.deepEqual(getTransfusionActions(status, all), ["view", "reportReaction"]);
  }
  assert.deepEqual(getTransfusionActions("STARTED", allow()), ["view"]);
  assert.deepEqual(
    getTransfusionActions("STARTED", allow(TRANSFUSION_PERMISSIONS.update)),
    ["view", "observe", "complete", "stop"],
  );
});

test("monitoring rows are ordered, labelled and keep unknown keys", () => {
  const rows = buildMonitoringRows([
    { pulse: 90, recordedAt: "2026-01-01T11:00:00Z", recordedByUserId: "u" },
    { temperature: 37, custom: "x", note: "n", recordedAt: "2026-01-01T10:00:00Z" },
  ]);
  assert.equal(rows[0].recordedAt, "2026-01-01T10:00:00Z");
  assert.deepEqual(rows[0].readings, [
    { label: "Temperature", value: "37 °C" },
    { label: "custom", value: "x" },
  ]);
  assert.equal(rows[0].note, "n");
  assert.deepEqual(rows[1].readings, [{ label: "Pulse", value: "90 /min" }]);
});

test("tab parsing defaults to transfusions", () => {
  assert.equal(parseTransfusionTab("reactions"), "reactions");
  assert.equal(parseTransfusionTab("nope"), "transfusions");
  assert.equal(parseTransfusionTab(null), "transfusions");
});
