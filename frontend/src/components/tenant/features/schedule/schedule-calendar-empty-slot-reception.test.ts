import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import { buildRolePermissionTree } from "../team/role-permission-tree.helpers.ts";
import { TEST_MANIFEST } from "../../../../lib/__fixtures__/test-manifest.ts";

const scheduleRoot = import.meta.dirname;
const featuresRoot = path.resolve(scheduleRoot, "..");
const srcRoot = path.resolve(scheduleRoot, "../../../..");

function readSrcFile(relativePath: string) {
  return fs.readFileSync(path.join(srcRoot, relativePath), "utf8");
}

const calendarSource = fs.readFileSync(
  path.join(featuresRoot, "schedule/ScheduleCalendarPage.tsx"),
  "utf8",
);
const wizardSource = fs.readFileSync(
  path.join(featuresRoot, "booking/ReceptionBookingWizard.tsx"),
  "utf8",
);

/**
 * A window of source around `marker`. Slicing by offset rather than matching a
 * function body keeps these assertions working whether the handler is a plain
 * arrow or wrapped in `useCallback`, and whether prettier breaks the line.
 */
function sliceAround(
  source: string,
  marker: string,
  before = 0,
  after = 0,
): string {
  const index = source.indexOf(marker);
  assert.ok(index >= 0, `expected to find ${JSON.stringify(marker)}`);
  return source.slice(
    Math.max(0, index - before),
    index + marker.length + after,
  );
}

describe("every way into booking opens the reception wizard", () => {
  test("clicking an empty slot seeds the modal with that slot", () => {
    // Widened from 400: the handler now opens with a closure check, so the
    // booking call it guards sits further in.
    const body = sliceAround(calendarSource, "const openEmptySlot", 0, 1200);

    assert.match(body, /openReceptionBooking\(\{/);
    assert.match(body, /doctorId: entry\.doctorId/);
    assert.match(body, /date: entry\.date/);
    assert.match(body, /time: entry\.time/);
    assert.doesNotMatch(body, /setSidebarOpen\(/);
  });

  test("a slot on a closed date is refused before the wizard opens", () => {
    const body = sliceAround(calendarSource, "const openEmptySlot", 0, 1200);

    // The guard has to come first: reaching openReceptionBooking on a closed
    // date is what used to hand the wizard a date the API rejects.
    const guardIndex = body.indexOf("describeLaneClosure");
    const bookingIndex = body.indexOf("openReceptionBooking({");
    assert.ok(guardIndex >= 0, "expected a closure check in openEmptySlot");
    assert.ok(
      guardIndex < bookingIndex,
      "closure check must run before the wizard is opened",
    );
    assert.match(body, /return;/);
  });

  test("the toolbar add button opens the same modal, seeded with the day on screen", () => {
    // The `+` beside the branch switcher — anchored on the title it hands the
    // shared add button, so this cannot drift onto some other button.
    const body = sliceAround(calendarSource, 'title="Add appointment"', 0, 500);

    assert.match(body, /openReceptionBooking\(\{ date: dateKey \}\)/);
  });

  test("opening a booking never inherits the previous selection", () => {
    const body = sliceAround(calendarSource, "const openReceptionBooking", 0, 500);
    assert.match(body, /setSelectedAppt\(null\)/);
    // The branch the *calendar* is on, not the header's. They are the same
    // until someone points this screen at another site, and a booking started
    // from that day has to land there rather than back on the header's branch.
    assert.match(body, /branchId: calendarBranch\?\.id/);
  });

  test("the calendar renders the wizard and refreshes the grid after a booking", () => {
    assert.match(calendarSource, /import \{\s*ReceptionBookingWizard,/);
    assert.match(calendarSource, /<ReceptionBookingWizard/);
    assert.match(calendarSource, /open=\{Boolean\(receptionBookingPrefill\)\}/);
    assert.match(calendarSource, /prefill=\{receptionBookingPrefill\}/);
    // `onBooked` now takes the visit it booked — it closes the wizard, moves to
    // the booked date, parks the appointment id for the modal to claim, and
    // then refreshes. The refresh is still the part this test is about.
    assert.match(
      calendarSource,
      /onBooked=\{\(result\) => \{\s*closeReceptionBooking\(\);/,
    );
    assert.match(calendarSource, /void loadAppointments\(\);\s*\n\s*\}\}/);
  });

  test("'Book Another' opens the wizard with that patient already loaded", () => {
    const body = sliceAround(calendarSource, "const openBookAnother", 0, 500);
    assert.match(body, /openReceptionBooking\(\s*\{\s*patient: toReceptionPatient\(appointment\)/);
    // Over the popup, which stays open, so closing the wizard comes back to it.
    assert.match(body, /\{ overAppointment: true \}/);
    assert.doesNotMatch(body, /closeAppointmentModal\(\)/);
    // No doctor or date: booking again is a fresh choice, unlike a follow-up.
    assert.doesNotMatch(body, /doctorId: appointment\.doctorId/);
  });

  test("the appointment modal no longer offers a follow-up row", () => {
    // Removed on request: follow-ups are booked from the wizard, not from
    // quick +1w/+1m buttons under the appointment details.
    assert.doesNotMatch(calendarSource, /One-click follow-up/);
    assert.doesNotMatch(calendarSource, /FOLLOW_UP_OFFSET_OPTIONS/);
    assert.doesNotMatch(calendarSource, /openFollowUp/);
  });

  test("the sidebar's compact booking form is gone, along with the state behind it", () => {
    // It was unreachable once every entry point moved to the wizard, and has now
    // been removed rather than left as a second, silent booking path. The whole
    // `sidebarView` switch went with it: the right-hand panel only ever lists
    // appointments, so there is nothing left to switch between.
    assert.doesNotMatch(calendarSource, /sidebarView/);
    assert.doesNotMatch(calendarSource, /<AppointmentBookingForm/);
    assert.doesNotMatch(calendarSource, /rebookPatient/);
    assert.doesNotMatch(calendarSource, /appointmentFormInitialValues/);
    assert.doesNotMatch(calendarSource, /handleAppointmentSubmit/);
  });
});

describe("the reception wizard is modal-only", () => {
  test("it exports the wizard and nothing page-shaped", () => {
    assert.match(wizardSource, /export function ReceptionBookingWizard\(/);
    assert.doesNotMatch(wizardSource, /export function ReceptionBookingPage\(/);
    // No page chrome, no route change, no reading the host page's query string.
    assert.doesNotMatch(wizardSource, /PageHeader/);
    assert.doesNotMatch(wizardSource, /navigateTo\(/);
    assert.doesNotMatch(wizardSource, /window\.location\.search/);
    // No page/modal switch left behind: there is only one shape now. (`variant`
    // on its own would match the Button/Badge props, so match the prop itself.)
    assert.doesNotMatch(wizardSource, /variant\?:\s*"page"/);
    assert.doesNotMatch(wizardSource, /isModal/);
  });

  test("a caller-supplied slot seeds it and survives 'Start over'", () => {
    assert.match(wizardSource, /const applyPrefill = useCallback\(/);
    assert.match(wizardSource, /selectedTime: prefill\.time \?\? ""/);
    assert.match(
      wizardSource,
      /dispatch\(\{ type: "RESET", branchId, today \}\);[\s\S]*?applyPrefill\(\);/,
    );
  });

  test("a caller-supplied patient skips the search and survives 'Start over'", () => {
    assert.match(wizardSource, /patient\?: SelectedPatient/);
    // Seeded on open, and deliberately not gated on the slot prefill: a branch
    // that has not resolved must not swallow the patient the caller named.
    assert.match(
      wizardSource,
      /if \(didSeedPatient\.current \|\| !prefill\?\.patient\) return;\s*didSeedPatient\.current = true;\s*void loadPatient\(prefill\.patient\);/,
    );
    // ...and reloaded by "Start over" rather than cleared, because the caller
    // knows who this booking is for even when the wizard is reset.
    assert.match(
      wizardSource,
      /if \(prefill\?\.patient\) \{\s*void loadPatient\(prefill\.patient\);\s*return;\s*\}\s*setSelectedPatient\(null\);/,
    );
  });

  test("the patient seeding is declared after loadPatient exists", () => {
    // A useCallback/useEffect listing `loadPatient` as a dependency before it is
    // initialised reads it inside its own temporal dead zone and throws at
    // runtime — a crash the type checker does not catch.
    assert.ok(
      wizardSource.indexOf("const loadPatient = useCallback(") <
        wizardSource.indexOf("const didSeedPatient = useRef(false)"),
      "loadPatient must be declared before the effect that depends on it",
    );
  });
});

describe("Reception Booking has no tab and no route", () => {
  test("the route is gone", () => {
    assert.equal(
      fs.existsSync(
        path.join(
          srcRoot,
          "app/(tenant)/tenant/(dashboard)/opd/reception-booking",
        ),
      ),
      false,
      "the /opd/reception-booking route should have been removed",
    );
    // The generated index is what global search reads, so a stale entry there
    // would still offer the page.
    assert.doesNotMatch(
      readSrcFile("data/navigation-index.generated.json"),
      /opd\/reception-booking/,
    );
  });

  test("no sidebar tab and no route rule point at it", () => {
    const layout = readSrcFile(
      "components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
    );
    assert.doesNotMatch(
      layout,
      /\{\s*id:\s*"reception-booking",\s*label:\s*"Reception Booking"\s*\}/,
    );
    // An unmatched path is denied by canAccessTenantPath, so dropping the rule
    // cannot leave the path reachable — but the rule must actually be gone.
    assert.doesNotMatch(
      readSrcFile("lib/tenant-permissions.ts"),
      /pattern:\s*\/\^\\\/opd\\\/reception-booking/,
    );
  });

  test("booking rights stay grantable once the tab stops claiming them", () => {
    // Removing a tab must not remove a permission from the role editor. With the
    // real navigation tree, `opd.appointment:booking` is no longer claimed by a
    // page, so it has to reappear as an OPD action instead of vanishing.
    const catalogue = [
      { feature: "nav.opd.appointments", permission: "read" },
      { feature: "opd.appointment", permission: "booking" },
    ];
    const tree = buildRolePermissionTree(catalogue, {
      tree: TEST_MANIFEST.modules,
      resolveModule: (slug: string) =>
        slug.startsWith("tenant:opd.") || slug.startsWith("tenant:nav.opd.")
          ? "opd"
          : null,
    });

    const opd = tree.find((entry) => entry.id === "opd");
    assert.ok(opd, "the OPD module should still be present");
    assert.deepEqual(
      opd.pages.map((page) => page.tabId),
      ["appointments"],
      "Reception Booking should no longer be listed as a page",
    );
    assert.deepEqual(
      opd.actionGroups.flatMap((group) =>
        group.actions.map((action) => action.slug),
      ),
      ["tenant:opd.appointment:booking"],
    );
  });
});
