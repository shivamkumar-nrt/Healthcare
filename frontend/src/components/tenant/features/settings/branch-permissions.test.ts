import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";

const readSource = (fileName: string) =>
  readFileSync(new URL(fileName, import.meta.url), "utf8");

describe("branch permission gates", () => {
  test("branch list gates add, import, edit, status, and delete actions", () => {
    const source = readSource("./TenantAddressesSettings.tsx");

    assert.match(source, /useAuth\(\)/);
    assert.match(source, /tenant:branches:create/);
    assert.match(source, /tenant:branches:import/);
    assert.match(source, /tenant:branches:update/);
    assert.match(source, /tenant:branches:delete/);
    // Resolved through the shared helper rather than a literal role name: the
    // owner role has been renamed twice, and each rename silently locked the
    // owner out of the screens they own.
    assert.match(source, /isTenantAdminRoleName\(user\.role\?\.name\)/);
    assert.match(source, /canCreateBranches\s*\?\s*\{/);
    assert.match(source, /canImportBranches\s*\?\s*\{/);
    assert.match(source, /\{canUpdateBranches && \(/);
    assert.match(source, /\{canDeleteBranches && !row\.original\.isPrimary && \(/);
  });

  test("branch create form blocks direct create access for non-owner users", () => {
    const source = readSource("./BranchFormPage.tsx");

    assert.match(source, /useAuth\(\)/);
    assert.match(source, /tenant:branches:create/);
    assert.match(source, /isTenantAdminRoleName\(user\.role\?\.name\)/);
    assert.match(source, /navigateTo\("\/branches\/branches", \{ replace: true \}\)/);
    assert.match(source, /if \(!canCreateBranches\) \{/);
  });

  test("branch detail page gates edit action by update permission", () => {
    const source = readSource("./ViewAddressPage.tsx");

    assert.match(source, /useAuth\(\)/);
    assert.match(source, /tenant:branches:update/);
    assert.match(source, /canUpdateBranches[\s\S]*\? \[/);
    assert.match(source, /label: "Edit Location"/);
  });
});
