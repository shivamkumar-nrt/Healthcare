import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { resolve } from "node:path";

const sourceRoot = resolve(import.meta.dirname, "../../../..");

function readSource(path: string) {
  return readFileSync(resolve(sourceRoot, path), "utf8");
}

describe("Administration live data source contract", () => {
  test("My Schedule does not depend on static doctor schedules or mock leaves", () => {
    const source = readSource(
      "components/tenant/features/schedule/DoctorMySchedulePage.tsx",
    );

    assert.equal(source.includes("schedule/data/doctor-schedules"), false);
    assert.equal(source.includes("CURRENT_DOCTOR_ID"), false);
    assert.equal(source.includes("mockLeaves"), false);
    assert.match(source, /schedulesService\s*\.\s*getSchedules/);
    assert.match(source, /schedulesService\s*\.\s*getScheduleLeaves/);
  });

  /*
   * The weekly calendar on this page is editable, but the edits only ever
   * reached component state — there was no save action at all, so a session
   * added here survived until the next navigation and no further. The header
   * now carries Reset and Save Changes, and the save writes through the same
   * service the admin schedule pages use.
   */
  test("My Schedule saves the weekly calendar rather than only holding it in state", () => {
    const source = readSource(
      "components/tenant/features/schedule/DoctorMySchedulePage.tsx",
    );

    assert.match(source, /label: saving \? "Saving Changes" : "Save Changes"/);
    assert.match(source, /schedulesService\s*\.\s*updateSchedule/);
    assert.match(source, /schedulesService\s*\.\s*createSchedule/);
    // Gated on the same permissions the write endpoints require.
    assert.match(source, /hasPermissionSlug\(permissionSlugs, "tenant:schedule:update"\)/);
    assert.match(source, /hasPermissionSlug\(permissionSlugs, "tenant:schedule:create"\)/);
    // Validated with the shared schema, not sent raw.
    assert.match(source, /scheduleFormSchema\.safeParse/);
  });

  test("leave apply/edit does not depend on static leave records", () => {
    const source = readSource(
      "components/tenant/features/schedule/DoctorApplyLeavePage.tsx",
    );

    assert.equal(source.includes("mockLeaves"), false);
    assert.match(source, /schedulesService\s*\.\s*getScheduleLeaveById/);
    assert.match(source, /schedulesService\s*\.\s*createScheduleLeave/);
    assert.match(source, /schedulesService\s*\.\s*updateScheduleLeave/);
  });

  test("calendar quick booking uses appointment patient meta service", () => {
    const source = readSource(
      "components/tenant/features/schedule/ScheduleCalendarQuickBookSidebar.tsx",
    );

    assert.equal(source.includes("schedule/data/patients"), false);
    assert.match(source, /appointmentsService\s*\.\s*getAppointmentPatients/);
  });

  test("CMS landing section edit does not import static landing seed data", () => {
    const source = readSource(
      "components/tenant/features/cms/EditLandingSectionPage.tsx",
    );

    assert.equal(source.includes("cms/data/landing-page-content"), false);
    assert.match(source, /cmsLandingService\s*\.\s*getLanding/);
    assert.match(source, /cmsLandingService\s*\.\s*updateSection/);
  });
});
