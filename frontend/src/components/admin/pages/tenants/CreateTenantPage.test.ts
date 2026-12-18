import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("tenant create/edit form defaults country to India and keeps industry implicit", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /const DEFAULT_TENANT_COUNTRY = "India"/);
  assert.match(source, /country: DEFAULT_TENANT_COUNTRY/);
  assert.match(source, /industry: DEFAULT_TENANT_INDUSTRY/);
  assert.doesNotMatch(source, /Label htmlFor="industry"/);
  assert.doesNotMatch(source, /watch\("industry"\)/);
});

test("tenant edit redirects to tenants list with one-time refresh token", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(
    source,
    /await tenantsService\.updateTenant\(tenantId, payload\)/,
  );
  assert.match(
    source,
    /router\.push\(`\/tenants\?refresh=\$\{Date\.now\(\)\}`\)/,
  );
});

test("tenant edit header omits reset action", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /\.\.\.\(!isEditMode/);
  assert.match(source, /label: "Reset"/);
});

test("tenant create form requires subscription setup fields", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /subscriptionDurationMonths: isEditMode/);
  assert.match(source, /Subscription duration is required/);
  assert.match(source, /subscriptionPaymentStatus: isEditMode/);
  assert.match(source, /"paid_manual", "pending_payment"/);
  assert.match(source, /Subscription Setup/);
});

test("tenant create duration options are driven by the selected plan", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /durationOptions: item\.durationOptions \?\? \[\]/);
  assert.match(source, /const selectedPlan = plans\.find/);
  assert.match(source, /selectedPlan\?\.durationOptions \?\? \[\]/);
  assert.match(source, /setValue\("subscriptionDurationMonths"/);
});

test("tenant create payload sends subscription fields only for create", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(
    source,
    /await tenantsService\.updateTenant\(tenantId, payload\)/,
  );
  assert.match(source, /await tenantsService\.createTenant\(\{/);
  assert.match(source, /subscriptionDurationMonths,/);
  assert.match(source, /subscriptionPaymentStatus:/);
});

test("tenant edit keeps the saved industry and country and hides other clinics' custom plans", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  assert.match(source, /country: tenant\.profile\?\.country \?\? ""/);
  assert.doesNotMatch(source, /country: tenant\.profile\?\.country \?\? DEFAULT_TENANT_COUNTRY/);
  // Industry only goes out on create.
  assert.match(source, /createTenant\(\{\s+\.\.\.payload,\s+industry: DEFAULT_TENANT_INDUSTRY/);
  assert.match(source, /!item\.tenantName \|\| \(isEditMode && item\.tenantId === tenantId\)/);
});

test("tenant form picks the country from a searchable list", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");
  const combobox = fs.readFileSync(
    path.join(import.meta.dirname, "CountryCombobox.tsx"),
    "utf8",
  );

  assert.match(source, /<CountryCombobox\s+id="country"/);
  assert.match(source, /setValue\("country", value/);
  assert.doesNotMatch(source, /register\("country"\)/);
  assert.match(combobox, /CommandInput/);
  // Saved values outside the list are kept, not blanked.
  assert.match(combobox, /countryOptionsWith\(value\)/);
});

test("a refused subdomain is shown under the Domain field, not only as a toast", () => {
  const filePath = path.join(import.meta.dirname, "CreateTenantPage.tsx");
  const source = fs.readFileSync(filePath, "utf8");

  // "This subdomain belongs to a deleted clinic and cannot be reused." does
  // not contain "slug", so it used to reach the toast only.
  assert.match(
    source,
    /lower\.includes\("slug"\) \|\| lower\.includes\("subdomain"\)\) \{\s+setError\("slug"/,
  );
});
