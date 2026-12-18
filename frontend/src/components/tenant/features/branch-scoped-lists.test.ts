import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/*
 * Lists that must follow the branch picked in the header. None of these pages
 * is remounted on a branch switch, so each one has to depend on the active
 * branch to load again — QA found follow-ups, the queue, the services
 * catalogue, rooms, the room schedule and packages all still showing the
 * previous branch (or every branch) after switching.
 */
const featuresDir = import.meta.dirname;

function read(relativePath: string) {
  return fs.readFileSync(path.join(featuresDir, relativePath), "utf8");
}

test("follow-ups reload when the header branch changes", () => {
  const source = read("consultations/FollowUpManagementPage.tsx");

  assert.match(source, /activeBranch \} =\s*useTenantDashboardContext\(\)/);
  assert.match(source, /\}, \[activeBranchId\]\);/);
});

test("the queue opens on the header branch and sends it to the live stream", () => {
  const source = read("consultations/ConsultationQueuePage.tsx");

  assert.match(source, /const headerBranchId = activeBranch\?\.id \?\? null;/);
  assert.match(source, /setBranchFilter\(headerBranchId \?\? "all"\);/);
  // The EventSource cannot carry the branch header, so the branch goes in the
  // query for both the REST call and the stream.
  assert.match(
    source,
    /branchFilter !== "all" \? branchFilter : \(headerBranchId \?\? undefined\)/,
  );
  assert.equal(source.match(/branchId: requestBranchId,/g)?.length, 2);
});

test("the services catalogue lists what the header branch offers", () => {
  const page = read("services/ServicesMastersPage.tsx");
  const helpers = read("services/services-master.helpers.ts");

  assert.match(page, /loadAllServiceRows\(activeBranchId\)/);
  assert.match(page, /\}, \[activeBranchId\]\);/);
  assert.match(helpers, /listServices\(\{ pageSize: 200, branchId \}\)/);
  assert.match(helpers, /listProcedures\(\s*\{ branchId \},/);
});

test("rooms and the room schedule are narrowed to the header branch", () => {
  const rooms = read("procedures/RoomsListPage.tsx");
  const schedule = read("procedures/RoomSchedulePage.tsx");

  assert.match(rooms, /branchId: activeBranchId \?\? undefined,/);
  assert.match(schedule, /branchId: activeBranchId,/);
  assert.match(schedule, /\}, \[activeBranchId, selectedDate, typeFilter\]\);/);
});

test("packages reload when the header branch changes", () => {
  const source = read("procedures/ProcedurePackagesPage.tsx");

  assert.match(source, /\}, \[activeBranchId\]\);/);
  assert.match(source, /\[\s*activeBranchId,\s*currentPage,/);
});
