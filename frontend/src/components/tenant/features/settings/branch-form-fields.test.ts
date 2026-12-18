import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  addressFormSchema,
  buildAddressActivities,
  buildBranchPayload,
  emptyAddressFormValues,
  formatOperatingHours,
  mapAddressToFormValues,
  mapBranchToAddress,
  parseOperatingHours,
} from "./addressData.ts";

const FORM = fs.readFileSync(
  path.join(import.meta.dirname, "BranchFormPage.tsx"),
  "utf8",
);
const LIST = fs.readFileSync(
  path.join(import.meta.dirname, "TenantAddressesSettings.tsx"),
  "utf8",
);

/**
 * A branch is always the clinic/hospital itself; warehouses and pharmacies
 * live inside it as pharmacy locations, not as branches. The old "Branch
 * Type" select offered warehouse/billing/other, was never read anywhere, and
 * its value was dropped by the payload builder anyway.
 *
 * The manager used to be three free-text boxes: a name that matched no user
 * row, spelled differently on each branch, for a person who might not work
 * here.
 *
 * Read from source rather than rendered.
 */

test("the form no longer asks for a branch type", () => {
  assert.doesNotMatch(FORM, /Branch Type/);
  assert.doesNotMatch(FORM, /name="type"/);
});

test("every branch is saved as a clinic, which the API still requires", () => {
  const payload = buildBranchPayload({
    ...emptyAddressFormValues,
    label: "Twacha Clinic",
    street: "1 MG Road",
    city: "Bangalore",
    state: "Karnataka",
    zip: "560001",
  });
  assert.equal(payload.type, "clinic");
});

test("the manager is chosen from the clinic's own staff", () => {
  assert.match(
    FORM,
    /usersService\.getUsers/,
    "the picker must be fed by the tenant's users",
  );
  assert.match(FORM, /handleManagerSelected/, "and selecting one must fill the record");
});

test("the manager's email and phone are no longer typed by hand", () => {
  /*
   * They are read off the chosen staff member. Leaving them editable would let
   * the two disagree — a name from the list beside an address someone typed —
   * which is the state the picker exists to prevent.
   */
  const managerBlock = FORM.slice(FORM.indexOf("Branch Manager"));
  const emailField = managerBlock.slice(managerBlock.indexOf("Manager Email"));
  assert.match(
    emailField.slice(0, 400),
    /readOnly/,
    "manager email must come from the selected staff member",
  );
  const phoneField = managerBlock.slice(managerBlock.indexOf("Manager Phone"));
  assert.match(
    phoneField.slice(0, 400),
    /readOnly/,
    "manager phone must come from the selected staff member",
  );
});

test("a saved manager is re-selected by email when a branch is reopened", () => {
  // Nothing links a branch to a user id, so the email is the only handle.
  assert.match(FORM, /option\.email\.toLowerCase\(\) === savedEmail/);
});

const validBranch = {
  ...emptyAddressFormValues,
  label: "Twacha Clinic",
  street: "1 MG Road",
  city: "Bangalore",
  state: "Karnataka",
  zip: "560001",
  phone: "+91 98765 43210",
  email: "front@twacha.in",
};

function errorPaths(values: typeof validBranch): string[] {
  const result = addressFormSchema.safeParse(values);
  return result.success
    ? []
    : result.error.issues.map((issue) => issue.path.join("."));
}

test("a branch needs a phone number and an email address", () => {
  assert.deepEqual(errorPaths(validBranch), []);
  const missing = errorPaths({ ...validBranch, phone: "", email: "  " });
  assert.ok(missing.includes("phone"));
  assert.ok(missing.includes("email"));
  assert.match(FORM, /Phone Number \*/);
  assert.match(FORM, /Email Address \*/);
  assert.match(FORM, /errors\.phone\?\.message/);
});

test("postal codes are checked: India needs a 6-digit PIN", () => {
  assert.deepEqual(errorPaths({ ...validBranch, zip: "ABCD" }), ["zip"]);
  assert.deepEqual(errorPaths({ ...validBranch, zip: "56001" }), ["zip"]);
  assert.deepEqual(errorPaths({ ...validBranch, zip: "060001" }), ["zip"]);
  assert.deepEqual(
    errorPaths({ ...validBranch, country: "United Kingdom", zip: "SW1A 1AA" }),
    [],
  );
  assert.deepEqual(
    errorPaths({ ...validBranch, country: "United States", zip: "ABCD" }),
    ["zip"],
  );
});

test("operating hours are picked, not typed", () => {
  assert.match(FORM, /type="time"/);
  assert.doesNotMatch(FORM, /register\("operatingHours"\)/);
  const payload = buildBranchPayload({
    ...validBranch,
    hoursFromDay: "Mon",
    hoursToDay: "Sat",
    hoursOpensAt: "09:00",
    hoursClosesAt: "20:00",
  });
  assert.equal(payload.operatingHours, "Mon-Sat: 9:00 AM - 8:00 PM");
});

test("closing time must come after opening time, and both are needed", () => {
  assert.deepEqual(
    errorPaths({ ...validBranch, hoursOpensAt: "18:00", hoursClosesAt: "09:00" }),
    ["hoursClosesAt"],
  );
  assert.deepEqual(errorPaths({ ...validBranch, hoursOpensAt: "09:00" }), [
    "hoursClosesAt",
  ]);
});

test("saved hours read back into the picker", () => {
  assert.deepEqual(parseOperatingHours("Mon-Sat: 8:00 AM - 8:00 PM"), {
    fromDay: "Mon",
    toDay: "Sat",
    opensAt: "08:00",
    closesAt: "20:00",
  });
  assert.deepEqual(parseOperatingHours("09:00-18:00"), {
    fromDay: "",
    toDay: "",
    opensAt: "09:00",
    closesAt: "18:00",
  });
  assert.deepEqual(parseOperatingHours("Sun: 12:00 AM - 12:30 PM"), {
    fromDay: "Sun",
    toDay: "Sun",
    opensAt: "00:00",
    closesAt: "12:30",
  });
  assert.equal(parseOperatingHours("Open round the clock"), null);
  assert.equal(
    formatOperatingHours({
      fromDay: "",
      toDay: "",
      opensAt: "09:00",
      closesAt: "18:00",
    }),
    "9:00 AM - 6:00 PM",
  );
});

test("hours typed by hand before the picker are kept unless replaced", () => {
  const branch = mapBranchToAddress({
    id: "b1",
    name: "Twacha Clinic",
    type: "clinic",
    operatingHours: "Open round the clock",
    isPrimary: false,
    isActive: true,
    staffCount: 0,
    createdAt: "2026-10-22T09:15:00.000Z",
    updatedAt: "2026-10-22T09:45:00.000Z",
  } as never);
  const values = mapAddressToFormValues(branch);
  assert.equal(values.operatingHours, "Open round the clock");
  assert.equal(
    buildBranchPayload({ ...validBranch, operatingHours: values.operatingHours })
      .operatingHours,
    "Open round the clock",
  );
});

test("branch activity shows the real time, not midnight", () => {
  const address = mapBranchToAddress({
    id: "b1",
    name: "Twacha Clinic",
    type: "clinic",
    isPrimary: false,
    isActive: true,
    staffCount: 0,
    createdAt: "2026-10-22T09:15:00.000Z",
    updatedAt: "2026-10-22T09:45:00.000Z",
  } as never);
  const [created, updated] = buildAddressActivities(address);
  const expected = (iso: string) =>
    new Date(iso).toLocaleString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  assert.equal(created.timestamp, expected("2026-10-22T09:15:00.000Z"));
  assert.equal(updated.timestamp, expected("2026-10-22T09:45:00.000Z"));
});

test("activating or deactivating a branch is confirmed first", () => {
  assert.match(LIST, /setStatusChangeAddress\(row\.original\)/);
  assert.match(LIST, /Deactivate Location/);
  // The menu item itself no longer flips the status.
  const menu = LIST.slice(LIST.indexOf("setStatusChangeAddress(row.original)") - 200);
  assert.doesNotMatch(menu.slice(0, 200), /isActive: !row\.original\.isActive/);
});
