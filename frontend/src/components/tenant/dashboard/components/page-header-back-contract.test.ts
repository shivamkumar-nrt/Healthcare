import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const headerPath = path.join(import.meta.dirname, "PageHeader.tsx");
const contextPath = path.join(
  import.meta.dirname,
  "..",
  "tenant-dashboard-context.tsx",
);

test("page header renders a back control on desktop and mobile", () => {
  const source = fs.readFileSync(headerPath, "utf8");

  assert.match(source, /ArrowLeft/);
  assert.match(source, /aria-label="Back"/);
  // One instance in each layout branch.
  assert.equal((source.match(/<BackButton/g) ?? []).length, 2);
  // Screens that are a workspace root can opt out.
  assert.match(source, /showBack = true/);
});

test("back falls back to the parent breadcrumb when there is no in-app history", () => {
  const source = fs.readFileSync(headerPath, "utf8");

  // The last breadcrumb is the current page, so the parent is the closest
  // clickable one before it.
  assert.match(source, /breadcrumbs\s*\n?\s*\.slice\(0, -1\)/);
  assert.match(source, /goBack\(parentBreadcrumb\?\.onClick\)/);
});

test("page header does not crash outside the dashboard shell", () => {
  const source = fs.readFileSync(headerPath, "utf8");

  assert.match(source, /useOptionalTenantDashboardContext/);
  assert.doesNotMatch(source, /useTenantDashboardContext\(\)/);
});

test("dashboard context exposes goBack backed by tracked in-app depth", () => {
  const source = fs.readFileSync(contextPath, "utf8");

  assert.match(source, /goBack: \(fallback\) => \{/);
  assert.match(source, /canPopHistory\(navigationHistory\.current\)/);
  assert.match(source, /markHistoryPop\(navigationHistory\.current\)/);
  // Depth comes from tracked route changes, never from the raw browser stack
  // (which counts pre-app entries and could navigate the user out of the app).
  assert.match(source, /recordPathChange\(navigationHistory\.current, pathname\)/);
  assert.doesNotMatch(source, /=\s*window\.history\.length/);
});

test("filter panel starts from the stored preference and reacts to it changing", () => {
  const source = fs.readFileSync(headerPath, "utf8");

  assert.match(source, /useState\(\(\) =>\s*readFilterPanelPreference\(/);
  assert.doesNotMatch(source, /useState\(false\);\s*\n\s*const pinToggleHandler/);
  // Changing the setting applies without a reload.
  assert.match(source, /event\.key !== FILTER_PANEL_PREFERENCE_KEY/);
  assert.match(source, /setIsFilterOpen\(event\.newValue !== "false"\)/);
});

test("general settings exposes the filter default as a setting", () => {
  const settingsPath = path.join(
    import.meta.dirname,
    "..",
    "..",
    "features",
    "settings",
    "TenantGeneralSettings.tsx",
  );
  const source = fs.readFileSync(settingsPath, "utf8");

  assert.match(source, /function FilterPanelDefaultToggle\(\)/);
  assert.match(source, /<FilterPanelDefaultToggle \/>/);
  assert.match(source, /writeFilterPanelPreference\(next, window\.localStorage\)/);
  // The change is broadcast so mounted headers pick it up immediately.
  assert.match(source, /key: FILTER_PANEL_PREFERENCE_KEY/);
});
