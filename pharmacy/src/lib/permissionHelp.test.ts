import assert from "node:assert/strict";
import test from "node:test";

import { GRANT_PATHS, permissionHelp } from "./permissionHelp";

/**
 * A withheld action says which checkbox grants it.
 *
 * The API answers a missing permission with "Permission denied" and nothing
 * else; the 18 Sep audit found screens offering actions their role could not
 * perform, and no way for the operator to find out why.
 */

test("names the role, the action and the place in the role editor", () => {
  assert.equal(
    permissionHelp("record money received", "Pharmacist", ["tenant:pharmacy.billing:payment"]),
    "The Pharmacist role cannot record money received. An admin can allow it in " +
      "Team → Roles → edit Pharmacist → Pharmacy → Pharmacy Billing → Payment.",
  );
});

test("offers every permission the API would accept, as alternatives", () => {
  const help = permissionHelp("see the audit trail", "Reception", [
    "tenant:pharmacy.accounting:read",
    "tenant:pharmacy.inventory:stock",
  ]);
  assert.match(help, /Pharmacy Accounting → Read, or Team → Roles → edit Reception → Pharmacy → Pharmacy Inventory → Stock\.$/);
});

test("still says where to look for a permission it has no path for", () => {
  assert.equal(
    permissionHelp("do this", null, ["tenant:unknown:thing"]),
    "Your role cannot do this. An admin can allow it in Team → Roles.",
  );
});

test("every path follows the role editor's module → group → action shape", () => {
  for (const [slug, path] of Object.entries(GRANT_PATHS)) {
    assert.equal(path.split(" → ").length, 3, slug);
  }
});
