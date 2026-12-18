import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  formatCityState,
  managerContactLine,
  mapBranchToAddress,
} from "./addressData.ts";

const LIST = fs.readFileSync(
  path.join(import.meta.dirname, "TenantAddressesSettings.tsx"),
  "utf8",
);

// QA #54: the City column read "," for a branch saved without city/state.
test("city and state never render a lone comma", () => {
  assert.equal(formatCityState("Pune", "Maharashtra"), "Pune, Maharashtra");
  assert.equal(formatCityState("Pune", ""), "Pune");
  assert.equal(formatCityState("", "Maharashtra"), "Maharashtra");
  assert.equal(formatCityState("", ""), "—");
  assert.equal(formatCityState(null, undefined), "—");
  assert.equal(formatCityState("  ", " "), "—");
  assert.doesNotMatch(LIST, /\{row\.original\.city\}, \{row\.original\.state\}/);
  assert.doesNotMatch(LIST, /\{address\.city\}, \{address\.state\}/);
});

test("Quick View shows code, manager and description when present", () => {
  assert.match(LIST, /viewingAddress\.code &&/);
  assert.match(LIST, /Branch Code/);
  assert.match(LIST, /viewingAddress\.manager &&/);
  assert.match(LIST, /Branch Manager/);
  // The manager's own contact line (QA A225 drops what the branch already shows).
  assert.match(LIST, /managerContactLine\(viewingAddress\)/);
  assert.match(LIST, /viewingAddress\.description &&/);
});

const SETTINGS_CODE = LIST.replace(/\/\*[\s\S]*?\*\//g, "").replace(
  /^\s*\/\/.*$/gm,
  "",
);

/*
 * QA A225: Quick View showed the phone and email twice - once as the branch's,
 * then again under Branch Manager when the manager is reached on the same ones.
 */
test("the manager line leaves out contact details the branch already shows", () => {
  const branch = {
    phone: "+919876543210",
    email: "npm@yopmail.com",
  };
  assert.equal(
    managerContactLine({
      ...branch,
      managerEmail: "NPM@yopmail.com",
      managerPhone: "+91 98765 43210",
    }),
    "",
  );
  assert.equal(
    managerContactLine({
      ...branch,
      managerEmail: "vivek@yopmail.com",
      managerPhone: "+919876543210",
    }),
    "vivek@yopmail.com",
  );
  assert.equal(
    managerContactLine({
      ...branch,
      managerEmail: "vivek@yopmail.com",
      managerPhone: "+919800000000",
    }),
    "vivek@yopmail.com · +919800000000",
  );
  assert.match(SETTINGS_CODE, /managerContactLine\(viewingAddress\)/);
});

/*
 * QA A224: the branch view's Total Patients was a hard-coded 0.
 */
test("the branch's patient count comes from the API", () => {
  const address = mapBranchToAddress({
    id: "b1",
    name: "NPM Hospital",
    type: "clinic",
    isPrimary: true,
    isActive: true,
    staffCount: 8,
    patientCount: 42,
    createdAt: "2026-10-19T09:15:00.000Z",
    updatedAt: "2026-10-19T09:45:00.000Z",
  } as never);
  assert.equal(address.totalUsers, 8);
  assert.equal(address.totalPatients, 42);
});

/*
 * QA A223: "Set as Primary" (and activate / deactivate) sent the whole record
 * back, and a branch saved without an address failed on Zip / Street / City /
 * State. A switch sends only the flag it changes.
 */
test("switching primary or status sends only that flag", () => {
  assert.doesNotMatch(SETTINGS_CODE, /buildBranchPayloadFromAddress/);
  assert.match(
    SETTINGS_CODE,
    /branchesService\.updateBranch\(\s*address\.id,\s*changes,?\s*\)/,
  );
});

/*
 * QA A226: "Set as Primary" applied on a single menu click.
 */
test("setting a branch as primary is confirmed first", () => {
  const menuItem = SETTINGS_CODE.slice(
    SETTINGS_CODE.indexOf("Set as Primary") - 400,
    SETTINGS_CODE.indexOf("Set as Primary"),
  );
  assert.match(menuItem, /setPrimaryChangeAddress\(row\.original\)/);
  assert.doesNotMatch(menuItem, /handleBranchUpdate\(/);
  assert.match(SETTINGS_CODE, /Set as Primary Location/);
  const dialog = SETTINGS_CODE.slice(SETTINGS_CODE.indexOf("Set as Primary Location"));
  assert.match(dialog, /\{ isPrimary: true \}/);
});
