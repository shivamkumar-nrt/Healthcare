import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("tenant detail overview formats storage from the plan limit", () => {
  const filePath = path.join(import.meta.dirname, "ViewTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const formatPlanStorage = /);
  assert.match(
    source,
    /storageLimitGb < 0 \? "Unlimited" : `\$\{storageLimitGb\} GB`/,
  );
  assert.match(
    source,
    /storage: formatPlanStorage\(tenantData\.plan\?\.storageLimitGb\)/,
  );
  assert.doesNotMatch(source, /storage: "Unlimited"/);
});

/*
 * QA (A13) asked for the Edit Tenant button to come off the read-only detail
 * page. Editing stays one click away in the Tenants list row actions.
 */
test("tenant detail page is read-only; editing is offered from the tenants list", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "ViewTenantPage.tsx"),
    "utf8",
  );
  const list = fs.readFileSync(
    path.join(import.meta.dirname, "TenantsPage.tsx"),
    "utf8",
  );

  assert.doesNotMatch(source, /Edit Tenant/);
  assert.doesNotMatch(source, /\/edit`/);
  assert.match(list, /router\.push\(`\/tenants\/\$\{row\.original\.id\}\/edit`\)/);
  assert.match(list, /Edit Tenant/);
});

test("tenant detail shows real last activity and a working breadcrumb", () => {
  const filePath = path.join(import.meta.dirname, "ViewTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /lastActive: tenantData\.lastActiveAt/);
  assert.doesNotMatch(source, /lastActive: formatDate\(tenantData\.updatedAt\)/);
  assert.doesNotMatch(source, /console\.log\("Navigate to Tenants"\)/);
});
