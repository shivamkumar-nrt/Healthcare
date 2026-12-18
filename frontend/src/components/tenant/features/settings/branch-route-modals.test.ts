import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  BRANCH_MODAL_ROUTES,
  matchBranchModalRoute,
} from "./branch-route-modals.helpers.ts";

/**
 * Branch add, view and edit are dialogs over the list, not pages of their own.
 *
 * Each was reached from the list and returned to it, so as a navigation the
 * list was destroyed and rebuilt every time — search text, page and scroll
 * position gone. The screens are unchanged; only where they appear moved.
 *
 * The order of these patterns is load-bearing, which is why it is asserted here
 * rather than trusted: `:id` matches any single segment, so a rule for it
 * placed above `new` would claim the word and open a detail screen for a branch
 * named "new".
 */

test("new is matched before the id rule that would swallow it", () => {
  assert.deepEqual(
    matchBranchModalRoute("/branches/branches/new"),
    {
      key: "branch-add",
      id: "",
      path: "/branches/branches/new",
      title: "Add New Location",
      size: "wide",
    },
  );
});

test("edit is matched before the id rule, and carries the id", () => {
  const match = matchBranchModalRoute("/branches/branches/abc-123/edit");
  assert.equal(match?.key, "branch-edit");
  assert.equal(match?.id, "abc-123");
});

test("a bare id opens the detail screen", () => {
  const match = matchBranchModalRoute("/branches/branches/abc-123");
  assert.equal(match?.key, "branch-view");
  assert.equal(match?.id, "abc-123");
});

test("both workspaces reach the same screens", () => {
  // Branches are linked from two places; a bookmark from either must work.
  for (const root of ["/branches/branches", "/administration/branches"]) {
    assert.equal(matchBranchModalRoute(`${root}/new`)?.key, "branch-add");
    assert.equal(matchBranchModalRoute(`${root}/x/edit`)?.key, "branch-edit");
    assert.equal(matchBranchModalRoute(`${root}/x`)?.key, "branch-view");
  }
});

test("a query string and a trailing slash are the router's business", () => {
  assert.equal(
    matchBranchModalRoute("/branches/branches/new/?from=list")?.key,
    "branch-add",
  );
});

test("the list itself is not a modal", () => {
  assert.equal(matchBranchModalRoute("/branches/branches"), null);
  assert.equal(matchBranchModalRoute("/administration/branches"), null);
});

test("every branch route renders the list, never a bare form", () => {
  /*
   * The point of the change: a deep link shows the same thing the button does.
   * A page that mounted the form component on its own would put a form on an
   * empty screen with no list behind it and no way back to one.
   */
  const appDir = path.join(
    import.meta.dirname,
    "../../../../app/(tenant)/tenant/(dashboard)",
  );
  const routes = [
    "branches/branches/new",
    "branches/branches/[id]",
    "branches/branches/[id]/edit",
    "administration/branches/new",
    "administration/branches/[id]",
    "administration/branches/[id]/edit",
  ];

  for (const route of routes) {
    const source = fs.readFileSync(
      path.join(appDir, route, "page.tsx"),
      "utf8",
    );
    assert.match(
      source,
      /TenantAddressesSettings/,
      `${route} must render the list`,
    );
    assert.match(
      source,
      /initialModalRoute/,
      `${route} must ask the list to open its screen`,
    );
    assert.doesNotMatch(
      source,
      /AddAddressPage|EditAddressPage|ViewAddressPage/,
      `${route} must not mount the form on its own`,
    );
  }
});

test("the table stays plain data, so this file can check it", () => {
  assert.ok(
    BRANCH_MODAL_ROUTES.length >= 6,
    "both workspaces, three screens each",
  );
  for (const route of BRANCH_MODAL_ROUTES) {
    assert.ok(route.title.trim(), `${route.key} needs a title for the dialog`);
  }
});
