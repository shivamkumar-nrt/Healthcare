import assert from "node:assert/strict";
import test from "node:test";
import {
  createSequentially,
  findDuplicateRowIndexes,
  isAdmissibleLocation,
  lastBedNumber,
  nextBedNumber,
  nextFreeBedNumber,
  summarizeBatch,
  WARDLESS_BED_TAG,
  WARDLESS_ROOM_BED_NOTE,
} from "./hospital-infrastructure.helpers.ts";

test("nextBedNumber continues numeric and letter sequences", () => {
  assert.equal(nextBedNumber("B3"), "B4");
  assert.equal(nextBedNumber("101"), "102");
  assert.equal(nextBedNumber("ICU-09"), "ICU-10");
  assert.equal(nextBedNumber("Bed 9"), "Bed 10");
  assert.equal(nextBedNumber("101-A"), "101-B");
  assert.equal(nextBedNumber("12A"), "12B");
  assert.equal(nextBedNumber("A"), "B");
  assert.equal(nextBedNumber("Window"), "");
  assert.equal(nextBedNumber("  B1 "), "B2");
  assert.equal(nextBedNumber("Z"), "");
  assert.equal(nextBedNumber(""), "");
});

test("nextFreeBedNumber skips numbers already used in the room", () => {
  assert.equal(nextFreeBedNumber("B1", ["B2", "b3"]), "B4");
  assert.equal(nextFreeBedNumber("B1", []), "B2");
  assert.equal(nextFreeBedNumber("Window", ["B1"]), "");
});

test("lastBedNumber compares embedded numbers naturally", () => {
  assert.equal(lastBedNumber(["B2", "B10", "B9"]), "B10");
  assert.equal(lastBedNumber([]), "");
});

test("createSequentially saves rows in order and keeps going after a failure", async () => {
  const calls: string[] = [];
  const result = await createSequentially(["A", "B", "C"], async (item) => {
    calls.push(item);
    if (item === "B") throw new Error("A floor with this number already exists for the building.");
  });

  assert.deepEqual(calls, ["A", "B", "C"]);
  assert.equal(result.createdCount, 2);
  assert.deepEqual(result.failures, [
    { index: 1, message: "A floor with this number already exists for the building." },
  ]);
});

test("createSequentially reports a generic message for non-Error rejections", async () => {
  const result = await createSequentially([1], async () => {
    throw "boom";
  });
  assert.deepEqual(result.failures, [{ index: 0, message: "Failed to save" }]);
});

test("findDuplicateRowIndexes flags repeats case-insensitively and ignores blanks", () => {
  const rows = [
    { buildingId: "b1", floorNumber: "1" },
    { buildingId: "b1", floorNumber: "2" },
    { buildingId: "B1", floorNumber: "1" },
    { buildingId: "b2", floorNumber: "1" },
    { buildingId: "b1", floorNumber: "" },
    { buildingId: "b1", floorNumber: "" },
  ];
  assert.deepEqual(
    findDuplicateRowIndexes(rows, (row) => `${row.buildingId}|${row.floorNumber}`),
    [2],
  );
});

test("summarizeBatch describes full, partial and failed batches", () => {
  assert.equal(summarizeBatch({ createdCount: 3, failures: [] }, "floor", "floors"), "3 floors created");
  assert.equal(summarizeBatch({ createdCount: 1, failures: [] }, "floor", "floors"), "1 floor created");
  assert.equal(
    summarizeBatch({ createdCount: 2, failures: [{ index: 2, message: "x" }] }, "ward", "wards"),
    "2 wards created, 1 row needs attention",
  );
  assert.equal(
    summarizeBatch({ createdCount: 0, failures: [{ index: 0, message: "x" }, { index: 1, message: "y" }] }, "ward", "wards"),
    "No wards created — 2 rows need attention",
  );
});

test("only a bed in a ward room is offered for IPD admission", () => {
  assert.equal(isAdmissibleLocation({ wardId: "ward-1" }), true);
  assert.equal(isAdmissibleLocation({ wardId: null }), false);
  assert.equal(isAdmissibleLocation({}), false);
  // The note has to tell the user how to make the bed admissible.
  assert.match(WARDLESS_ROOM_BED_NOTE, /not offered for IPD admission/);
  assert.match(WARDLESS_ROOM_BED_NOTE, /put it in a ward/);
  assert.match(WARDLESS_BED_TAG, /not for admission/);
});
