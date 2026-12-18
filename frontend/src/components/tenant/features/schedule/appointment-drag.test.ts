import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  APPOINTMENT_DRAG_MIME,
  canMoveIntoSession,
  describeAppointmentMove,
  describeRefusedMove,
  isAppointmentMovable,
  isSameAppointmentSlot,
} from "./appointment-drag.helpers.ts";

/**
 * Dragging a booking onto an empty slot moves it there — another time, another
 * doctor, or both.
 *
 * The rules are tested here rather than by dragging in a browser because a
 * `dragover` handler answers them on every mouse move: a wrong answer either
 * refuses a legitimate drop silently or accepts one the server will reject, and
 * neither shows up as an error anywhere.
 */

const appointment = (overrides: Record<string, string> = {}) => ({
  id: "appt-1",
  doctorId: "doc-1",
  date: "2026-09-10",
  time: "09:30",
  status: "Scheduled",
  ...overrides,
});

describe("which bookings can be dragged", () => {
  for (const status of ["Scheduled", "Confirmed", "Waiting", "Engaged"]) {
    test(`a ${status} booking can be moved`, () => {
      assert.equal(isAppointmentMovable(appointment({ status })), true);
    });
  }

  for (const status of ["Cancelled", "Not Available", "Checked Out"]) {
    test(`a ${status} booking cannot be moved`, () => {
      /*
       * The popup already locks the date, time and doctor on these — a
       * cancelled visit is a record of something that did not happen and a
       * checked-out one is finished. A calendar that lets a drag do what its
       * own form refuses is a calendar disagreeing with itself.
       */
      assert.equal(isAppointmentMovable(appointment({ status })), false);
    });
  }
});

describe("dropping a booking back where it came from", () => {
  test("is recognised, so it costs neither a request nor a toast", () => {
    // The ordinary way to abandon a drag. It must not claim the day changed.
    assert.equal(
      isSameAppointmentSlot(appointment(), {
        doctorId: "doc-1",
        dateKey: "2026-09-10",
        startTime: "09:30",
      }),
      true,
    );
  });

  test("a different time is a move", () => {
    assert.equal(
      isSameAppointmentSlot(appointment(), {
        doctorId: "doc-1",
        dateKey: "2026-09-10",
        startTime: "10:00",
      }),
      false,
    );
  });

  test("a different doctor at the same time is a move", () => {
    assert.equal(
      isSameAppointmentSlot(appointment(), {
        doctorId: "doc-2",
        dateKey: "2026-09-10",
        startTime: "09:30",
      }),
      false,
    );
  });

  test("a different date is a move", () => {
    // The week view drops onto another day's column.
    assert.equal(
      isSameAppointmentSlot(appointment(), {
        doctorId: "doc-1",
        dateKey: "2026-09-11",
        startTime: "09:30",
      }),
      false,
    );
  });
});

describe("what the desk is told after a move", () => {
  test("a move between doctors names the doctor", () => {
    assert.equal(
      describeAppointmentMove({
        patientName: "abhisekh",
        doctorName: "Dr Richa Sharma",
        timeLabel: "6:15 PM",
        movedDoctor: true,
      }),
      "abhisekh moved to Dr Richa Sharma, 6:15 PM",
    );
  });

  test("a move within one doctor's column does not", () => {
    // Naming the doctor the card never left reads as a change that did not
    // happen.
    assert.equal(
      describeAppointmentMove({
        patientName: "abhisekh",
        doctorName: "Dr Richa Sharma",
        timeLabel: "6:15 PM",
        movedDoctor: false,
      }),
      "abhisekh moved to 6:15 PM",
    );
  });
});

describe("a booking keeps what kind of visit it is", () => {
  /*
   * The rule, in the clinic's own words: "OPD ka OPD me, procedure ka procedure
   * me."
   *
   * Mayank Sharma runs an OPD session on a Tuesday with 5-minute slots; Richa
   * Sharma runs a Procedure session the same hours with 15-minute ones, and NO
   * OPD session that day. Dropping an OPD booking on Richa's column was first
   * made to work by letting the booking ADOPT the session it landed in — which
   * was wrong twice over. It reclassified the visit, quietly, as a side effect
   * of a calendar gesture; and because the OPD screen shows OPD bookings, the
   * patient then disappeared off it entirely. The desk moved someone and
   * watched them vanish.
   *
   * A move changes the doctor and the time. It does not change what the visit
   * is for.
   */
  test("an OPD booking may not be dropped into a Procedure session", () => {
    assert.equal(
      canMoveIntoSession({ type: "OPD" }, { visitType: "Procedure" }),
      false,
    );
  });

  test("a Procedure booking may not be dropped into an OPD session", () => {
    // The same rule in the other direction, so neither side is special.
    assert.equal(
      canMoveIntoSession({ type: "Procedure" }, { visitType: "OPD" }),
      false,
    );
  });

  test("a booking moves freely between sessions of its own kind", () => {
    // Which is the whole point: another doctor, another time, same visit.
    assert.equal(canMoveIntoSession({ type: "OPD" }, { visitType: "OPD" }), true);
    assert.equal(
      canMoveIntoSession({ type: "Procedure" }, { visitType: "Procedure" }),
      true,
    );
  });

  test("a lane that cannot name its session does not block the drop", () => {
    /*
     * A doctor whose schedule this user cannot read gets a lane built from
     * bookings alone, with no session behind the cells. The drag has no opinion
     * to enforce there and the server still applies its own rules on arrival —
     * refusing here would take away a move that has always worked.
     */
    assert.equal(canMoveIntoSession({ type: "OPD" }, {}), true);
    assert.equal(canMoveIntoSession({ type: "OPD" }, { visitType: "" }), true);
    assert.equal(canMoveIntoSession({}, { visitType: "Procedure" }), true);
  });

  test("the refusal names both types, not just 'not allowed'", () => {
    assert.equal(
      describeRefusedMove({
        patientName: "Durgesh Nai",
        visitType: "OPD",
        targetVisitType: "Procedure",
      }),
      "Durgesh Nai is a OPD booking and cannot move into a Procedure slot",
    );
  });

  test("a successful move says nothing about visit types", () => {
    // Nothing to report: the type is exactly what it was.
    assert.equal(
      describeAppointmentMove({
        patientName: "Durgesh Nai",
        doctorName: "Richa Sharma",
        timeLabel: "9:30 AM",
        movedDoctor: true,
      }),
      "Durgesh Nai moved to Richa Sharma, 9:30 AM",
    );
  });
});

describe("how the calendar wires it up", () => {
  const dir = import.meta.dirname;
  const CALENDAR = fs.readFileSync(
    path.join(dir, "ScheduleCalendarPage.tsx"),
    "utf8",
  );
  const GRID = fs.readFileSync(
    path.join(dir, "../calendar/grid/CalendarGrid.tsx"),
    "utf8",
  );

  test("a drop reschedules through the same call the popup's Save uses", () => {
    // One operation with one set of server rules: a drop cannot put a booking
    // somewhere the form would have refused.
    assert.match(CALENDAR, /appointmentsService\.rescheduleAppointment\(appointmentId, \{/);
    assert.equal(
      (CALENDAR.match(/rescheduleAppointment\(/g) ?? []).length,
      2,
      "the drag and the popup are the only two callers",
    );
  });

  test("only a doctor's own column takes a drop", () => {
    /*
     * The week's all-doctor columns hold every doctor's bookings, so a drop on
     * one cannot answer "whose booking does this become".
     */
    assert.match(CALENDAR, /lane\.showsAllDoctors\s*\n?\s*\? null\s*\n?\s*: \{ doctorId: lane\.doctorId, dateKey: lane\.dateKey \}/);
  });

  test("a closed cell refuses a drop as it refuses a click", () => {
    // The API will not book a closed date, so accepting the gesture only leads
    // to a rejection the desk has to undo.
    assert.match(
      GRID,
      /const acceptsDrop =\s*\n?\s*Boolean\(onDropBooking\) && canAcceptDrop && !isUnavailable;/,
    );
  });

  test("the cell allows the drop rather than showing a no-drop cursor", () => {
    // Without `preventDefault` on dragover the browser treats the cell as a
    // non-target whatever the drop handler says.
    const dragOver = GRID.slice(GRID.indexOf("onDragOver="), GRID.indexOf("onDragLeave="));
    assert.match(dragOver, /event\.preventDefault\(\)/);
    assert.match(dragOver, /dropEffect = "move"/);
  });

  test("the dragged card is identified by a mime of our own", () => {
    // `text/plain` alone would let any dragged text land on a slot.
    assert.match(CALENDAR, new RegExp(`setData\\(${"APPOINTMENT_DRAG_MIME"}, appointment\\.id\\)`));
    assert.match(APPOINTMENT_DRAG_MIME, /^application\/x-/);
  });

  test("a finished booking is not draggable in the markup either", () => {
    assert.match(CALENDAR, /draggable=\{isAppointmentMovable\(appointment\)\}/);
  });

  test("a cell of the wrong session type refuses the drop as it happens", () => {
    /*
     * Shown while the card is in the air, not reported after it lands: an OPD
     * booking dragged across a Procedure column gets the "no drop" cursor
     * there. The `!draggingAppointment` arm keeps a lane with no readable
     * schedule behaving exactly as it always has.
     */
    assert.match(CALENDAR, /canMoveIntoSession\(draggingAppointment, \{/);
    assert.match(CALENDAR, /visitType: entry\.type,/);
  });

  test("the move itself never sends a visit type", () => {
    // Sending the target cell's type is what reclassified the booking and made
    // it vanish off the OPD screen. The booking keeps its own.
    const call = CALENDAR.slice(
      CALENDAR.indexOf("await appointmentsService.rescheduleAppointment("),
    ).slice(0, 600);
    assert.doesNotMatch(call, /visitType/);
  });

  test("a mismatched drop delivered anyway is refused, not performed", () => {
    assert.match(CALENDAR, /if \(!canMoveIntoSession\(appointment, target\)\) \{/);
    assert.match(CALENDAR, /describeRefusedMove\(\{/);
  });

  test("a booking cannot be moved twice by one drag", () => {
    /*
     * Observed against a real day while verifying this: a booking landed
     * correctly on the dropped-on cell and then moved again, unasked, to a
     * neighbouring slot. The drop handler closes over the render's
     * `draggingAppointmentId`, and clearing that state does not change the
     * closure — so a drop delivered twice before the next render moves the
     * booking twice.
     *
     * It has to be a ref: state would not be visible until the next render,
     * which is the window being closed. And it has to be released in a
     * `finally`, or a refused drop would leave the calendar stuck.
     */
    assert.match(
      CALENDAR,
      /const movingAppointmentIdRef = useRef<string \| null>\(null\);/,
    );
    assert.match(
      CALENDAR,
      /if \(movingAppointmentIdRef\.current\) \{[\s\S]{0,40}?return;/,
    );
    assert.match(
      CALENDAR,
      /\} finally \{[\s\S]{0,260}?movingAppointmentIdRef\.current = null;/,
    );
  });

  test("a drag never lands on a slot that has already passed", () => {
    // No booking goes into the past, moves included; the server refuses it.
    assert.doesNotMatch(CALENDAR, /allowElapsedSlot/);
  });
});
