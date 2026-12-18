import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  boardByRoom,
  checklistProgress,
  fromLocalInput,
  itemsToSave,
  localDay,
  phaseEditable,
  roomInUse,
  toLocalInput,
  validCharge,
} from "./ot.helpers.ts";

const definition = {
  label: "Sign out",
  items: [
    { key: "a", label: "A" },
    { key: "b", label: "B" },
    { key: "c", label: "C" },
  ],
};

const room = (id: string, name: string) => ({ id, name, type: "OT", branchId: "b1" });
const kase = (id: string, roomId: string, start: string, status: "Scheduled" | "InProgress" | "Completed" | "Cancelled" = "Scheduled") =>
  ({ id, roomId, roomName: `Room ${roomId}`, scheduledStart: start, scheduledEnd: start, status }) as never;

describe("checklists", () => {
  it("counts ticked items and knows when it is complete", () => {
    assert.deepEqual(checklistProgress(definition, { a: true, b: false }), { done: 1, total: 3, complete: false });
    assert.equal(checklistProgress(definition, { a: true, b: true, c: true }).complete, true);
    assert.equal(checklistProgress(definition, undefined).done, 0);
  });

  it("sends every item, with the unticked ones as false", () => {
    assert.deepEqual(itemsToSave(definition, { b: true }), { a: false, b: true, c: false });
  });

  it("lets pre-op and sign-in be ticked before the case and time-out and sign-out during it", () => {
    assert.equal(phaseEditable("preOp", "Scheduled", undefined), true);
    assert.equal(phaseEditable("signIn", "InProgress", undefined), false);
    assert.equal(phaseEditable("timeOut", "InProgress", undefined), true);
    assert.equal(phaseEditable("signOut", "Scheduled", undefined), false);
  });

  it("locks a phase that is complete, and everything once the case is over", () => {
    const completed = { items: {}, completedByUserId: "u", completedAt: "2026-10-08T05:00:00.000Z" };
    assert.equal(phaseEditable("preOp", "Scheduled", completed), false);
    assert.equal(phaseEditable("timeOut", "Completed", undefined), false);
    assert.equal(phaseEditable("preOp", "Cancelled", undefined), false);
  });
});

describe("times", () => {
  it("round-trips a local input value through an instant", () => {
    const value = "2026-10-08T14:30";
    assert.equal(toLocalInput(fromLocalInput(value)), value);
  });

  it("names the local calendar day", () => {
    assert.equal(localDay(new Date(2026, 9, 8, 23, 59)), "2026-10-08");
    assert.equal(localDay(new Date(2026, 0, 3, 0, 1)), "2026-01-03");
  });
});

describe("the room board", () => {
  const rooms = [room("r1", "OT 1"), room("r2", "OT 2")];

  it("lists every theatre, with its cases in time order and cancelled ones last", () => {
    const columns = boardByRoom(rooms, [
      kase("late", "r1", "2026-10-08T10:00:00.000Z"),
      kase("cancelled", "r1", "2026-10-08T06:00:00.000Z", "Cancelled"),
      kase("early", "r1", "2026-10-08T07:00:00.000Z"),
    ]);
    assert.deepEqual(columns.map((c) => c.room.name), ["OT 1", "OT 2"]);
    assert.deepEqual(columns[0].cases.map((c) => c.id), ["early", "late", "cancelled"]);
    assert.deepEqual(columns[1].cases, []);
  });

  it("still shows a case whose theatre is not in the list", () => {
    const columns = boardByRoom(rooms, [kase("x", "gone", "2026-10-08T07:00:00.000Z")]);
    assert.equal(columns.length, 3);
    assert.equal(columns[2].cases[0].id, "x");
  });

  it("calls a theatre in use only while a case is in progress", () => {
    const [free, busy] = boardByRoom(rooms, [kase("a", "r2", "2026-10-08T07:00:00.000Z", "InProgress")]);
    assert.equal(roomInUse(free), false);
    assert.equal(roomInUse(busy), true);
  });
});

describe("a charge line", () => {
  const ok = { description: "Theatre charges", qty: "1", rate: "15000", gstPercent: "5" };
  it("accepts a normal line and an empty GST", () => {
    assert.equal(validCharge(ok), true);
    assert.equal(validCharge({ ...ok, gstPercent: "" }), true);
  });
  it("refuses a short description, zero quantity, a negative rate or GST over 100", () => {
    assert.equal(validCharge({ ...ok, description: "ab" }), false);
    assert.equal(validCharge({ ...ok, qty: "0" }), false);
    assert.equal(validCharge({ ...ok, rate: "-1" }), false);
    assert.equal(validCharge({ ...ok, gstPercent: "150" }), false);
    assert.equal(validCharge({ ...ok, rate: "abc" }), false);
  });
});
