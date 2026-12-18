import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { TEST_MANIFEST } from "../../../../lib/__fixtures__/test-manifest.ts";

const proceduresRoot = import.meta.dirname;
const frontendRoot = path.resolve(proceduresRoot, "../../../..");

function readProcedureFile(fileName: string) {
  return fs.readFileSync(path.join(proceduresRoot, fileName), "utf8");
}

function readFrontendFile(relativePath: string) {
  return fs.readFileSync(path.join(frontendRoot, relativePath), "utf8");
}

/** The shared calendar body, which both grids now render rather than copy. */
const CALENDAR_GRID = readFrontendFile(
  "components/tenant/features/calendar/grid/CalendarGrid.tsx",
);

test("scheduled procedures page exposes a live calendar view", () => {
  const source = readProcedureFile("ScheduledProceduresPage.tsx");

  assert.match(source, /ProcedureScheduleCalendar/);
  assert.match(source, /view\s*=\s*"calendar"/);
  assert.match(source, /viewMode\s*===\s*"calendar"/);
  assert.match(source, /procedureWorkflowService\.listScheduledCases\(/);
  // Columns are the branch's people since 02-11-2026, not its rooms.
  assert.match(source, /type: "aesthetic-consultant"/);
  assert.match(source, /type: "therapist"/);
  assert.doesNotMatch(source, /procedureRoomsService/);
  assert.match(source, /scheduledDate:\s*calendarDateKey/);
  assert.match(source, /sortBy:\s*"scheduledTime:ASC"/);
  assert.match(source, /limit:\s*100/);
  assert.match(source, /staff=\{calendarStaff\}/);
});

/*
 * The in-page toggle is back, and deliberately so.
 *
 * It was removed in "implement scheduled procedures list view and update
 * navigation", which split the two views across two sidebar tabs — Calendar and
 * Schedule — and pinned that with `doesNotMatch(/setViewMode/)` so the toggle
 * could not quietly return alongside them. Two controls for one choice is worse
 * than either alone.
 *
 * The Schedule tab has since been retired to make the Procedures menu lighter,
 * so that guard is now guarding nothing: there is one tab, and the toggle is the
 * only way to the list. What the guard was really protecting is asserted
 * instead — the route still decides which view you land on, so a deep link and
 * a bookmark still open what they name.
 */
test("the route seeds the view, and the toggle changes it from there", () => {
  const source = readProcedureFile("ScheduledProceduresPage.tsx");

  // Seeded from the `view` prop the route passes, not defaulted in the page.
  assert.match(source, /useState<ScheduledProceduresView>\(/);
  assert.match(source, /procedureBookingId \? "list" : view/);
  assert.match(source, /ScheduledProceduresViewToggle/);
  /*
   * The calendar no longer offers a way into the list.
   *
   * This used to assert the toggle rendered twice, so neither view was a dead
   * end. The calendar's copy has been removed deliberately: its toolbar is now
   * Day/Week and the total, matching the appointments calendar. The list keeps
   * its own toggle, so it is still an exit rather than a trap, and it is still
   * reached by the two paths that need it — its own `/procedures/scheduled-list`
   * route, and the `procedureBookingId` return after a booking is made, which
   * cannot land on a date-scoped calendar.
   */
  assert.equal(
    source.match(/<ScheduledProceduresViewToggle/g)?.length,
    1,
    "only the list renders the toggle now; the calendar must not offer one",
  );
  assert.match(source, /procedureBookingId \? "list" : view/);
  // The calendar's own fetch follows the toggle rather than the route, or
  // switching to it would show whatever was loaded when the page opened.
  assert.match(source, /if \(viewMode !== "calendar"\) \{/);
});

test("procedure schedule calendar follows the OPD calendar interaction shape", () => {
  const source = readProcedureFile("ProcedureScheduleCalendar.tsx");

  assert.match(source, /HeaderDatePicker/);
  // The toolbar chrome is no longer inlined here. Both calendars render it from
  // the shared shell, which is a stronger guarantee that they match than either
  // file happening to contain the same strings: the live badge, the status
  // pills and the sidebar toggle now have exactly one implementation.
  for (const component of [
    "CalendarToolbar",
    "CalendarSegmentedToggle",
    "CalendarTotalCount",
    "CalendarStatusPanel",
    "CalendarStatusPillsMobile",
    "CalendarLiveToggle",
    "CalendarSidebarToggle",
    "CalendarLaneHeader",
  ]) {
    assert.match(
      source,
      new RegExp(component),
      `the procedure calendar must render ${component} from the shared shell`,
    );
  }
  // The status counters filter the grid, as OPD's do. They used to be inert
  // labels sitting beside a status dropdown that did the filtering instead.
  assert.match(source, /onToggle=\{toggleStatusFilter\}/);
  assert.doesNotMatch(
    source,
    /All statuses/,
    "the duplicate status dropdown must stay gone now the pills filter",
  );
  // The top-left carries Day/Week and the total and nothing else, so it reads
  // exactly as the appointments calendar does.
  assert.doesNotMatch(
    source,
    /Group by (room|doctor)/,
    "columns are rooms; the Room/Doctor switch was removed",
  );
  assert.doesNotMatch(
    source,
    /buildProcedureCalendarDoctorLanes/,
    "doctor grouping is gone, so its lane builder must not be called here",
  );
  assert.doesNotMatch(
    source,
    /viewToggle/,
    "the calendar must not carry a switch into the list view",
  );
  // The cell itself is the shared one, so the attribute and the label are
  // asserted where they now live. Both calendars render this component, which
  // is a stronger guarantee than each file happening to hold the same string.
  assert.match(source, /CalendarEmptySlot/);
  assert.match(
    CALENDAR_GRID,
    /data-slot-state=\{isClosed \? "closed" : isPast \? "past" : "empty"\}/,
  );
  assert.match(source, /CalendarGridFrame/);
  // New sitting is the toolbar's `+`, beside the branch switcher.
  assert.match(source, /<CalendarAddButton\s+title="Schedule Procedure"/);
  assert.match(source, /onQuickView\(item\)/);
  // Open writes the sitting up rather than describing it: it hands the whole
  // case over so the record wizard can land on the procedure record step
  // without re-fetching what the row already holds. The read-only detail is
  // still reachable from the booking modal the card opens.
  assert.match(source, /onOpenRecord\(item\)/);
});

test("both calendars draw their chrome from the same shell", () => {
  // The point of the shared shell: a change to the appointments calendar's
  // toolbar reaches the procedure calendar without anyone remembering to copy
  // it across, which is how the two drifted apart in the first place.
  const procedure = readProcedureFile("ProcedureScheduleCalendar.tsx");
  const opd = fs.readFileSync(
    path.join(
      frontendRoot,
      "components/tenant/features/schedule/ScheduleCalendarPage.tsx",
    ),
    "utf8",
  );

  const shellImport = /calendar\/shell\/CalendarShell/;
  assert.match(procedure, shellImport);
  assert.match(opd, shellImport);

  /*
   * Search leads with the day and the count, on both.
   *
   * It used to trail the status pills, which put a way *out* of the day in
   * among the controls that narrow it — and in the centre group, which is the
   * first thing to run out of room on a narrow window. The colour legend that
   * stood in this spot on the appointments calendar was dropped on request.
   */
  for (const [name, source] of [
    ["appointments calendar", opd],
    ["procedure calendar", procedure],
  ] as const) {
    const left = source.slice(source.indexOf("left={"), source.indexOf("center={"));
    const centre = source.slice(source.indexOf("center={"), source.indexOf("right={"));

    const total = left.indexOf("<CalendarTotalCount");
    const search = left.indexOf("<CalendarSearchButton");
    assert.ok(total >= 0, `the ${name} lost its total count`);
    assert.ok(
      search > total,
      `the ${name} must put Search in the left group, after the total`,
    );
    assert.doesNotMatch(
      centre,
      /CalendarSearchButton/,
      `the ${name} must not also trail Search off the status pills`,
    );
  }

  // The legend and its inputs are gone from the page, not merely hidden.
  assert.doesNotMatch(opd, /SCHEDULE_CATEGORY_LEGEND/);
  assert.doesNotMatch(opd, /visibleServiceLegend/);
  assert.doesNotMatch(opd, /collectVisibleServiceLegend/);

  for (const component of [
    "CalendarToolbar",
    "CalendarSegmentedToggle",
    "CalendarStatusPanel",
    "CalendarLaneHeader",
  ]) {
    assert.match(opd, new RegExp(component));
  }

  /*
   * And the branch chip leads the trailing group on both.
   *
   * It was on the appointments calendar alone: the procedure calendar fetches
   * through its parent page, so giving it the same control meant threading the
   * branch up a level rather than adding a dropdown. Without it, the two
   * toolbars ended differently and a clinic with more than one site could look
   * at another branch's appointments but not its theatre list.
   */
  for (const [name, source] of [
    ["appointments calendar", opd],
    ["procedure calendar", procedure],
  ] as const) {
    const right = source.slice(source.indexOf("right={"), source.indexOf("mobileRow={"));
    const branch = right.indexOf("<CalendarBranchSwitcher");
    const toggle = right.indexOf("<CalendarSidebarToggle");
    assert.ok(branch >= 0, `the ${name} lost its calendar branch switcher`);
    assert.ok(
      toggle > branch,
      `the ${name} must put the branch chip before the sidebar toggle`,
    );
  }
});

test("the procedure calendar's branch scopes its own fetches, not the app", () => {
  /*
   * The control is only honest if everything the grid draws follows it. The
   * page owns those fetches, so the override lives there and the calendar is
   * handed the resolved value and a setter.
   */
  const page = readProcedureFile("ScheduledProceduresPage.tsx");

  assert.match(page, /const \[branchOverrideId, setBranchOverrideId\]/);
  // The header is the primary control: when it moves, the override lapses.
  assert.match(page, /setBranchOverrideId\(null\);\s*\n\s*\}, \[activeBranch\?\.id\]\);/);
  // Everything the grid draws, and everything started from it.
  assert.match(page, /branchId: calendarBranch\?\.id,/);
  assert.match(
    page,
    /type: "aesthetic-consultant",\s*branchId: calendarBranch\?\.id,/,
  );
  assert.match(page, /branchId=\{calendarBranch\?\.id\}/);
  assert.match(page, /calendarBranchId=\{calendarBranch\?\.id \?\? null\}/);
  // The rooms request carries it as its own parameter, which is how that
  // endpoint takes a branch — it is not one of its filterable columns.
  const rooms = readFrontendFile(
    "components/tenant/features/procedures/procedure-rooms.helpers.ts",
  );
  assert.match(rooms, /query\.set\("branchId", filters\.branchId\);/);
});

test("procedure calendar refuses to offer slots on a closed date", () => {
  const source = readProcedureFile("ProcedureScheduleCalendar.tsx");

  // Closure comes from the same predicates the OPD calendar and the server use,
  // rather than a second opinion that could drift from either. Both grids now
  // read them through one hook, so there is no second copy left to drift.
  const closures = readFrontendFile(
    "components/tenant/features/calendar/useCalendarClosures.ts",
  );
  assert.match(source, /useCalendarClosures\(/);
  assert.match(closures, /findClinicHoliday/);
  assert.match(closures, /describeLaneClosure/);
  // Per column, not per branch. This used to read `closure !== null`, which
  // asked only whether the whole clinic was shut — so a doctor on approved
  // leave kept an ordinary bookable column while the API refused every booking
  // into it. A room column has no doctor and is still closed only by a holiday.
  assert.match(source, /const laneClosure = laneClosures\.get\(laneId\)/);
  assert.match(CALENDAR_GRID, /const isClosed = closure !== null;/);
  assert.match(CALENDAR_GRID, /const isUnavailable = isClosed \|\| isPast;/);
  assert.match(CALENDAR_GRID, /disabled=\{isUnavailable\}/);
  // A branch closure is still stated once above the grid rather than repeated
  // in every cell; a leave has no banner, so its reason rides on the slot.
  assert.match(source, /reason=\{closure\.name\}/);
  assert.match(CALENDAR_GRID, /Clinic closed — \{reason\}/);
  assert.match(CALENDAR_GRID, /\$\{closure\.badge\} — \$\{closure\.reason\}/);
});

/*
 * The Procedures menu is three tabs: Calendar, Procedure Record, Procedure Log.
 *
 * Schedule was retired rather than moved. It was the searchable register of
 * every booking, which the Calendar now carries as a list view, so keeping both
 * meant two sidebar tabs onto one screen. Its route survives as a redirect,
 * because it is what the booking form returned to and what every bookmark and
 * pasted link still points at.
 */
test("Procedures is Calendar, Record and Log, and booking still has a way in", () => {
  const roleSource = readFrontendFile(
    "components/tenant/dashboard/contexts/RoleContext.tsx",
  );
  const calendarRoute = readFrontendFile(
    "app/(tenant)/tenant/(dashboard)/procedures/scheduled/page.tsx",
  );
  const listAliasRoute = readFrontendFile(
    "app/(tenant)/tenant/(dashboard)/procedures/scheduled-list/page.tsx",
  );
  const scheduleRoute = readFrontendFile(
    "app/(tenant)/tenant/(dashboard)/procedures/schedule/page.tsx",
  );
  const scheduleNewRoute = readFrontendFile(
    "app/(tenant)/tenant/(dashboard)/procedures/schedule/new/page.tsx",
  );
  const scheduledSource = readProcedureFile("ScheduledProceduresPage.tsx");
  const procedureTabs =
    TEST_MANIFEST.modules.find((entry) => entry.id === "procedures")?.tabs ?? [];

  assert.deepEqual(
    procedureTabs.map((tab) => `${tab.id}:${tab.label}`),
    ["scheduled:Calendar", "record:Procedure Record", "log:Procedure Log"],
    "the Procedures menu has drifted from Calendar, Record and Log",
  );
  // The role switcher previews which tabs a persona would see. It is a demo and
  // gates nothing, but a preview that offers tabs the menu no longer has is
  // worse than no preview, so it is held to the same list.
  const previewed = [
    ...roleSource.matchAll(/procedures: \[([^\]]*)\]/g),
  ].flatMap((match) =>
    [...match[1].matchAll(/"([a-z-]+)"/g)].map((tab) => tab[1]),
  );
  const realTabs = new Set(procedureTabs.map((tab) => tab.id));
  assert.ok(previewed.length > 0, "no procedure tab previews parsed");
  assert.deepEqual(
    previewed.filter((tab) => !realTabs.has(tab)),
    [],
    "the role switcher previews a Procedures tab that no longer exists",
  );

  // Booking is reachable from the Calendar, which is the only reason retiring
  // the Schedule tab does not strand the form. It now opens *in* the calendar
  // rather than navigating away from it: leaving threw away the day being
  // looked at and the slot that was clicked, and OPD has never done that.
  assert.match(scheduledSource, /onScheduleProcedure=\{openBooking\}/);
  assert.match(scheduledSource, /<ReceptionBookingWizard/);
  // The same wizard the OPD calendar opens — not a second one that books
  // procedures almost the same way.
  const opdSource = readFrontendFile(
    "components/tenant/features/schedule/ScheduleCalendarPage.tsx",
  );
  assert.match(opdSource, /<ReceptionBookingWizard/);
  // The route stays for deep links and for anything still pointing at it, but
  // it is no longer a page of its own: it renders the calendar with booking
  // open over it, so an old bookmark lands on the same thing the Calendar's
  // own "+" gives you rather than on a bare form with no calendar behind it.
  assert.match(scheduleNewRoute, /<ScheduledProceduresPage/);
  assert.match(scheduleNewRoute, /initialScreen=\{\{ kind: "book" \}\}/);
  assert.match(calendarRoute, /<ScheduledProceduresPage view="calendar" \/>/);
  // Both legacy list paths still resolve: one redirects, one still renders.
  assert.match(scheduleRoute, /LegacyProcedureRedirect to="\/procedures\/scheduled"/);
  assert.match(listAliasRoute, /<ScheduledProceduresPage view="list" \/>/);

  // The create route keeps its own rule, gated on workflow:create rather than
  // on whatever opens the screen around it.
  const createRule = TEST_MANIFEST.routeRules.find((rule) =>
    new RegExp(rule.pattern).test("/procedures/schedule/new"),
  );
  assert.ok(createRule, "no permission rule matches the schedule/new route");
  assert.deepEqual(createRule.required, ["tenant:procedure.workflow:create"]);

  // Closing either screen puts the address bar back on the Calendar. Without
  // this the URL still names a screen that is no longer open, and a refresh
  // reopens what the user just dismissed.
  assert.match(scheduledSource, /returnToCalendar/);
});
