import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import {
  getProcedurePatientPhone,
  PROCEDURE_STATUS_ACCENTS,
  PROCEDURE_STATUS_COLORS,
  PROCEDURE_STATUS_DOTS,
  PROCEDURE_STATUS_SEQUENCE,
  buildProcedureCalendarDoctorLanes,
  buildProcedureCalendarLanes,
} from "./procedure-calendar.helpers.ts";
import { describeLaneClosure } from "../schedule/calendar-closures.ts";

/**
 * The procedure calendar is being brought up to the OPD calendar's behaviour.
 *
 * These pin the parts that have landed. They are deliberately about *shared*
 * mechanism rather than markup: the whole point of the exercise is that the two
 * grids answer the same questions the same way, and a test that only checked
 * the procedure side would pass just as happily against a private reimplementation
 * that had quietly drifted.
 */

const dir = import.meta.dirname;
const CALENDAR = fs.readFileSync(
  path.join(dir, "ProcedureScheduleCalendar.tsx"),
  "utf8",
);
const PAGE = fs.readFileSync(
  path.join(dir, "ScheduledProceduresPage.tsx"),
  "utf8",
);
const HELPERS = fs.readFileSync(
  path.join(dir, "procedure-calendar.helpers.ts"),
  "utf8",
);
const BOOKING_MODAL = fs.readFileSync(
  path.join(dir, "ProcedureBookingModal.tsx"),
  "utf8",
);
const HOOK = fs.readFileSync(
  path.join(dir, "../calendar/useCalendarQuickStatus.tsx"),
  "utf8",
);
/*
 * The shared calendar body and its plumbing.
 *
 * The grid this screen draws is no longer its own markup: the frame, the
 * gutter, the empty cell, the now-line and the closure load all live beside the
 * toolbar shell, and both calendars render them. Where a rule used to be
 * asserted against this screen's source it is now asserted against the shared
 * one, which is the stronger claim — it holds for the appointments calendar too.
 */
const GRID = fs.readFileSync(
  path.join(dir, "../calendar/grid/CalendarGrid.tsx"),
  "utf8",
);
/*
 * The day's list beside the grid, which is now shared too.
 *
 * The panel was the last part of these two screens still written twice, and it
 * showed: one had a status you could change and the other a badge you could
 * only read, one washed the card in the status colour and the other tinted it
 * with a class, the rows carried different actions at different sizes. Rules
 * that used to be asserted against this screen's markup are asserted here
 * instead, which is the stronger claim — it holds for the appointments
 * calendar too.
 */
const SIDEBAR = fs.readFileSync(
  path.join(dir, "../calendar/sidebar/CalendarSidebar.tsx"),
  "utf8",
);
const SIDEBAR_STYLES = fs.readFileSync(
  path.join(dir, "../calendar/sidebar/calendar-sidebar.styles.ts"),
  "utf8",
);
const APPOINTMENTS_CALENDAR = fs.readFileSync(
  path.join(dir, "../schedule/ScheduleCalendarPage.tsx"),
  "utf8",
);
const CLOSURES = fs.readFileSync(
  path.join(dir, "../calendar/useCalendarClosures.ts"),
  "utf8",
);
const VIEWPORT = fs.readFileSync(
  path.join(dir, "../calendar/useCalendarViewport.ts"),
  "utf8",
);

const caseAt = (
  overrides: Record<string, unknown> = {},
): Parameters<typeof buildProcedureCalendarDoctorLanes>[0][number] =>
  ({
    id: "case-1",
    patientName: "A Patient",
    procedureName: "A Procedure",
    doctorName: "Dr Rao",
    doctorId: "doc-1",
    scheduledTime: "10:00",
    status: "Scheduled",
    ...overrides,
  }) as never;

describe("a lane knows whose column it is", () => {
  /**
   * Without this the grid cannot ask whether *this* column is shut, only
   * whether the whole branch is — which is why a doctor on approved leave was
   * drawn as an ordinary bookable column while the API refused every booking
   * into it.
   */
  test("doctor lanes carry the doctor id", () => {
    const [lane] = buildProcedureCalendarDoctorLanes([caseAt()]);
    assert.equal(lane.doctorId, "doc-1");
  });

  test("a doctor lane with no doctor is null, not undefined", () => {
    const [lane] = buildProcedureCalendarDoctorLanes([
      caseAt({ doctorId: "", doctorName: "" }),
    ]);
    assert.equal(lane.doctorId, null);
  });

  test("room lanes have no doctor, so only a holiday can close them", () => {
    const lanes = buildProcedureCalendarLanes(
      [caseAt({ roomId: "room-1", roomLabel: "OT 1" })],
      [{ id: "room-1", name: "OT 1" }],
    );
    for (const lane of lanes) {
      assert.equal(lane.doctorId, null);
    }
  });
});

describe("closures are decided by the same predicate as OPD", () => {
  const holidays = [
    {
      name: "Diwali",
      startDate: "2026-11-08",
      endDate: "2026-11-08",
      isActive: true,
      branchId: null,
    },
  ];
  const leaves = [
    {
      doctorId: "doc-1",
      startDate: "2026-09-02",
      endDate: "2026-09-04",
      leaveType: "Annual",
      status: "Approved",
    },
  ];

  test("a doctor's leave closes only their own column", () => {
    const onLeave = describeLaneClosure({
      holidays,
      leaves,
      dateKey: "2026-09-03",
      branchId: "branch-1",
      doctorId: "doc-1",
    });
    const colleague = describeLaneClosure({
      holidays,
      leaves,
      dateKey: "2026-09-03",
      branchId: "branch-1",
      doctorId: "doc-2",
    });

    assert.equal(onLeave?.kind, "leave");
    assert.equal(colleague, null);
  });

  test("a room column is untouched by a doctor's leave", () => {
    assert.equal(
      describeLaneClosure({
        holidays,
        leaves,
        dateKey: "2026-09-03",
        branchId: "branch-1",
        doctorId: null,
      }),
      null,
    );
  });

  test("a clinic holiday closes every column", () => {
    for (const doctorId of ["doc-1", "doc-2", null]) {
      assert.equal(
        describeLaneClosure({
          holidays,
          leaves,
          dateKey: "2026-11-08",
          branchId: "branch-1",
          doctorId,
        })?.kind,
        "holiday",
      );
    }
  });
});

describe("the calendar uses the shared closure and status machinery", () => {
  test("it reads doctor leaves, not only clinic holidays", () => {
    assert.match(CALENDAR, /useCalendarClosures\(/);
    assert.match(CLOSURES, /describeLaneClosure\(/);
    assert.match(CLOSURES, /schedulesService\.getScheduleLeaves/);
    assert.match(CLOSURES, /const laneClosures = useMemo/);
    // And there is one copy of that load now, rather than a matching pair that
    // had to be kept matching by hand.
    assert.doesNotMatch(CALENDAR, /schedulesService\.getScheduleLeaves/);
  });

  test("an empty slot is gated on its own column, not on the branch", () => {
    // Gating on the branch alone is what let a slot be offered in a column the
    // server would refuse.
    assert.match(CALENDAR, /const laneClosure = laneClosures\.get\(laneId\)/);
    assert.match(CALENDAR, /closure=\{laneClosure\}/);
    assert.match(GRID, /const isClosed = closure !== null;/);
  });

  test("status changes go through the shared hook, not a private copy", () => {
    assert.match(PAGE, /useCalendarQuickStatus</);
    assert.match(PAGE, /procedureWorkflowService\.updateScheduledCaseStatus/);
    assert.doesNotMatch(
      CALENDAR,
      /setTimeout\([\s\S]{0,80}updateScheduledCaseStatus/,
      "the undo window belongs to the shared hook",
    );
  });

  test("the undo window exists, and the change is applied only after it", () => {
    // The delay is the feature: it is what makes a mis-click recoverable.
    assert.match(HOOK, /Undo/);
    assert.match(HOOK, /statusProgress \$\{undoWindowMs\}ms linear forwards/);
    // Committed on success, never on click.
    const commitIndex = HOOK.indexOf("await commit(");
    const applyIndex = HOOK.indexOf("onCommitted(id, status)");
    assert.ok(commitIndex > 0 && applyIndex > commitIndex);
  });

  test("a repeat of the current status, or a second click, does nothing", () => {
    assert.match(HOOK, /if \(currentStatus === status \|\| pending\[id\]\) \{/);
  });
});

describe("the status vocabulary is shared, not duplicated per screen", () => {
  test("every status has a colour and a dot", () => {
    for (const status of PROCEDURE_STATUS_SEQUENCE) {
      assert.ok(PROCEDURE_STATUS_COLORS[status], `${status} has no colour`);
      assert.ok(PROCEDURE_STATUS_DOTS[status], `${status} has no dot`);
    }
  });

  test("the menu reads in the order the day runs, with the exits before the end", () => {
    assert.deepEqual(PROCEDURE_STATUS_SEQUENCE, [
      "Scheduled",
      "Pre-Op",
      "Engaged",
      "Cancelled",
      "Not Available",
      "Checked Out",
    ]);
  });

  test("the calendar no longer keeps its own copy of the colours", () => {
    assert.doesNotMatch(CALENDAR, /^const STATUS_COLORS/m);
    assert.doesNotMatch(CALENDAR, /^const STATUS_DOTS/m);
    assert.match(CALENDAR, /PROCEDURE_STATUS_COLORS/);
  });
});

describe("the status filter reaches both views", () => {
  test("the calendar offers it and the page owns it", () => {
    // The query behind both always honoured the filter; only the calendar's
    // control was missing, so the same day showed a different set depending on
    // which view you were in.
    assert.match(CALENDAR, /onStatusFilterChange/);
    assert.match(PAGE, /statusFilter=\{statusFilter\}/);
    assert.match(PAGE, /onStatusFilterChange=\{setStatusFilter\}/);
  });
});

describe("booking happens on the calendar, not away from it", () => {
  /**
   * The + used to navigate to `/procedures/schedule/new`, which threw away the
   * grid, the day being looked at, and the slot that had just been clicked.
   * Reception then re-entered all three into an empty form. The OPD calendar
   * has never worked that way: it opens the booking wizard in a dialog over the
   * calendar and returns to it.
   *
   * It is the *same* wizard, not a procedure-shaped copy of it — it already
   * books a consultation and/or a procedure in one visit, so reception gets one
   * flow rather than two that behave almost alike.
   */
  test("the + opens the wizard rather than leaving the page", () => {
    assert.match(PAGE, /<ReceptionBookingWizard/);
    assert.match(PAGE, /onScheduleProcedure=\{openBooking\}/);
    assert.doesNotMatch(
      PAGE,
      /onClick: \(\) => navigateTo\("\/procedures\/schedule\/new"\)/,
      "the list action should open the same wizard as the calendar",
    );
  });

  test("an empty slot books that slot, not a blank form", () => {
    // Clicking 11:30 in a doctor's column has to mean 11:30 in that column.
    assert.match(CALENDAR, /onScheduleProcedure\(\{/);
    assert.match(CALENDAR, /time: minutesToClockTime\(minute\)/);
    assert.match(CALENDAR, /doctorId: laneDoctorId/);
  });

  test("a closed slot still cannot start a booking", () => {
    // The prefill must not become a way around the closure the grid draws. The
    // cell is shared now, so the guard is asserted once and holds for both.
    const emptySlot = GRID.slice(
      GRID.indexOf("export function CalendarEmptySlot"),
    );
    assert.match(emptySlot, /disabled=\{isUnavailable\}/);
    // And this screen still hands the cell its own column's closure rather than
    // null, or the guard would have nothing to fire on.
    assert.match(CALENDAR, /closure=\{laneClosure\}/);
  });

  test("both views refresh once a booking lands", () => {
    // The booking can land on the day in view or on another, and the list is
    // not date-scoped, so refreshing only one of them leaves a stale screen.
    assert.match(PAGE, /void load\(\);\s*\n\s*void loadCalendar\(\);/);
  });
});

describe("call and message work, instead of being drawn and disabled", () => {
  /**
   * Both buttons existed on the card and were hardcoded `disabled` with
   * "Phone not available" — permanently, for every booking, because the
   * scheduled-case payload carried the patient's name and record number but no
   * way to reach them. A control that can never do anything is worse than no
   * control: it reads as a broken feature rather than a missing field.
   *
   * The server now returns `patientPhone`, and the href is built by the same
   * helper the OPD calendar uses, so the two dial identically.
   */
  test("the href comes from the shared helper, not a local template", () => {
    assert.match(CALENDAR, /buildScheduleContactActionHref/);
    assert.match(CALENDAR, /getProcedurePatientPhone\(item\)/);
  });

  test("a booking with no phone keeps the disabled control and says why", () => {
    // A patient record without a phone is ordinary; the button must not dial
    // nothing, and must explain itself. In the appointments sidebar's words,
    // since the two rows are now literally the same control — one fact should
    // not have two phrasings depending on which calendar you are looking at.
    assert.match(CALENDAR, /: "No phone number on file"/);
    // The appointments list no longer carries call / message / WhatsApp at all
    // — that strip collects payment instead — so the wording lives here only.
    assert.doesNotMatch(APPOINTMENTS_CALENDAR, /key: "call"/);
    assert.match(APPOINTMENTS_CALENDAR, /key: "payment"/);
    assert.doesNotMatch(CALENDAR, /"Phone not available"/);
    // And the shared button is what enforces it: an action with nowhere to go
    // renders as a disabled button rather than a dead link.
    assert.match(SIDEBAR, /if \(action\.href && !action\.disabled\)/);
    assert.match(SIDEBAR, /const isDisabled = action\.disabled \|\| \(!action\.onClick && !action\.href\);/);
    assert.match(SIDEBAR, /disabled=\{isDisabled\}/);
  });

  test("the phone is read defensively, because the types lag the backend", () => {
    assert.match(
      HELPERS,
      /const phone = \(item as \{ patientPhone\?: unknown \}\)\.patientPhone;/,
    );
    // Blank strings are not a phone number.
    assert.equal(getProcedurePatientPhone({ patientPhone: "  " } as never), null);
    assert.equal(getProcedurePatientPhone({} as never), null);
    assert.equal(
      getProcedurePatientPhone({ patientPhone: "+919876543210" } as never),
      "+919876543210",
    );
  });

  test("tapping contact does not also open the quick view behind it", () => {
    // Once, in the shared action strip, rather than once per calendar.
    assert.match(SIDEBAR, /onClick=\{\(event\) => event\.stopPropagation\(\)\}/);
  });
});

describe("opening a booking is a modal, as it is on the OPD calendar", () => {
  /**
   * It used to slide a panel in from the right. That put the detail *beside*
   * the grid rather than in front of it, and made the procedure calendar read
   * as a different product from the OPD calendar on the tab next door — which
   * is the one thing this work exists to stop.
   *
   * Same dialog shape and width as OPD's appointment popup.
   */
  const OPD = fs.readFileSync(
    path.join(dir, "../schedule/ScheduleCalendarPage.tsx"),
    "utf8",
  );

  test("the quick view is a Dialog, not a Sheet", () => {
    assert.match(PAGE, /<Dialog open=\{isQuickViewOpen\}/);
    assert.doesNotMatch(PAGE, /<Sheet\b/);
    assert.doesNotMatch(
      PAGE,
      /from "@\/components\/ui\/sheet"/,
      "the sheet import should go with the sheet",
    );
  });

  test("it is the same width and shape OPD uses for a booking", () => {
    /*
     * Both are the booking wizard's frame now, not a 620px column of stacked
     * rows. That was the visible difference between making a booking and
     * opening one: the wizard was a wide card with a coloured band, and the
     * popup it led to was a narrow scroll that looked borrowed from another
     * screen.
     *
     * Read as one width rather than two literals, so widening one alone fails.
     * These two popups keep their own 1180px frame (user decision,
     * 15-10-2026): they are not widened to the Patient Detail size.
     */
    const width = /w-\[min\(1180px,96vw\)\] max-w-none/;
    assert.match(PAGE, width, "the procedure booking dialog");
    assert.match(OPD, width, "the appointment popup");
    for (const source of [PAGE, OPD]) {
      // The band carries its own close, so the built-in one — positioned
      // absolutely with no stacking context — is turned off rather than left
      // to sit on the gradient as a dark smudge.
      assert.match(source, /showCloseButton=\{false\}/);
    }
  });

  test("both carry the wizard's header band, in their own words", () => {
    const band =
      /bg-\[linear-gradient\(135deg,var\(--procedure\),var\(--consult\)\)\]/;
    assert.match(BOOKING_MODAL, band, "the procedure booking modal");
    assert.match(OPD, band, "the appointment popup");
    // And the actions on it are in the band's palette, not the grey built for
    // a white header.
    for (const source of [BOOKING_MODAL, OPD]) {
      assert.match(source, /const HEADER_BAND_ACTION =\s*\n?\s*"text-white hover:bg-white\/20 hover:text-white/);
      assert.doesNotMatch(
        source.slice(source.indexOf("linear-gradient"), source.indexOf("linear-gradient") + 2600),
        /text-gray-500 dark:text-zinc-400"\s*\n\s*title=/,
        "an action in the band still carries the light-header grey",
      );
    }
  });

  test("neither band repeats the status as a dead pill", () => {
    /*
     * Both popups carried the booking's status in the header band, two lines
     * above the editable Status row that actually sets it — and carried it in a
     * pill that looks pressable and is not. The one place the status *can* be
     * changed was the one reading as decoration.
     */
    for (const [name, source] of [
      ["procedure booking modal", BOOKING_MODAL],
      ["appointment popup", OPD],
    ] as const) {
      const band = source.slice(source.indexOf("linear-gradient")).slice(0, 2400);
      assert.doesNotMatch(
        band,
        /rounded-full border border-white\/40 bg-white\/15 px-3 py-1 text-xs/,
        `${name} still shows a status pill in its header band`,
      );
    }
    // And both still offer the editable one.
    assert.match(BOOKING_MODAL, /<Row label="Status">/);
    assert.match(OPD, /\? "Consultation Status" : "Status"\}/);
  });

  test("both bands offer the same three actions", () => {
    /*
     * EMR, the patient record, and booking again for the patient in front of
     * the desk. The procedure popup used to offer "Open in calendar" instead —
     * which navigated to the calendar the dialog was already open on top of.
     */
    for (const [name, source] of [
      ["procedure booking modal", BOOKING_MODAL],
      ["appointment popup", OPD],
    ] as const) {
      // A native title on the procedure modal, the shadcn tooltip on OPD's.
      assert.match(source, /(title|label)="Patient details"/, name);
      assert.match(source, /Book another for this patient/, name);
      assert.match(source, />\s*EMR\s*</, name);
    }
    // The attribute, not any mention: the comment explaining the change
    // legitimately names the action it replaced.
    assert.doesNotMatch(BOOKING_MODAL, /title="Open in calendar"/);
  });

  test("the sitting finds its EMR from the patient, and says so when there is none", () => {
    /*
     * A scheduled case carries no `appointmentId`, so unlike an OPD booking it
     * cannot point at a consultation directly — the record has to be found from
     * the patient, and "this patient has none" is a real answer rather than an
     * error. The rule lives beside the patient feature so the quick sidebar and
     * this dialog cannot disagree about which visit counts.
     */
    assert.match(BOOKING_MODAL, /findLatestEmrConsultationId\(item\.patientId\)/);
    assert.match(BOOKING_MODAL, /disabled=\{!emrConsultationId\}/);
    assert.match(
      BOOKING_MODAL,
      /This patient has no consultation to open/,
      "a disabled EMR button must say why",
    );

    const helpers = fs.readFileSync(
      path.join(dir, "../patients/patient-emr-entry.helpers.ts"),
      "utf8",
    );
    // Cancelled and no-show visits are not candidates: there is nothing to
    // write on a visit that did not happen.
    assert.match(helpers, /normalizedStatus !== "cancelled" && normalizedStatus !== "no_show"/);
    // And the sidebar that owned this rule now imports it rather than keeping a
    // second copy.
    const sidebar = fs.readFileSync(
      path.join(dir, "../../dashboard/shell/PatientQuickSidebar.tsx"),
      "utf8",
    );
    assert.match(sidebar, /import \{ isEmrConsultationCandidate \}/);
    assert.doesNotMatch(sidebar, /function isEmrConsultationCandidate/);
  });

  test("the rows read across once there is room, on both", () => {
    // A 1180px dialog holding one narrow column of fields is worse than the
    // 620px it replaced. Both lay their rows into two columns, and both let a
    // row whose control is not a single line take the full width.
    assert.match(BOOKING_MODAL, /lg:grid-cols-2/);
    assert.match(OPD, /lg:grid-cols-2/);
    assert.match(BOOKING_MODAL, /wide \? "lg:col-span-2" : ""/);
    assert.match(OPD, /items-start gap-3 lg:col-span-2/);
  });

  test("the body scrolls inside the modal and the actions stay pinned", () => {
    // A dialog that grows with its content pushes its own actions off screen.
    assert.match(PAGE, /flex max-h-\[92dvh\]/);
    assert.match(BOOKING_MODAL, /min-h-0 flex-1 (gap-x-8 )?overflow-y-auto/);
    assert.match(BOOKING_MODAL, /flex shrink-0 items-center justify-between/);
    assert.match(OPD, /min-h-0 flex-1 overflow-y-auto/);
  });
});

describe("the whole procedure flow happens over the calendar", () => {
  /**
   * Booking, the full detail, and writing up the sitting were each a full-page
   * navigation away from the grid. Every one of them lost the day being looked
   * at and made returning a separate act — which is not how the OPD calendar
   * works, where everything a booking needs is a dialog over the day already on
   * screen.
   *
   * The routes are deliberately untouched: they are what deep links, bookmarks
   * and the procedure log still point at. What changed is that the calendar no
   * longer *uses* them to show its own bookings.
   */
  const RECORD = fs.readFileSync(
    path.join(dir, "ProcedureRecordPage.tsx"),
    "utf8",
  );
  const DETAIL = fs.readFileSync(
    path.join(dir, "ViewScheduledProcedurePage.tsx"),
    "utf8",
  );

  test("nothing on this page navigates to a detail or record route any more", () => {
    assert.doesNotMatch(PAGE, /navigateTo\(`\/procedures\/scheduled\/\$\{/);
    assert.doesNotMatch(PAGE, /navigateTo\(`\/procedures\/record\?/);
    assert.doesNotMatch(PAGE, /navigateTo\("\/procedures\/schedule\/new"\)/);
  });

  test("all four ways into the detail open the same dialog", () => {
    // The row, the row menu, the consent action and the calendar's open icon.
    assert.ok(
      (PAGE.match(/setDetailCaseId\(/g) ?? []).length >= 5,
      "every entry point should open the dialog, not just one",
    );
    assert.match(PAGE, /<ViewScheduledProcedurePage\s+id=\{detailCaseId\}/);
    assert.match(PAGE, /layoutMode="modal"/);
  });

  test("the record opens with the sitting already chosen", () => {
    // It used to be handed a query string; a dialog has no URL, so the same
    // keys arrive as props and mean exactly the same thing.
    assert.match(PAGE, /setRecordEntry\(\{/);
    assert.match(PAGE, /scheduledCaseId: (item|quickViewItem)\.id/);
    assert.match(PAGE, /step: "record"/);
    assert.match(PAGE, /<ProcedureRecordPage\s+layoutMode="modal"/);
  });

  test("both screens still work as routes, and drop only the header bar", () => {
    // `page` remains the default, so the standalone routes are unchanged.
    assert.match(RECORD, /layoutMode = "page"/);
    assert.match(DETAIL, /layoutMode = "page"/);
    assert.match(RECORD, /\{isModal \? null : \(\s*\n\s*<PageHeader/);
    assert.match(DETAIL, /\{isModal \? null : \(\s*\n\s*<PageHeader/);
  });

  test("actions on the header bar survive its removal", () => {
    // Dropping the bar must not drop what was on it: "Start over" on the
    // record, and the detail's own actions.
    assert.match(RECORD, /Start over/);
    assert.match(DETAIL, /isModal && actions\.length > 0/);
  });

  test("the record still reads the URL when it is a route", () => {
    // Props win when opened from the calendar; the URL is read otherwise, so
    // deep links keep working.
    assert.match(RECORD, /entry \? \(entry\[key\] \?\? null\) : null\) \?\? urlParams\.get\(key\)/);
  });

  test("closing a dialog refreshes the grid behind it", () => {
    // A status or consent changed inside the dialog would otherwise leave the
    // calendar showing what was true before it opened.
    const closers = PAGE.match(/void load\(\);\s*\n\s*void loadCalendar\(\);/g) ?? [];
    assert.ok(closers.length >= 3, `only ${closers.length} dialogs refresh on close`);
  });
});

describe("the booking modal is an edit form, as OPD's is", () => {
  /**
   * OPD's appointment popup is "a compact edit form, not a read-only viewer" —
   * its own words — and that is the point of it. The procedure equivalent
   * showed the same facts and let you change none of them, so every correction
   * meant leaving the calendar for the full detail page.
   *
   * Every row below saves through `PUT /procedures/scheduled/:id`, which
   * already accepted all of them; nothing here needed a backend change.
   */
  test("it has the rows the OPD popup has", () => {
    for (const label of [
      "Patient",
      "Date & Time",
      "Status",
      "Practitioner",
      // No Room row since sittings are booked against people (02-11-2026).
    ]) {
      assert.match(
        BOOKING_MODAL,
        new RegExp(`label="${label.replace("&", "&")}"`),
        `the ${label} row is missing`,
      );
    }
  });

  test("the procedure's own vocabulary replaces Services", () => {
    // An appointment settles services before it starts; a procedure settles
    // consent and anaesthesia. Same slot in the form, different question.
    assert.match(BOOKING_MODAL, /label="Consent"/);
    assert.match(BOOKING_MODAL, /label="Anaesthesia"/);
  });

  test("Repeat is left out rather than faked", () => {
    // A repeating procedure is a package of sittings, booked as a package.
    assert.doesNotMatch(BOOKING_MODAL, /label="Repeat"/);
  });

  test("every editable row is actually sent on save", () => {
    const save = BOOKING_MODAL.slice(
      BOOKING_MODAL.indexOf("const handleSave"),
      BOOKING_MODAL.indexOf("const Row ="),
    );
    for (const field of [
      "scheduledDate",
      "scheduledTime",
      "status",
      "doctorId",
      "consentStatus",
      "anesthesiaType",
      "specialInstructions",
    ]) {
      assert.ok(save.includes(field), `${field} is editable but never saved`);
    }
  });

  test("the end time is derived, not typed", () => {
    // How long a sitting runs is decided by what is being done, so it follows
    // the procedure's duration rather than being a second thing to keep in step.
    assert.match(BOOKING_MODAL, /addMinutesToTime\(draft\.scheduledTime, durationMinutes\)/);
  });

  test("saving refreshes the calendar and the list behind it", () => {
    assert.match(PAGE, /onSaved=\{\(\) => \{[\s\S]{0,140}void loadCalendar\(\);/);
  });

  test("a different booking re-seeds the form", () => {
    // Reusing one dialog across rows would otherwise show the previous
    // booking's edits against this one's patient.
    assert.match(BOOKING_MODAL, /useEffect\(\(\) => \{\s*setDraft\(toDraft\(item\)\);/);
  });

  test("Full edit and the record are reachable from it", () => {
    assert.match(BOOKING_MODAL, /Full edit/);
    assert.match(BOOKING_MODAL, /onOpenFullDetail/);
    assert.match(BOOKING_MODAL, /onOpenRecord/);
  });
});

describe("the patient record opens where you are, as it does everywhere else", () => {
  /**
   * `openPatientDetail` is the app-wide "open the patient record here" service:
   * every surface that used to route to `/patients/all-patients/:id` just to
   * look at a record now opens it over whatever the user was on, so closing it
   * leaves them exactly where they were.
   *
   * The procedure calendar was the exception. Its person icon opened the
   * booking — which is what clicking the row already does — and the booking
   * modal's own patient links routed to `/patients/:id`, a path this app does
   * not have, so they reached nothing at all.
   */
  test("the calendar's person icon opens the record, not the booking", () => {
    assert.match(CALENDAR, /usePatientDetailModal/);
    assert.match(
      CALENDAR,
      /openPatientDetail\(\s*item\.patientId,\s*item\.patientName,?\s*\)/,
    );
    // The same words as the appointments row, because it is the same row.
    assert.match(CALENDAR, /title: "Patient details"/);
    assert.match(APPOINTMENTS_CALENDAR, /title: "Patient details"/);
  });

  test("the booking modal opens it too", () => {
    assert.match(BOOKING_MODAL, /usePatientDetailModal/);
    assert.ok(
      (BOOKING_MODAL.match(/openPatientDetail\(/g) ?? []).length >= 2,
      "both the icon and the Patient Summary link should open the record",
    );
  });

  test("nothing routes to a patient path that does not exist", () => {
    // `/patients/:id` is not a route — the record lives under
    // `/patients/all-patients/:id` — so these silently went nowhere.
    for (const source of [CALENDAR, BOOKING_MODAL, PAGE]) {
      assert.doesNotMatch(source, /navigateTo\(`\/patients\/\$\{/);
    }
  });

  test("it is disabled when the booking has no patient", () => {
    assert.match(CALENDAR, /disabled: !item\.patientId/);
    assert.match(BOOKING_MODAL, /disabled=\{!item\.patientId\}/);
  });

  test("opening the record does not also open the booking behind it", () => {
    // The card is clickable, so the action strip has to stop the event — and
    // it does so in one place for both calendars.
    assert.match(SIDEBAR, /<CalendarSidebarActions actions=\{actions\} \/>/);
    const strip = SIDEBAR.slice(
      SIDEBAR.indexOf("export function CalendarSidebarActions"),
      SIDEBAR.indexOf("One booking, as the day's list shows it"),
    );
    assert.match(strip, /event\.stopPropagation\(\)/);
  });
});

describe("finding a booking that is not on the day in view", () => {
  /**
   * The calendar shows one date and the list is bounded by the same filters, so
   * "when is Mrs Sharma's peel?" had no answer short of stepping through days.
   *
   * The scoping is OPD's own — today / future / past / next 3 months / all
   * time, and the rule that a one-character query is not worth a round trip.
   * Those helpers are named for appointments and are entirely generic;
   * reception means the same thing by "future" whichever kind of booking they
   * are hunting for, so a second copy would be a second thing to keep in step.
   */
  const SEARCH = fs.readFileSync(
    path.join(dir, "ProcedureSearchDialog.tsx"),
    "utf8",
  );

  test("it reuses OPD's scoping rather than redefining it", () => {
    assert.match(SEARCH, /from "@\/components\/tenant\/features\/schedule\/appointment-search\.helpers"/);
    assert.match(SEARCH, /resolveAppointmentSearchRange\(scope, today\)/);
    assert.match(SEARCH, /shouldRunAppointmentSearch\(query, status, scope\)/);
  });

  test("a scope becomes a date range on the request", () => {
    assert.match(SEARCH, /scheduledDateFrom: range\.dateFrom/);
    assert.match(SEARCH, /scheduledDateTo: range\.dateTo/);
  });

  test("choosing a result opens the booking, not just its date", () => {
    assert.match(PAGE, /<ProcedureSearchDialog/);
    assert.match(PAGE, /onSelect=\{\(item\) => \{[\s\S]{0,400}handleQuickView\(item\)/);
    // The search stays open underneath, so closing the booking goes back to it.
    assert.doesNotMatch(PAGE, /onSelect=\{\(item\) => \{\s*setIsSearchOpen\(false\)/);
  });

  test("the calendar offers a way in", () => {
    assert.match(CALENDAR, /onSearch \?/);
    assert.match(PAGE, /onSearch=\{\(\) => setIsSearchOpen\(true\)\}/);
  });
});

describe("the date range and department filters actually reach the server", () => {
  /**
   * Two filters that were being sent and silently ignored.
   *
   * nestjs-paginate drops a filter it has not been told to allow, and answers
   * with everything rather than nothing — so both looked like they worked.
   * `scheduledDate` permitted only `$eq`, which is no use to a range; and
   * `departmentId` is not a column on a sitting at all, it belongs to the
   * catalogue entry, so the department picker on the list changed nothing.
   */
  const SERVICE = fs.readFileSync(
    path.join(dir, "../../../../services/procedure-workflow.service.ts"),
    "utf8",
  );
  const CONFIG = fs.readFileSync(
    path.join(
      dir,
      "../../../../../../backend/src/modules-tenant/procedure-workflow/procedure-workflow.pagination.ts",
    ),
    "utf8",
  );

  test("the client filters department on the joined column", () => {
    assert.match(SERVICE, /filter\.procedure\.departmentId/);
    assert.doesNotMatch(SERVICE, /"filter\.departmentId"/);
  });

  test("the server allows that column and the range operators", () => {
    assert.match(CONFIG, /'procedure\.departmentId': \[FilterOperator\.EQ/);
    assert.match(CONFIG, /FilterOperator\.GTE/);
    assert.match(CONFIG, /FilterOperator\.LTE/);
  });

  test("range ends append rather than overwrite each other", () => {
    // Two `$gte`/`$lte` on one key have to arrive as two values; `set` would
    // leave only the last, quietly turning a range into a one-sided filter.
    assert.match(SERVICE, /query\.append\("filter\.scheduledDate", `\$gte:/);
    assert.match(SERVICE, /query\.append\("filter\.scheduledDate", `\$lte:/);
  });
});

describe("equipment is attached to a booking in place", () => {
  test("the row exists and saves through the same write as the rest", () => {
    // One Save means one write: a separate equipment call could succeed while
    // the room change failed, leaving the trolley set for a room it is not in.
    assert.match(BOOKING_MODAL, /label="Equipment"/);
    assert.match(BOOKING_MODAL, /plannedEquipment: draft\.plannedEquipment/);
  });

  test("adding the same item twice raises the quantity", () => {
    // Two of a thing is a quantity, not two chips.
    assert.match(BOOKING_MODAL, /quantity: line\.quantity \+ 1/);
  });

  test("each attached item can be removed", () => {
    assert.match(BOOKING_MODAL, /aria-label=\{`Remove \$\{line\.label\}`\}/);
  });
});

describe("the grid is usable on a phone", () => {
  /**
   * Most of this grid is responsive through `md:` classes already. Three things
   * are not, because they are set in inline styles or computed layout rather
   * than classes: the time gutter width, the sidebar width, and whether pinning
   * is offered at all. Left at their desktop values, a 280px sidebar on a phone
   * leaves the calendar a sliver beside it.
   *
   * Same 768px threshold the OPD calendar uses, so the two agree on what a
   * small screen is.
   */
  test("it knows when the screen is small, at OPD's threshold", () => {
    // One implementation of "small", shared, so the two calendars cannot come
    // to different answers about the same screen.
    assert.match(CALENDAR, /useCalendarIsMobile\(\)/);
    assert.match(VIEWPORT, /CALENDAR_MOBILE_BREAKPOINT = 768/);
    assert.match(VIEWPORT, /window\.innerWidth < CALENDAR_MOBILE_BREAKPOINT/);
    assert.match(VIEWPORT, /window\.addEventListener\("resize", check\)/);
    // And stops listening, or every mount leaks a handler.
    assert.match(VIEWPORT, /removeEventListener\("resize", check\)/);
  });

  test("the gutter and the sidebar adapt", () => {
    // Both are inside the shared body now: the gutter narrows in the frame, and
    // the sidebar takes the whole screen rather than a third of a phone.
    assert.match(GRID, /CALENDAR_GUTTER_WIDTH_MOBILE : CALENDAR_GUTTER_WIDTH/);
    assert.match(CALENDAR, /<CalendarWorkspaceSidebar isMobile=\{isMobile\}/);
    assert.match(GRID, /isMobile\s*\?\s*G\.WORKSPACE_SIDEBAR_MOBILE/);
  });

  test("the list has no title row, so nothing in it can be pinned", () => {
    // The row that held the title, the count, the pin and the close button is
    // gone: the counters open the list, the toolbar toggle opens and closes
    // it, and it is always docked beside the grid.
    assert.doesNotMatch(SIDEBAR, /export function CalendarSidebarHeader/);
    assert.doesNotMatch(SIDEBAR, /PinOff/);
    assert.match(CALENDAR, /const sidebarPinned = true;/);
  });
});

describe("the day's list is one panel, rendered by both calendars", () => {
  /**
   * This is the rule the rest of this file keeps re-deriving.
   *
   * Everything visible beside the grid — the counters, the scrolling list, an empty state, and the row itself:
   * name, chips, status control, identity line, note, who is doing it, and the
   * strip of actions — is one set of components. Neither calendar owns markup
   * for any of it. So "the two panels look the same" is not something anybody
   * has to keep noticing and re-fixing; a change to the shape of a row lands on
   * both screens or on neither.
   */
  const SHARED = [
    "CalendarSidebarList",
    "CalendarSidebarEmpty",
    "CalendarSidebarCard",
  ];

  test("both calendars render the shared header, list and row", () => {
    for (const component of SHARED) {
      assert.match(
        CALENDAR,
        new RegExp(`<${component}`),
        `the procedure calendar should render ${component}`,
      );
      assert.match(
        APPOINTMENTS_CALENDAR,
        new RegExp(`<${component}`),
        `the appointments calendar should render ${component}`,
      );
    }
  });

  test("neither calendar keeps its own copy of the row's markup", () => {
    for (const source of [CALENDAR, APPOINTMENTS_CALENDAR]) {
      // The 32px bordered action target, the row's class string and the status
      // trigger's width all used to be written out per screen.
      assert.doesNotMatch(source, /const ACTION_BUTTON =/);
      assert.doesNotMatch(source, /w-\[118px\]/);
      assert.doesNotMatch(source, /export const CARD =/);
    }
    assert.match(SIDEBAR_STYLES, /export const ACTION_BUTTON =/);
    assert.match(SIDEBAR_STYLES, /w-\[118px\]/);
    assert.match(SIDEBAR_STYLES, /export const CARD =/);
  });

  test("a status is changed the same way on both", () => {
    /*
     * The procedure row showed a badge you could only read while the
     * appointments row beside it carried a select — the same fact, one of them
     * actionable. Both now hand the shared select the current value first and
     * whatever it may become after it.
     */
    assert.match(SIDEBAR, /export function CalendarSidebarStatusSelect/);
    assert.match(SIDEBAR, /<SelectTrigger/);
    for (const source of [CALENDAR, APPOINTMENTS_CALENDAR]) {
      assert.match(source, /ariaLabel: `Status for \$\{/);
    }
    assert.match(CALENDAR, /value: rowStatus, label: rowStatus/);
    assert.match(APPOINTMENTS_CALENDAR, /value: appt\.status, label: appt\.status/);
  });

  test("a row carries its status in its whole background, not just a chip", () => {
    /*
     * And it is the status colour itself, deepened — the same
     * `calendarCardBackground` the grid's booking cards use — rather than a
     * tint of it behind dark text. One mix in one component, so a procedure row
     * and an appointment row are the same treatment and not merely similar.
     */
    assert.match(SIDEBAR, /backgroundColor: calendarCardBackground\(accent\)/);
    // Built like the grid card when the row knows its visit type.
    assert.match(SIDEBAR, /buildCalendarCardStyle\(accent, visitColor\)/);
    assert.match(SIDEBAR, /borderLeft: `3px solid \$\{accent\}`/);
    // Which needs a colour rather than a class name, so the procedure statuses
    // have one — and it resolves through Settings › Appearance rather than
    // being a hex frozen into this screen.
    assert.match(HELPERS, /export const PROCEDURE_STATUS_ACCENTS/);
    for (const status of PROCEDURE_STATUS_SEQUENCE) {
      assert.match(
        PROCEDURE_STATUS_ACCENTS[status],
        /^var\(--cal-status-[a-z-]+\)$/,
        `${status} must take its colour from the appearance token, not a local hex`,
      );
    }
  });

  test("the procedure calendar has no palette of its own left", () => {
    /*
     * This is the one that would have caught the original divergence. Every
     * colour on this screen used to be a bright Tailwind palette class while
     * the calendar next door ran on the clinic's own muted tokens — so the two
     * looked like different products, and a clinic repainting its statuses in
     * Settings › Appearance repainted one of them.
     */
    for (const map of ["PROCEDURE_STATUS_COLORS", "PROCEDURE_STATUS_DOTS"]) {
      const block = HELPERS.slice(HELPERS.indexOf(`${map}: Record`));
      const body = block.slice(0, block.indexOf("};"));
      assert.doesNotMatch(
        body,
        /(bg|text|border)-(blue|amber|green|purple|gray|red)-\d{2,3}/,
        `${map} still names a Tailwind palette colour`,
      );
      assert.match(body, /--cal-status-/, `${map} must use the shared tokens`);
    }
  });

  test("the procedure list collects payment instead of calling or WhatsApp", () => {
    // Both lists traded call and WhatsApp for Payment; message stays.
    for (const source of [CALENDAR, APPOINTMENTS_CALENDAR]) {
      assert.doesNotMatch(source, /key: "call"/);
      assert.doesNotMatch(source, /tone: "whatsapp"/);
      assert.match(source, /key: "payment"/);
      assert.match(source, /key: "message"/);
    }
    // Collected against the appointment the sitting's bill sits on.
    assert.match(CALENDAR, /id: item\.billingAppointmentId/);
    assert.match(CALENDAR, /<AppointmentPaymentDialog/);
    // The style stays for any surface that still offers WhatsApp.
    assert.match(SIDEBAR_STYLES, /ACTION_BUTTON_WHATSAPP/);
  });

  test("EMR is offered only for a sitting booked with a consultation", () => {
    assert.match(
      CALENDAR,
      /canOpenConsultationRecord && item\.consultationAppointmentId/,
    );
    assert.match(CALENDAR, /key: "emr",\s*icon: Stethoscope,\s*label: "EMR"/);
    // On the grid card it is an icon, named by its tooltip.
    assert.match(CALENDAR, /<CalendarTooltip label="EMR">/);
  });
});
