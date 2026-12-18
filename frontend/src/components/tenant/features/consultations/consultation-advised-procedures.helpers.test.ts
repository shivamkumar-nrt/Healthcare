import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import {
  addAdvisedProcedure,
  advisedProceduresFromDetail,
  formatPlannedDate,
  plannedDateSuggestions,
  resolvePlannedDate,
  setAdvisedDate,
  filterProcedureOptions,
  isAdvised,
  removeAdvisedProcedure,
  setAdvisedInstruction,
  toAdvisedProceduresPayload,
  toggleAdvisedProcedure,
  toLegacyProcedureFields,
} from "./consultation-advised-procedures.helpers.ts";

const PEEL = { id: "p-1", name: "Chemical Peel", code: "CP01", departmentName: "Dermatology" };
const PRP = { id: "p-2", name: "PRP", code: "PRP", departmentName: "Hair" };

describe("advised procedures on the consultation", () => {
  test("ticking adds a procedure, ticking again removes it", () => {
    let list = toggleAdvisedProcedure([], PEEL);
    list = toggleAdvisedProcedure(list, PRP);
    assert.deepEqual(
      list.map((item) => item.name),
      ["Chemical Peel", "PRP"],
    );
    assert.equal(isAdvised(list, PEEL), true);
    list = toggleAdvisedProcedure(list, PEEL);
    assert.deepEqual(
      list.map((item) => item.procedureId),
      ["p-2"],
    );
  });

  test("each procedure carries its own instruction", () => {
    let list = toggleAdvisedProcedure(toggleAdvisedProcedure([], PEEL), PRP);
    list = setAdvisedInstruction(list, 1, "3 sessions, 4 weeks apart");
    assert.equal(list[0].instruction, "");
    assert.equal(list[1].instruction, "3 sessions, 4 weeks apart");
    assert.deepEqual(removeAdvisedProcedure(list, 0).map((i) => i.name), ["PRP"]);
  });

  test("the request leaves blank instructions out and keeps the catalogue id", () => {
    const list = setAdvisedInstruction(
      toggleAdvisedProcedure(toggleAdvisedProcedure([], PEEL), PRP),
      0,
      "  Avoid sun 48h ",
    );
    assert.deepEqual(toAdvisedProceduresPayload(list), [
      { procedureId: "p-1", name: "Chemical Peel", instruction: "Avoid sun 48h" },
      { procedureId: "p-2", name: "PRP" },
    ]);
  });

  test("a record saved before the list existed comes back by name", () => {
    assert.deepEqual(
      advisedProceduresFromDetail({
        advisedProcedures: [],
        plannedProcedures: ["Chemical Peel", " "],
      }),
      [{ procedureId: null, name: "Chemical Peel", instruction: "", date: "" }],
    );
    assert.deepEqual(
      advisedProceduresFromDetail({
        advisedProcedures: [{ procedureId: "p-1", name: "Chemical Peel", instruction: null }],
        plannedProcedures: ["Something else"],
      }),
      [{ procedureId: "p-1", name: "Chemical Peel", instruction: "", date: "" }],
    );
    assert.deepEqual(advisedProceduresFromDetail(null), []);
  });

  test("the older pair is derived the way the server stores it", () => {
    const list = setAdvisedInstruction(
      toggleAdvisedProcedure(toggleAdvisedProcedure([], PEEL), PRP),
      0,
      "Avoid sun 48h",
    );
    assert.deepEqual(toLegacyProcedureFields(list), {
      plannedProcedures: ["Chemical Peel", "PRP"],
      procedureInstructions: "Chemical Peel — Avoid sun 48h",
    });
  });

  test("search matches name, code or department", () => {
    assert.deepEqual(filterProcedureOptions([PEEL, PRP], "hair"), [PRP]);
    assert.deepEqual(filterProcedureOptions([PEEL, PRP], "cp0"), [PEEL]);
    assert.equal(filterProcedureOptions([PEEL, PRP], "  ").length, 2);
  });
});

describe("the date column", () => {
  const BASE = "2026-10-06";

  test("words and numbers become a day counted from the consultation", () => {
    assert.equal(resolvePlannedDate("Today", BASE), "2026-10-06");
    assert.equal(resolvePlannedDate("tomorrow", BASE), "2026-10-07");
    assert.equal(resolvePlannedDate("Day After Tomorrow", BASE), "2026-10-08");
    assert.equal(resolvePlannedDate("After 3 Days", BASE), "2026-10-09");
    assert.equal(resolvePlannedDate("3", BASE), "2026-10-09");
    assert.equal(resolvePlannedDate("after 2 weeks", BASE), "2026-10-20");
    assert.equal(resolvePlannedDate("1 month", BASE), "2026-11-06");
    assert.equal(resolvePlannedDate("2026-12-01", BASE), "2026-12-01");
    assert.equal(resolvePlannedDate("8/10/26", BASE), "2026-10-08");
  });

  test("a month on from the 31st lands on the month's last day", () => {
    assert.equal(resolvePlannedDate("1 month", "2026-01-31"), "2026-02-28");
  });

  test("text that is not a day is refused, not guessed", () => {
    assert.equal(resolvePlannedDate("next visit", BASE), null);
    assert.equal(resolvePlannedDate("31/02/2026", BASE), null);
    assert.equal(resolvePlannedDate("", BASE), null);
  });

  test("a chosen day reads the way the pad shows it", () => {
    assert.equal(formatPlannedDate("2026-10-08"), "8th Oct 26");
    assert.equal(formatPlannedDate("2026-10-01"), "1st Oct 26");
    assert.equal(formatPlannedDate("2026-10-22"), "22nd Oct 26");
    assert.equal(formatPlannedDate("2026-10-11"), "11th Oct 26");
    assert.equal(formatPlannedDate(""), "");
  });

  test("suggestions follow what is typed", () => {
    assert.deepEqual(plannedDateSuggestions("").slice(0, 3), [
      "Today",
      "Tomorrow",
      "Day After Tomorrow",
    ]);
    assert.deepEqual(plannedDateSuggestions("3"), [
      "After 3 Days",
      "After 3 Weeks",
      "After 3 Months",
    ]);
    assert.deepEqual(plannedDateSuggestions("tom"), ["Tomorrow", "Day After Tomorrow"]);
  });

  test("the date travels in the request and the older pair", () => {
    let list = addAdvisedProcedure([], { id: "p-1", name: "Chemical Peel" });
    list = addAdvisedProcedure(list, { id: "p-1", name: "Chemical Peel" });
    assert.equal(list.length, 1, "a procedure is added once");
    list = setAdvisedDate(list, 0, "2026-10-08");
    assert.deepEqual(toAdvisedProceduresPayload(list), [
      { procedureId: "p-1", name: "Chemical Peel", date: "2026-10-08" },
    ]);
    assert.equal(
      toLegacyProcedureFields(list).procedureInstructions,
      "Chemical Peel (08 Oct 2026)",
    );
    assert.equal(setAdvisedDate(list, 0, "nope")[0].date, "");
  });
});

describe("the consultation screen advises, it does not schedule", () => {
  const page = readFileSync(
    join(import.meta.dirname, "StartConsultationPage.tsx"),
    "utf8",
  );

  test("the procedures section is the advised list, not the scheduling form", () => {
    assert.match(page, /<ConsultationAdvisedProcedures/);
    assert.doesNotMatch(page, /<ConsultationProcedurePanel/);
  });

  test("saving never syncs scheduled cases — that sync cancels any case it is not sent", () => {
    assert.doesNotMatch(page, /saveLinkedProcedures/);
    assert.doesNotMatch(page, /upsertAppointmentProcedures/);
    // Completing no longer demands a procedure date and time.
    assert.doesNotMatch(page, /getProceduresMissingSchedule/);
  });
});
