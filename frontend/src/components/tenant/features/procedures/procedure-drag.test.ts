import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  describeProcedureMove,
  isProcedureMovable,
  isSameProcedureSlot,
  canMoveToStaffLane,
  PROCEDURE_DRAG_MIME,
  readRoomId,
} from "./procedure-drag.helpers.ts";

const DIR = path.join(
  process.cwd(),
  "src/components/tenant/features/procedures",
);

function readSource(file: string) {
  return readFileSync(path.join(DIR, file), "utf8");
}

/*
 * Dragging a sitting onto another room or time, the way the OPD calendar lets a
 * booking be dragged between doctor columns. The rules a `dragover` answers on
 * every mouse move are pinned here, where a wrong one is visible — in the
 * handler it would silently file a patient in the wrong theatre.
 */
describe("procedure drag rules", () => {
  test("refuses to move a sitting that already happened or was called off", () => {
    // The backend refuses both in `rescheduleScheduledCase`; a card that
    // cannot be dropped must not offer the drag.
    assert.equal(isProcedureMovable({ status: "Checked Out" }), false);
    assert.equal(isProcedureMovable({ status: "Cancelled" }), false);
    assert.equal(isProcedureMovable({ status: "Not Available" }), false);
  });

  test("allows every status still ahead of the clinic", () => {
    for (const status of ["Scheduled", "Pre-Op", "Engaged"]) {
      assert.equal(isProcedureMovable({ status }), true, status);
    }
  });

  test("treats a drop back on the same slot as no change", () => {
    const item = {
      roomId: "room-1",
      scheduledDate: "2026-09-11",
      scheduledTime: "15:30",
    };
    assert.equal(
      isSameProcedureSlot(item, {
        roomId: "room-1",
        dateKey: "2026-09-11",
        startTime: "15:30",
      }),
      true,
    );
  });

  test("ignores the seconds the API sends, which no slot ever carries", () => {
    // `15:30:00` and `15:30` are the same slot; comparing them raw would make
    // every drop look like a change and spend a request on it.
    assert.equal(
      isSameProcedureSlot(
        {
          roomId: "room-1",
          scheduledDate: "2026-09-11",
          scheduledTime: "15:30:00",
        },
        { roomId: "room-1", dateKey: "2026-09-11", startTime: "15:30" },
      ),
      true,
    );
  });

  test("sees a changed room, date or time as a real move", () => {
    const item = {
      roomId: "room-1",
      scheduledDate: "2026-09-11",
      scheduledTime: "15:30",
    };
    const target = {
      roomId: "room-1",
      dateKey: "2026-09-11",
      startTime: "15:30",
    };

    assert.equal(
      isSameProcedureSlot(item, { ...target, roomId: "room-2" }),
      false,
    );
    assert.equal(
      isSameProcedureSlot(item, { ...target, dateKey: "2026-09-12" }),
      false,
    );
    assert.equal(
      isSameProcedureSlot(item, { ...target, startTime: "16:00" }),
      false,
    );
  });

  test("reads an unassigned room as null however the API spelled it", () => {
    // The generated types turn the nullable column into `Record<string, never>`,
    // so a blank arrives as `{}`, `null`, `undefined` or "" depending on path.
    for (const value of [null, undefined, "", "   ", {}]) {
      assert.equal(readRoomId(value), null);
    }
    assert.equal(readRoomId("room-1"), "room-1");
  });

  test("moving into the unassigned lane counts as a room change", () => {
    assert.equal(
      isSameProcedureSlot(
        {
          roomId: "room-1",
          scheduledDate: "2026-09-11",
          scheduledTime: "15:30",
        },
        { roomId: null, dateKey: "2026-09-11", startTime: "15:30" },
      ),
      false,
    );
    // ...and a sitting already unassigned, dropped back there, is not.
    assert.equal(
      isSameProcedureSlot(
        { roomId: {}, scheduledDate: "2026-09-11", scheduledTime: "15:30" },
        { roomId: null, dateKey: "2026-09-11", startTime: "15:30" },
      ),
      true,
    );
  });

  test("names the room only when the room actually changed", () => {
    assert.equal(
      describeProcedureMove({
        patientName: "Prashant Manker",
        roomLabel: "Peel Room",
        timeLabel: "11:00",
        movedRoom: true,
      }),
      "Prashant Manker moved to Peel Room, 11:00",
    );
    assert.equal(
      describeProcedureMove({
        patientName: "Prashant Manker",
        roomLabel: "Laser Room 1",
        timeLabel: "16:00",
        movedRoom: false,
      }),
      "Prashant Manker moved to 16:00",
    );
  });

  test("carries its own mime, so stray dragged text cannot land on a slot", () => {
    assert.equal(PROCEDURE_DRAG_MIME, "application/x-klinivate-procedure");
    assert.notEqual(PROCEDURE_DRAG_MIME, "application/x-klinivate-appointment");
  });
});

describe("procedure drag wiring", () => {
  test("the move goes through the reschedule endpoint, not the full-replace PUT", () => {
    // `updateScheduledCase` is a PUT that nulls whatever it is not given, so a
    // drag sending four fields would wipe the anaesthesia and instructions.
    const page = readSource("ScheduledProceduresPage.tsx");
    assert.match(page, /rescheduleScheduledCase\(/);
    assert.doesNotMatch(
      page.slice(
        page.indexOf("handleMoveProcedure"),
        page.indexOf("handleMoveProcedure") + 2000,
      ),
      /updateScheduledCase\(/,
    );
  });

  test("a drop that changes nothing never reaches the API", () => {
    const page = readSource("ScheduledProceduresPage.tsx");
    const handler = page.slice(page.indexOf("handleMoveProcedure"));
    const guard = handler.indexOf("isSameProcedureSlot");
    const call = handler.indexOf("rescheduleScheduledCase");
    assert.ok(guard > -1 && call > -1 && guard < call);
  });

  test("the card refuses to drag what the server refuses to move", () => {
    const calendar = readSource("ProcedureScheduleCalendar.tsx");
    assert.match(calendar, /draggable=\{canDragCase\(item\)\}/);
    assert.match(calendar, /isProcedureMovable\(item\)/);
  });

  test("the grid reuses the shared empty slot's drop props rather than its own", () => {
    // `CalendarEmptySlot` already carries the whole drop API; a second
    // implementation here would drift from the OPD calendar's.
    const calendar = readSource("ProcedureScheduleCalendar.tsx");
    assert.match(calendar, /canAcceptDrop=/);
    assert.match(calendar, /onDropBooking=/);
    assert.doesNotMatch(calendar, /onDragOver=/);
  });
});

describe("staff lanes (02-11-2026)", () => {
  const item = {
    id: "case-1",
    roomId: "room-1",
    doctorId: "ravi",
    consultantId: "asha",
    scheduledDate: "2026-11-03",
    scheduledTime: "10:00:00",
    status: "Scheduled",
  };

  test("a drop that leaves the room alone is the same slot when the time is", () => {
    assert.equal(
      isSameProcedureSlot(item, { dateKey: "2026-11-03", startTime: "10:00" }),
      true,
    );
    assert.equal(
      isSameProcedureSlot(item, { dateKey: "2026-11-03", startTime: "11:00" }),
      false,
    );
  });

  test("a sitting moves only within the columns of its own people", () => {
    assert.equal(canMoveToStaffLane(item, "ravi"), true);
    assert.equal(canMoveToStaffLane(item, "asha"), true);
    assert.equal(canMoveToStaffLane(item, "meena"), false);
    assert.equal(canMoveToStaffLane(item, null), true);
  });
});
