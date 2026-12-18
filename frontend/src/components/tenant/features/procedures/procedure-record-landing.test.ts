import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  hasPreviousSessions,
  landingStep,
} from "./procedure-record-landing.ts";

/**
 * Where the Procedure Record opens (04-11-2026).
 *
 * A first-time patient opened on "01 Previous Sessions" — an empty list — or,
 * from the calendar, straight on "03 Procedure Record" with nothing read first.
 * With no earlier sitting there is no history to read, so the consultation is
 * where the work starts.
 */

describe("landingStep", () => {
  test("no previous sitting opens on today's consultation", () => {
    assert.equal(landingStep("sessions", false), "consult");
  });

  test("a calendar sitting for a first-time patient also opens on the consultation", () => {
    assert.equal(landingStep("record", false), "consult");
  });

  test("with history, the usual landing step is kept", () => {
    assert.equal(landingStep("sessions", true), "sessions");
    assert.equal(landingStep("record", true), "record");
  });

  test("a deep link to a later step is not overridden", () => {
    assert.equal(landingStep("plan", false), "plan");
    assert.equal(landingStep("costs", false), "costs");
  });
});

describe("hasPreviousSessions", () => {
  test("an empty list has none", () => {
    assert.equal(hasPreviousSessions([], null), false);
  });

  test("today's open draft is not a previous sitting", () => {
    assert.equal(hasPreviousSessions([{ id: "d1" }], "d1"), false);
  });

  test("any other record is", () => {
    assert.equal(hasPreviousSessions([{ id: "d1" }, { id: "p1" }], "d1"), true);
    assert.equal(hasPreviousSessions([{ id: "p1" }], null), true);
  });
});

describe("the page uses it", () => {
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordPage.tsx"),
    "utf8",
  );

  test("both ways a patient is loaded pick the landing step", () => {
    assert.ok(
      (page.match(/landingStep\(/g) ?? []).length >= 2,
      "the deep link and the patient search must both choose the landing step",
    );
  });
});
