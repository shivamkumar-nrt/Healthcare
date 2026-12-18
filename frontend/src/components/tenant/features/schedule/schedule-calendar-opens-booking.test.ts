import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * A booking opens itself once it is made.
 *
 * Reception books, and the next thing they do is check it — the room, the
 * services, the follow-up date. Before this they had to find the card they had
 * just created on a grid of forty slots.
 *
 * Two rules make that work, and the second is the one that was actually broken.
 */

const dir = import.meta.dirname;
const CALENDAR = fs.readFileSync(
  path.join(dir, "ScheduleCalendarPage.tsx"),
  "utf8",
);
const WIZARD = fs.readFileSync(
  path.join(dir, "..", "booking", "ReceptionBookingWizard.tsx"),
  "utf8",
);

describe("the calendar opens the booking it was just handed", () => {
  test("it waits for the row rather than trusting the result", () => {
    /*
     * The wizard returns a *visit* — ids, totals, a confirmation message. The
     * modal edits an `Appointment` as the calendar models it, which only exists
     * once the refetch lands. So the id is parked and claimed on arrival, the
     * same wait the `?appointmentId=` deep link already does.
     */
    assert.match(
      CALENDAR,
      /const \[pendingBookedAppointmentId, setPendingBookedAppointmentId\]/,
    );
    assert.match(CALENDAR, /setPendingBookedAppointmentId\(bookedAppointmentId\)/);
    assert.match(CALENDAR, /setPendingBookedAppointmentId\(null\);\s*\n\s*openBookedAppointment\(booked\)/);
  });

  test("it moves to the booked date first", () => {
    // The wizard books any date. Left on today, the refetch returns a day that
    // cannot contain the booking and the modal waits for a row that is never
    // coming.
    assert.match(CALENDAR, /const bookedDate = result\?\.consult\?\.appointmentDate;/);
    assert.match(CALENDAR, /setCurrentDate\(new Date\(year, month - 1, day\)\)/);
  });

  test("it takes the consult's own id, not a guess at the list", () => {
    // A visit can carry a consult and a procedure. The consult is the one this
    // calendar shows, so it is named rather than reached for by index.
    assert.match(
      CALENDAR,
      /result\?\.consult\?\.appointmentId \?\? result\?\.appointmentIds\?\.\[0\]/,
    );
  });

  test("the wait has no give-up branch", () => {
    /*
     * Deliberate, and worth pinning: clearing the pending id when the row is
     * not in the current list would race the refetch that is about to bring it
     * in, and drop the booking the desk is waiting to see.
     */
    const effect = CALENDAR.slice(
      CALENDAR.indexOf("if (!pendingBookedAppointmentId)"),
      CALENDAR.indexOf("}, [apiAppointments, pendingBookedAppointmentId]);"),
    );
    assert.ok(effect.length > 0, "the claim effect was not found");
    assert.equal(
      (effect.match(/setPendingBookedAppointmentId\(null\)/g) ?? []).length,
      1,
      "the id must be cleared only on the branch that actually opens the booking",
    );
  });
});

describe("closing the confirmation still counts as having booked", () => {
  /*
   * This was the real defect behind "nothing happens after I book".
   *
   * The visit is already booked by the time the WhatsApp preview is on screen —
   * that dialog is about the message, not the booking. But `onBooked` fired
   * only from the send path, so a booking that was closed rather than confirmed
   * never reached the host: the grid behind stayed stale and the new
   * appointment was invisible until someone reloaded. The booking was real the
   * whole time, which is the worst version of that bug.
   */
  test("dismissing the preview finishes the flow, as sending does", () => {
    assert.match(WIZARD, /const handleDismissConfirmation = useCallback\(/);
    assert.match(WIZARD, /onClose=\{handleDismissConfirmation\}/);
    // Not the bare state reset it used to be.
    assert.doesNotMatch(WIZARD, /onClose=\{\(\) => setVisitResult\(null\)\}/);
  });

  test("both paths hand the host the visit they booked", () => {
    for (const handler of [
      "handleDismissConfirmation",
      "handleSend",
    ]) {
      const body = WIZARD.slice(WIZARD.indexOf(`const ${handler} = useCallback(`));
      assert.match(
        body.slice(0, 900),
        /onBooked\?\.\(booked\)/,
        `${handler} must tell the host what was booked`,
      );
    }
  });

  test("the visit is captured before the reset clears it", () => {
    // `handleReset` wipes `visitResult`, so reading it afterwards hands the
    // host nothing and the modal never opens.
    const body = WIZARD.slice(
      WIZARD.indexOf("const handleDismissConfirmation = useCallback("),
    ).slice(0, 500);
    assert.ok(
      body.indexOf("const booked = visitResult;") <
        body.indexOf("handleReset()"),
      "the visit must be captured before the form is reset",
    );
  });
});
