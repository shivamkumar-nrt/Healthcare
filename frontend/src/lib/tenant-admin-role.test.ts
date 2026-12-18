import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isTenantAdminRoleName } from "./tenant-admin-role.ts";

describe("isTenantAdminRoleName", () => {
  test("recognises the current owner role", () => {
    assert.equal(isTenantAdminRoleName("Director"), true);
  });

  test("recognises the names the owner role used to carry", () => {
    // A tenant seeded before a rename still has the old row, and its owner
    // must not lose the screens they own.
    assert.equal(isTenantAdminRoleName("Owner Super Admin"), true);
    assert.equal(isTenantAdminRoleName("Tenant Admin"), true);
  });

  test("ignores case and surrounding whitespace", () => {
    assert.equal(isTenantAdminRoleName("  director  "), true);
    assert.equal(isTenantAdminRoleName("OWNER SUPER ADMIN"), true);
  });

  test("does not mistake Admin for the owner", () => {
    // `Admin` is a distinct role with far narrower rights; treating it as the
    // owner would expose branch creation and clinic address settings to it.
    assert.equal(isTenantAdminRoleName("Admin"), false);
    assert.equal(isTenantAdminRoleName("Floor Manager"), false);
    assert.equal(isTenantAdminRoleName("Doctors"), false);
  });

  test("handles a missing role name", () => {
    assert.equal(isTenantAdminRoleName(null), false);
    assert.equal(isTenantAdminRoleName(undefined), false);
    assert.equal(isTenantAdminRoleName("   "), false);
  });
});
