import assert from "node:assert/strict";
import test from "node:test";
import {
  mapTenantDashboardBranches,
  resolveActiveTenantDashboardBranchId,
} from "./tenant-dashboard-branches.ts";

test("resolveActiveTenantDashboardBranchId returns null when no branches exist", () => {
  assert.equal(resolveActiveTenantDashboardBranchId([]), null);
});

test("resolveActiveTenantDashboardBranchId prefers the newly created branch when provided", () => {
  const branches = mapTenantDashboardBranches([
    { id: "branch-1", name: "HQ", isPrimary: true, code: "HQ" },
    { id: "branch-2", name: "Indiranagar", isPrimary: false, code: "IND" },
  ]);

  assert.equal(
    resolveActiveTenantDashboardBranchId(branches, "branch-1", "branch-2"),
    "branch-2",
  );
});

test("mapTenantDashboardBranches uses child tenant slug from tenant branch records", () => {
  const branches = mapTenantDashboardBranches([
    {
      id: "branch-1",
      name: "Indiranagar",
      isPrimary: false,
      code: "IND",
      slug: "indiranagar",
    },
  ]);

  assert.equal(branches[0]?.childTenantSlug, "indiranagar");
});

test("resolveActiveTenantDashboardBranchId falls back to the primary branch", () => {
  const branches = mapTenantDashboardBranches([
    { id: "branch-1", name: "HQ", isPrimary: true, code: null },
    { id: "branch-2", name: "Indiranagar", isPrimary: false, code: null },
  ]);

  assert.equal(resolveActiveTenantDashboardBranchId(branches), "branch-1");
});

test("resolveActiveTenantDashboardBranchId replaces an unavailable saved branch", () => {
  const branches = mapTenantDashboardBranches([
    { id: "branch-1", name: "HQ", isPrimary: false, code: null },
    { id: "branch-2", name: "Indiranagar", isPrimary: false, code: null },
  ]);

  assert.equal(
    resolveActiveTenantDashboardBranchId(branches, "branch-3"),
    "branch-1",
  );
});
