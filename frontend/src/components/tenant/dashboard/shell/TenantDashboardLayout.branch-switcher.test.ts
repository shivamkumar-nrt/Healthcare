import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const source = readFileSync(
  join(
    process.cwd(),
    "src/components/tenant/dashboard/shell/TenantDashboardLayout.tsx",
  ),
  "utf8",
);

const contextSource = readFileSync(
  join(
    process.cwd(),
    "src/components/tenant/dashboard/tenant-dashboard-context.tsx",
  ),
  "utf8",
);

/*
 * Entering a branch swaps the header switcher for its own name in plain text,
 * and that control is the only way back out — so a branch URL could be entered
 * and never left, on any screen, with nothing on the page to say why.
 */
test("the branch switcher is not swapped for static text inside a branch", () => {
  assert.doesNotMatch(source, /isBranchPath \?[\s\S]{0,400}activeClinic\.name/);
});

test("the switcher itself is still rendered", () => {
  assert.match(source, /Switch Branch/);
  assert.match(source, /onClick=\{\(\) => setActiveBranchId\(clinic\.id\)\}/);
});

/*
 * Selecting a branch is state now, not navigation. It used to rewrite the URL
 * onto a branch-prefixed path — the machinery that made a branch URL a room
 * with no door in the first place.
 */
test("selecting a branch changes state rather than the URL", () => {
  assert.match(contextSource, /window\.localStorage\.setItem\(\s*ACTIVE_BRANCH_STORAGE_KEY/);
  assert.doesNotMatch(contextSource, /childTenantSlug/);
});
