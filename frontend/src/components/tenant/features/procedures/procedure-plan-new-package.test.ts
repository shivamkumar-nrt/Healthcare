import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const DIR = path.join(
  process.cwd(),
  "src/components/tenant/features/procedures",
);

function readSource(file: string): string {
  return readFileSync(path.join(DIR, file), "utf8");
}

const PLAN_STEP = readSource("ProcedureRecordPlanStep.tsx");
const ADD_PACKAGE = readSource("AddPackagePage.tsx");

/*
 * A package that does not exist yet is a normal thing to hit while pricing a
 * course of sittings. Sending the desk to Procedure Master to build it lost the
 * consultation they were in the middle of, so the package name field opens the
 * same New Package screen over the plan and selects what it creates.
 */
describe("building a package from the plan step", () => {
  test("the package name field offers a create button", () => {
    assert.match(PLAN_STEP, /aria-label="Create a new package"/);
    assert.match(PLAN_STEP, /setCreateOpen\(true\)/);
  });

  test("it reuses the routed New Package screen rather than a second form", () => {
    // A copy of that form here would drift from the one in Procedure Master,
    // and the two would price packages differently.
    assert.match(PLAN_STEP, /<AddPackagePage\b/);
    assert.doesNotMatch(PLAN_STEP, /procedurePackageFormSchema/);
  });

  test("permission is checked by the route, not re-implemented", () => {
    // RouteModal resolves the path against the navigation manifest, so a user
    // who may not create packages is refused here exactly as at the URL.
    const modal = PLAN_STEP.slice(PLAN_STEP.indexOf("<RouteModal"));
    assert.match(modal, /path="\/procedure-master\/packages\/add"/);
  });

  test("opening it does not blur the field and swallow the click", () => {
    const button = PLAN_STEP.slice(
      PLAN_STEP.indexOf('aria-label="Create a new package"'),
    ).slice(0, 600);
    assert.match(button, /onMouseDown=\{\(event\) => event\.preventDefault\(\)\}/);
  });

  test("the screen's own navigations close the dialog instead of leaving the plan", () => {
    // Cancel and a failed load both navigate to the packages list. Followed
    // literally they would destroy the consultation underneath.
    assert.match(PLAN_STEP, /navigateTo: \(\) => setCreateOpen\(false\)/);
    assert.match(PLAN_STEP, /goBack: \(\) => setCreateOpen\(false\)/);
  });

  test("the created package is selected into the plan", () => {
    assert.match(PLAN_STEP, /onCreated=\{\(packageId\) =>/);
    assert.match(PLAN_STEP, /applyCreatedPackage/);
    // Read back rather than reassembled from the submitted form: the saved
    // record is what carries the code, the priced total and the procedures.
    assert.match(PLAN_STEP, /getPackageById\(packageId\)/);
    assert.match(PLAN_STEP, /await applyPackage\(/);
  });

  test("a package that cannot be read back still names the plan", () => {
    const handler = PLAN_STEP.slice(PLAN_STEP.indexOf("applyCreatedPackage"));
    assert.match(handler, /Package created, but it could not be read back/);
  });

  test("the name typed into the field is carried into the new package", () => {
    assert.match(PLAN_STEP, /initialName=\{query\.trim\(\) \|\| undefined\}/);
    assert.match(ADD_PACKAGE, /name: initialName\?\.trim\(\)/);
  });

  test("AddPackagePage keeps its own ending when nobody asked for the record", () => {
    // Reached from the packages list it must still land on the saved package.
    assert.match(ADD_PACKAGE, /if \(!isEditing && onCreated\) \{/);
    assert.match(
      ADD_PACKAGE,
      /navigateTo\(`\/procedure-master\/packages\/\$\{saved\.id\}`/,
    );
  });

  test("an edit never hands the record back, only a creation does", () => {
    // `onCreated` names a creation; an edit opened with it set would otherwise
    // close silently and look like it had made something new.
    assert.match(ADD_PACKAGE, /!isEditing && onCreated/);
  });
});

const SCHEDULED_PAGE = readSource("ScheduledProceduresPage.tsx");
const CALENDAR = readSource("ProcedureScheduleCalendar.tsx");

/*
 * The day's list sits beside the grid so the desk can work the day from it.
 * Its Open action used to show the read-only detail — a screen you read and
 * then close — when what a booking is opened to do is record it.
 */
describe("opening a sitting from the day's list", () => {
  test("Open goes to the procedure record, not the read-only detail", () => {
    // Offered only to a role that may open the record — reception books
    // sittings but does not write them up.
    assert.match(SCHEDULED_PAGE, /onOpenRecord=\{\s*canOpenProcedureRecord\s*\?\s*\(item\) =>/);
    assert.match(SCHEDULED_PAGE, /setRecordEntry\(\{/);
  });

  test("it lands on the record step rather than the wizard's first step", () => {
    const handler = SCHEDULED_PAGE.slice(
      SCHEDULED_PAGE.search(/onOpenRecord=\{\s*canOpenProcedureRecord/),
    ).slice(0, 700);
    assert.match(handler, /step: "record"/);
    assert.match(handler, /scheduledCaseId: item\.id/);
  });

  test("the case travels whole, so the wizard needs no second request", () => {
    const handler = SCHEDULED_PAGE.slice(
      SCHEDULED_PAGE.search(/onOpenRecord=\{\s*canOpenProcedureRecord/),
    ).slice(0, 700);
    for (const field of [
      "patientId",
      "patientName",
      "procedureName",
      "doctorId",
      "date",
    ]) {
      assert.match(handler, new RegExp(`${field}:`), field);
    }
    // An id alone would have meant re-fetching what the row already holds.
    assert.match(CALENDAR, /onOpenRecord\?: \(item: ProcedureScheduledCase\) => void/);
  });

  test("the read-only detail is not orphaned by the change", () => {
    // Still reachable: the card opens the booking modal, which offers it.
    assert.match(SCHEDULED_PAGE, /onOpenFullDetail=\{\(\) => \{/);
    assert.match(SCHEDULED_PAGE, /setDetailCaseId\(quickViewItem\.id\)/);
    assert.match(SCHEDULED_PAGE, /<ViewScheduledProcedurePage/);
  });
});
