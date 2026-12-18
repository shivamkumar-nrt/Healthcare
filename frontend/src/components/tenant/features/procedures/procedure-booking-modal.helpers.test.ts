import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  buildSittingPriceLines,
  describeSlotProblem,
  formatRupees,
  isDraftDirty,
  isSittingMove,
  isSittingSlotSelectable,
  isSittingTimeLocked,
  addSittingService,
  canEditSittingServices,
  removeSittingService,
  toSittingServiceInput,
} from "./procedure-booking-modal.helpers.ts";

/**
 * The procedure calendar's popup shows a sitting the way the OPD appointment
 * popup does: the start time from a list of the room's free slots, the end
 * derived from the length, the procedure as priced chips with a total, and
 * Save off until something changes.
 */

describe("the sitting's price chips", () => {
  test("the procedure at its catalogue price, the extras, and a total", () => {
    const { lines, total } = buildSittingPriceLines({
      procedureId: "proc-1",
      procedureName: "Facial Procedure",
      procedureBaseCost: 12000,
      procedureCalendarColor: "#f59e0b",
      totalCost: 14160,
      additionalServices: [
        { name: "Chemical Peel", procedureCatalogId: "proc-2", quantity: 2, amount: 3000 },
        { name: "Serum", quantity: 1, amount: 500 },
        { name: "  ", quantity: 1, amount: 99 },
      ],
    });

    assert.deepEqual(
      lines.map((line) => [line.name, line.quantity, line.amount, line.kind]),
      [
        ["Facial Procedure", 1, 12000, "Procedure"],
        ["Chemical Peel", 2, 3000, "Procedure"],
        ["Serum", 1, 500, "Other service"],
      ],
    );
    assert.equal(lines[0].color, "#f59e0b");
    assert.equal(total, 15500);
  });

  test("falls back to the sitting's fee when the catalogue price is missing", () => {
    const { lines, total } = buildSittingPriceLines({
      procedureName: "Facial Procedure",
      totalCost: 12000,
    });
    assert.equal(lines.length, 1);
    assert.equal(total, 12000);
  });

  test("rupees in Indian grouping", () => {
    assert.equal(formatRupees(112000), "₹1,12,000");
    assert.equal(formatRupees(0), "₹0");
  });
});

describe("moving a sitting", () => {
  const saved = {
    scheduledDate: "2026-10-16",
    scheduledTime: "11:30",
    roomId: "room-1",
    doctorId: "ther-1",
  };

  test("a move is any change of day, time, room or therapist", () => {
    assert.equal(isSittingMove(saved, saved), false);
    assert.equal(isSittingMove({ ...saved, roomId: "room-2" }, saved), true);
    assert.equal(isSittingMove({ ...saved, scheduledTime: "11:45" }, saved), true);
  });

  test("left where it is, it can always be saved", () => {
    assert.equal(
      isSittingSlotSelectable({ isMove: false, staffId: "ravi", time: "11:30", freeTimes: [] }),
      true,
    );
  });

  test("moved, it must land on one of its person's free times", () => {
    const base = { isMove: true, staffId: "ravi", time: "11:45" };
    assert.equal(isSittingSlotSelectable({ ...base, freeTimes: ["11:45"] }), true);
    assert.equal(isSittingSlotSelectable({ ...base, freeTimes: ["12:00"] }), false);
    // Still loading: not yet.
    assert.equal(isSittingSlotSelectable({ ...base, freeTimes: null }), false);
  });

  test("with nobody to ask, the server's check decides", () => {
    assert.equal(
      isSittingSlotSelectable({ isMove: true, staffId: "", time: "11:45", freeTimes: [] }),
      true,
    );
  });

  test("the note says what is wrong", () => {
    assert.match(describeSlotProblem(null), /Checking/);
    assert.match(describeSlotProblem([]), /no free time/);
    assert.match(describeSlotProblem(["12:00"]), /not free/);
  });

  test("a sitting under way or finished cannot be moved", () => {
    for (const status of ["Engaged", "Checked Out", "Cancelled", "Not Available"]) {
      assert.equal(isSittingTimeLocked(status), true, status);
    }
    assert.equal(isSittingTimeLocked("Scheduled"), false);
    assert.equal(isSittingTimeLocked("Pre-Op"), false);
  });

  test("Save stays off until something changes", () => {
    const draft = { ...saved, plannedEquipment: [] as string[] };
    assert.equal(isDraftDirty(draft, { ...draft }), false);
    assert.equal(isDraftDirty({ ...draft, plannedEquipment: ["x"] }, draft), true);
  });
});

describe("the popup's source keeps to the appointment popup's pattern", () => {
  const MODAL = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureBookingModal.tsx"),
    "utf8",
  );

  test("no native time input — the shared slot select instead", () => {
    assert.doesNotMatch(MODAL, /type="time"/);
    assert.match(MODAL, /from "@\/components\/tenant\/features\/schedule\/SlotTimeSelect"/);
    assert.match(MODAL, /<SlotTimeSelect[\s\S]*?slots=\{slotTimes \?\? \[\]\}/);
    assert.match(MODAL, /<SlotEndTime/);
  });

  test("the slots come from the people's availability, excluding this sitting", () => {
    assert.match(MODAL, /procedureRoomsService\s*\.getStaffAvailability\(\{/);
    assert.match(MODAL, /excludeScheduledCaseId: item\.id/);
    assert.match(MODAL, /excludeAppointmentId: consultationAppointmentId/);
    // The consultant (or performer), day and therapist are what it depends on.
    assert.match(
      MODAL,
      /const roomSlotKey = `\$\{slotStaffId\}\|\$\{draft\.scheduledDate\}\|\$\{draft\.doctorId\}`/,
    );
    // Rooms are no longer booked here.
    assert.doesNotMatch(MODAL, /<Row label="Room">/);
  });

  test("Save is disabled until dirty and while the slot is not free", () => {
    assert.match(MODAL, /disabled=\{saving \|\| !isDirty \|\| !isSlotSelectable\}/);
  });

  test("the server's refusal is shown inline as well as toasted", () => {
    assert.match(MODAL, /setSaveError\(message\);\s*toast\.error\(message\);/);
    assert.match(MODAL, /role="alert"/);
  });

  test("the procedure is listed as priced chips with a total", () => {
    assert.match(MODAL, /<Row label="Procedure" wide>/);
    assert.match(MODAL, /Total \{formatRupees\(priceLines\.total\)\}/);
  });

  test("every field it had is still there", () => {
    for (const label of [
      "Patient",
      "Date & Time",
      "Status",
      "Practitioner",
      "Therapist",
      "Procedure",
      "Consent",
      "Anaesthesia",
      "Equipment",
      "Record",
      "Instructions",
    ]) {
      assert.match(MODAL, new RegExp(`<Row label="${label}"`), label);
    }
  });
});

describe("a package sitting in the popup (16-10-2026)", () => {
  test("lists the procedure at nothing, not at the catalogue price", () => {
    const { lines, total } = buildSittingPriceLines({
      procedureName: "Chemical Peel",
      procedureBaseCost: 1500,
      totalCost: 0,
      includedInPackage: true,
      additionalServices: [],
    });
    assert.equal(lines[0].name, "Chemical Peel (in package)");
    assert.equal(lines[0].amount, 0);
    assert.equal(total, 0);
  });
});

// The sitting's services from the calendar popup (02-11-2026): added with +
// and taken off with − while it is still Scheduled.
describe("editing a sitting's services", () => {
  const peel = {
    procedureCatalogId: "peel-1",
    name: "Peel",
    quantity: 1,
    unitPrice: 1500,
  };

  test("only while it is Scheduled", () => {
    assert.equal(canEditSittingServices("Scheduled"), true);
    for (const status of ["Pre-Op", "Engaged", "Checked Out", "Cancelled"]) {
      assert.equal(canEditSittingServices(status), false, status);
    }
  });

  test("adds a picked service at its price and removes one by position", () => {
    const added = addSittingService([peel], {
      kind: "service",
      id: "svc-1",
      name: "Dressing",
      price: 300,
    });
    assert.deepEqual(added[1], {
      procedureCatalogId: null,
      name: "Dressing",
      quantity: 1,
      unitPrice: 300,
    });
    assert.deepEqual(
      addSittingService([], { kind: "procedure", id: "peel-1", name: "Peel", price: 1500 }),
      [peel],
    );
    assert.deepEqual(removeSittingService(added, 0), [added[1]]);
  });

  test("sends catalogue lines by id and hand lines by name", () => {
    assert.deepEqual(
      toSittingServiceInput([
        peel,
        { procedureCatalogId: null, name: "Dressing", quantity: 1, unitPrice: 300 },
      ]),
      [
        { procedureCatalogId: "peel-1", quantity: 1, unitPrice: 1500 },
        { name: "Dressing", quantity: 1, unitPrice: 300 },
      ],
    );
  });
});
