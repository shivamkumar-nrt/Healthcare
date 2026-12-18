import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { withSavedBranchOption } from "./procedure-branch-options.ts";

const featuresRoot = path.join(
  process.cwd(),
  "src",
  "components",
  "tenant",
  "features",
);

function readFeatureFile(relativePath: string) {
  return readFileSync(path.join(featuresRoot, relativePath), "utf8");
}

test("the branch select offers the user's branches plus a saved branch outside them", () => {
  const allowed = [
    { id: "b1", name: "Koramangala", isPrimary: true },
    { id: "b2", name: "Indiranagar", isPrimary: false },
  ];

  assert.deepEqual(withSavedBranchOption(allowed, null), [
    { id: "b1", name: "Koramangala" },
    { id: "b2", name: "Indiranagar" },
  ]);
  assert.deepEqual(
    withSavedBranchOption(allowed, { id: "b2", name: "Indiranagar" }),
    [
      { id: "b1", name: "Koramangala" },
      { id: "b2", name: "Indiranagar" },
    ],
  );
  assert.deepEqual(
    withSavedBranchOption(allowed, { id: "b9", name: "Closed Site" }),
    [
      { id: "b1", name: "Koramangala" },
      { id: "b2", name: "Indiranagar" },
      { id: "b9", name: "Closed Site" },
    ],
  );
});

test("the package form carries a required Branch select", () => {
  const source = readFeatureFile("procedures/AddPackagePage.tsx");
  assert.match(source, /Branch\s*(\*|<span className="text-red-500">\*<\/span>)/);
  assert.match(source, /withSavedBranchOption\(availableBranches, savedBranch\)/);
  assert.match(source, /errors\.branchId\?\.message/);
  // A new package opens with nothing chosen (28-10-2026).
  assert.doesNotMatch(source, /setValue\("branchId"/);
});

/*
 * The room form asks no branch at all, since 09-12-2026.
 *
 * A room sits on a floor of a building, and the building carries the branch,
 * so a branch field would be a second answer to a question the floor has
 * already answered - and the two could disagree. The form asks Building ->
 * Floor -> Ward instead, and the server derives the branch.
 */
test("the room form asks for a floor, and no branch", () => {
  const source = readFeatureFile("procedures/AddRoomPage.tsx");
  assert.doesNotMatch(source, /name="branchId"/);
  assert.doesNotMatch(source, /errors\.branchId/);
  assert.doesNotMatch(source, /setValue\("branchId"/);
  assert.match(source, /Building\s*(\*|<span className="text-red-500">\*<\/span>)/);
  assert.match(source, /Floor\s*(\*|<span className="text-red-500">\*<\/span>)/);
  assert.match(source, /setValue\("floorId"/);
  assert.match(source, /setValue\("wardId"/);
});

test("the package form asks for no department", () => {
  const source = readFeatureFile("procedures/AddPackagePage.tsx");
  assert.doesNotMatch(source, /name="departmentId"/);
  assert.doesNotMatch(source, /departmentsService/);
});

// Sittings are booked against people since 02-11-2026: the wizard lists the
// procedure branch's therapists and Aesthetic Consultants, and no rooms.
test("the reception wizard offers only the procedure branch's staff, no rooms", () => {
  const source = readFeatureFile("booking/ReceptionBookingWizard.tsx");
  assert.match(
    source,
    /type: "aesthetic-consultant",\s*branchId: procedureBranch/,
  );
  assert.match(source, /type: "therapist",\s*branchId: procedureBranch/);
  assert.doesNotMatch(source, /listRoomsForBranch/);
});

test("calendar and schedule pickers ask for their own branch's packages and rooms", () => {
  const calendar = readFeatureFile("schedule/ScheduleCalendarPage.tsx");
  assert.match(
    calendar,
    /listPackages\(\s*\{ status: "Active", branchId: calendarBranch\?\.id \}/,
  );
  assert.match(calendar, /listRoomsForBranch\(\s*calendarBranch\?\.id/);

  const schedule = readFeatureFile("procedures/ScheduleProcedurePage.tsx");
  assert.match(
    schedule,
    /listPackages\(\s*\{ status: "Active", branchId: activeBranch\?\.id \}/,
  );
  assert.match(schedule, /listRooms\(\s*\{ branchId: activeBranch\?\.id \}/);
});

test("a custom package is created in the booking's branch", () => {
  const builder = readFeatureFile("procedures/CustomPackageBuilder.tsx");
  assert.match(builder, /branchId: string \| null \| undefined/);
  assert.match(builder, /createPackage\(\{[\s\S]*?branchId,/);

  assert.match(
    readFeatureFile("procedures/ScheduleProcedurePage.tsx"),
    /createCustomPackage\(\s*customForm\.getValues\(\),\s*procedures,\s*activeBranch\.id,/,
  );
  assert.match(
    readFeatureFile("consultations/ConsultationProcedurePanel.tsx"),
    /createCustomPackage\(\s*customForm\.getValues\(\),\s*procedureOptions,\s*shared\.branchId \|\| draft\?\.branchId,/,
  );
});
