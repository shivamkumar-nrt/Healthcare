import assert from "node:assert/strict";
import test from "node:test";

import {
  PROCEDURE_MODAL_ROUTES,
  matchProcedureModalRoute,
} from "./procedure-route-modals.helpers.ts";
import { canAccessTenantPath } from "../../../../lib/tenant-permissions.ts";
import { TEST_ACCESS as access } from "../../../../lib/__fixtures__/test-manifest.ts";

/** A concrete URL for each route, so a pattern can actually be exercised. */
const SAMPLES: { path: string; expected: string }[] = [
  { path: "/hospital-infrastructure/manage/rooms/add", expected: "Create Room" },
  { path: "/hospital-infrastructure/manage/rooms/abc-1/edit", expected: "Edit Room" },
  { path: "/hospital-infrastructure/manage/rooms/abc-1/duplicate", expected: "Duplicate Room" },
  { path: "/hospital-infrastructure/manage/rooms/abc-1/schedule", expected: "Room Schedule" },
  { path: "/hospital-infrastructure/manage/rooms/schedule", expected: "Room Schedule" },
  { path: "/hospital-infrastructure/manage/rooms/abc-1", expected: "Room Details" },
  { path: "/procedure-master/rooms/add", expected: "Create Room" },
  { path: "/procedure-master/rooms/abc-1/edit", expected: "Edit Room" },
  { path: "/procedure-master/rooms/abc-1/schedule", expected: "Room Schedule" },
  { path: "/procedure-master/rooms/schedule", expected: "Room Schedule" },
  { path: "/procedure-master/rooms/abc-1", expected: "Room Details" },
  { path: "/procedure-master/equipment/add", expected: "Create Equipment" },
  { path: "/procedure-master/equipment/e1/edit", expected: "Edit Equipment" },
  { path: "/procedure-master/equipment/e1", expected: "Equipment Details" },
  { path: "/procedure-master/consumables/add", expected: "Create Consumable" },
  { path: "/procedure-master/consumables/c1/edit", expected: "Edit Consumable" },
  { path: "/procedure-master/consumables/c1", expected: "Consumable Details" },
  { path: "/procedure-master/suppliers/add", expected: "Create Supplier" },
  { path: "/procedure-master/suppliers/s1/edit", expected: "Edit Supplier" },
  { path: "/procedure-master/suppliers/s1", expected: "Supplier Details" },
  {
    path: "/procedure-master/purchase-orders/add",
    expected: "Create Purchase Order",
  },
  {
    path: "/procedure-master/purchase-orders/p1/edit",
    expected: "Edit Purchase Order",
  },
  {
    path: "/procedure-master/purchase-orders/p1",
    expected: "Purchase Order Details",
  },
  { path: "/procedure-master/packages/add", expected: "Create Package" },
  { path: "/procedure-master/packages/k1/edit", expected: "Edit Package" },
  { path: "/procedure-master/packages/k1", expected: "Package Details" },
  { path: "/procedures/catalog/add", expected: "Create Procedure" },
  { path: "/procedures/catalog/x1/edit", expected: "Edit Procedure" },
  { path: "/procedures/catalog/x1", expected: "Procedure Details" },
];

test("every sample resolves to the screen it names", () => {
  for (const sample of SAMPLES) {
    const match = matchProcedureModalRoute(sample.path);
    assert.ok(match, `${sample.path} matched no modal route`);
    assert.equal(match.title, sample.expected, sample.path);
  }
});

test("every declared route is covered by a sample", () => {
  const matchedKeys = new Set(
    SAMPLES.map((sample) => matchProcedureModalRoute(sample.path)?.key),
  );
  for (const route of PROCEDURE_MODAL_ROUTES) {
    assert.ok(
      matchedKeys.has(route.key),
      `${route.key} is declared but never reached by a sample — either the ` +
        `pattern is shadowed by an earlier one, or the sample list is stale`,
    );
  }
});

test("a literal sub-page is never read as a record id", () => {
  // The trap this ordering exists to avoid: `:id` would happily match the
  // words "add" and "schedule" and open a detail screen for a record that is
  // not one.
  assert.equal(
    matchProcedureModalRoute("/hospital-infrastructure/manage/rooms/schedule")?.key,
    "room-schedule",
  );
  assert.equal(
    matchProcedureModalRoute("/hospital-infrastructure/manage/rooms/add")?.key,
    "room-add",
  );
  assert.equal(
    matchProcedureModalRoute("/procedure-master/rooms/schedule")?.key,
    "room-schedule",
  );
  assert.equal(
    matchProcedureModalRoute("/procedure-master/rooms/add")?.key,
    "room-add",
  );
  assert.equal(
    matchProcedureModalRoute("/procedure-master/equipment/add")?.key,
    "equipment-add",
  );
  assert.equal(
    matchProcedureModalRoute("/procedures/catalog/add")?.key,
    "procedure-add",
  );
});

test("the lists themselves stay pages", () => {
  // Opening a list inside a dialog over itself would be absurd; these fall
  // through to a real navigation.
  for (const listPath of [
    "/hospital-infrastructure/manage/rooms",
    "/procedure-master/rooms",
    "/procedure-master/equipment",
    "/procedure-master/consumables",
    "/procedure-master/suppliers",
    "/procedure-master/purchase-orders",
    "/procedure-master/packages",
    "/procedures/catalog",
    "/procedure-master/room-schedule",
    "/hospital-infrastructure/manage",
    "/hospital-infrastructure/manage/floors",
    "/hospital-infrastructure/manage/beds",
  ]) {
    assert.equal(
      matchProcedureModalRoute(listPath),
      null,
      `${listPath} is a menu page and must not open as a dialog`,
    );
  }
});

test("a trailing slash or query string is not a different screen", () => {
  assert.equal(
    matchProcedureModalRoute("/hospital-infrastructure/manage/rooms/abc-1/")?.key,
    "room-view",
  );
  assert.equal(
    matchProcedureModalRoute("/hospital-infrastructure/manage/rooms/add?from=list")?.key,
    "room-add",
  );
});

/*
 * The point of routing these through the manifest rather than naming a
 * permission at each call site: whatever the manifest says about the URL is
 * what the dialog enforces. These tests fail if a modal is reachable with no
 * rule behind it, or on a weaker permission than the write it performs.
 */

/*
 * A role that can read everything these screens read, and write nothing.
 *
 * Derived from the manifest rather than typed out, so it cannot drift from the
 * slugs actually in force, and so a renamed permission fails loudly here
 * instead of quietly widening the role.
 */
const READ_ONLY = new Set(
  access.routeRules
    .flatMap((rule) => rule.required ?? [])
    .filter((slug) => slug.endsWith(":read")),
);

// Plan and permission are separate gates. These tests are about permissions,
// so the plan side is held wide open — a failure then means the permission
// check, not a subscription that excludes the module.
const ALL_PLAN_FEATURES = access.allPlanFeatureSlugs;

test("no modal route is reachable without permissions", () => {
  for (const sample of SAMPLES) {
    assert.equal(
      canAccessTenantPath(access, sample.path, new Set(), new Set()),
      false,
      `${sample.path} opened for a user holding nothing at all`,
    );
  }
});

// Duplicate creates a new record from an existing one, so it is a write screen.
const isWriteScreen = (path: string) => /\/(add|edit|duplicate)$/.test(path);

test("read alone does not open a screen that writes", () => {
  const writeScreens = SAMPLES.filter((sample) => isWriteScreen(sample.path));
  assert.ok(writeScreens.length >= 14, "expected the add/edit screens");

  for (const sample of writeScreens) {
    assert.equal(
      canAccessTenantPath(access, sample.path, READ_ONLY, ALL_PLAN_FEATURES),
      false,
      `${sample.path} opened for a role holding every read permission there ` +
        `is — a create/update screen must be gated on create/update`,
    );
  }
});

test("a detail screen opens on read", () => {
  const viewScreens = SAMPLES.filter(
    (sample) => !isWriteScreen(sample.path) && !sample.path.endsWith("/schedule"),
  );
  assert.ok(viewScreens.length >= 7, "expected the detail screens");

  for (const sample of viewScreens) {
    assert.equal(
      canAccessTenantPath(access, sample.path, READ_ONLY, ALL_PLAN_FEATURES),
      true,
      `${sample.path} refused a role that can read the list it came from`,
    );
  }
});

test("every modal route is answered by a rule of its own", () => {
  for (const sample of SAMPLES) {
    const rule = access.routeRules.find((candidate) =>
      candidate.pattern.test(sample.path),
    );
    assert.ok(
      rule,
      `${sample.path} is matched by no route rule at all — the dialog would ` +
        `be gated on nothing`,
    );
    assert.ok(
      (rule.required ?? []).length > 0,
      `${sample.path} matched a rule that requires no permission`,
    );
  }
});

test("both room sections open the same screens, and keep the room id", () => {
  for (const prefix of ["/procedure-master/rooms", "/hospital-infrastructure/manage/rooms"]) {
    const match = matchProcedureModalRoute(`${prefix}/room-42/edit`);
    assert.equal(match?.key, "room-edit");
    assert.equal(match?.id, "room-42");
  }
  // Duplicating is a ward-room workflow; OPD rooms have no such route.
  assert.equal(
    matchProcedureModalRoute("/procedure-master/rooms/room-42/duplicate"),
    null,
  );
});
