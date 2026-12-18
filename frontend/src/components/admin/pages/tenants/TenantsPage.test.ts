import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("tenants list observes refresh query token when fetching tenants", () => {
  const filePath = path.join(import.meta.dirname, "TenantsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /useSearchParams/);
  assert.match(source, /const refreshToken = searchParams\.get\("refresh"\) \?\? ""/);
  assert.match(source, /\}, \[fetchTenants, refreshToken\]\)/);
});

test("tenant quick view formats storage from the plan limit", () => {
  const filePath = path.join(import.meta.dirname, "TenantsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const formatPlanStorage = /);
  assert.match(source, /storageLimitGb < 0 \? "Unlimited" : `\$\{storageLimitGb\} GB`/);
  assert.match(source, /storage: formatPlanStorage\(tenant\.plan\?\.storageLimitGb\)/);
  assert.doesNotMatch(source, /storage: "Unlimited"/);
});

test("tenant actions can suspend and reactivate tenants from the row menu", () => {
  const filePath = path.join(import.meta.dirname, "TenantsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const handleTenantStatusChange = async/);
  assert.match(source, /await tenantsService\.updateTenant\(tenant\.id, \{ status: nextStatus \}\)/);
  assert.match(source, /row\.original\.status === "suspended"\s+\? "active"\s+:\s+"suspended"/);
  assert.match(source, /tenant\.status === "suspended"\s+\? "active"\s+:\s+"suspended"/);
  assert.match(source, /\? "Reactivate Tenant"\s+:\s+"Suspend Tenant"/);
  assert.doesNotMatch(source, /<DropdownMenuItem disabled>\s*<Ban[\s\S]*?Suspend Tenant/);
});

test("tenants list can show deleted tenants and offers no changes for them", () => {
  const filePath = path.join(import.meta.dirname, "TenantsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /TENANT_STATUS_FILTER_OPTIONS\.map/);
  assert.doesNotMatch(source, /<SelectItem value="trial">/);
  assert.match(source, /deleted: \{\s+variant: "destructive"/);
  assert.match(source, /canTenantUpdate && row\.original\.status !== "deleted"/);
  assert.match(source, /canTenantDelete && row\.original\.status !== "deleted"/);
  assert.match(source, /canTenantUpdate && tenant\.status !== "deleted"/);
  assert.match(source, /canTenantDelete && tenant\.status !== "deleted"/);
});

test("tenant details page shows a deleted tenant as deleted and offers no Edit", () => {
  const filePath = path.join(import.meta.dirname, "ViewTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /deleted: \{\s+variant: "destructive"/);
  // The detail page has no Edit at all now (A13); see ViewTenantPage.test.ts.
  assert.doesNotMatch(source, /Edit Tenant/);
});

test("tenant list shows each tenant's plan storage and real last activity", () => {
  const filePath = path.join(import.meta.dirname, "TenantsPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /\{formatPlanStorage\(row\.original\.plan\?\.storageLimitGb\)\}/);
  assert.doesNotMatch(source, /accessorFn: \(\) => 0,\s+id: "storage"/);
  assert.match(source, /formatLastActive\(row\.original\.lastActiveAt\)/);
  assert.match(source, /lastActive: formatLastActive\(tenant\.lastActiveAt\)/);
  assert.doesNotMatch(source, /"TODO"/);
});
