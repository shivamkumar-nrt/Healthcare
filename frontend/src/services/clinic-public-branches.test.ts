import assert from "node:assert/strict";
import test from "node:test";
import {
  buildDirectionsUrl,
  pickPrimaryBranch,
  type PublicClinicBranch,
} from "./clinic-public.service.ts";

const branch = (overrides: Partial<PublicClinicBranch> = {}): PublicClinicBranch => ({
  name: "Main Branch",
  address: "12 MG Road, Indore - 452001",
  phone: "+91 98765 43210",
  email: null,
  operatingHours: "Mon - Sat: 9:00 AM - 8:00 PM",
  isPrimary: false,
  ...overrides,
});

test("pickPrimaryBranch prefers the primary branch", () => {
  const primary = branch({ name: "City Centre", isPrimary: true });
  assert.equal(pickPrimaryBranch([branch(), primary]), primary);
});

test("pickPrimaryBranch falls back to the first branch, then null", () => {
  const first = branch({ name: "First" });
  assert.equal(pickPrimaryBranch([first, branch({ name: "Second" })]), first);
  assert.equal(pickPrimaryBranch([]), null);
});

test("buildDirectionsUrl searches the branch name and address on Google Maps", () => {
  const url = buildDirectionsUrl(branch());
  assert.equal(
    url,
    "https://www.google.com/maps/search/?api=1&query=" +
      encodeURIComponent("Main Branch, 12 MG Road, Indore - 452001"),
  );
});

test("buildDirectionsUrl gives nothing without an address", () => {
  assert.equal(buildDirectionsUrl(branch({ address: null })), null);
});
