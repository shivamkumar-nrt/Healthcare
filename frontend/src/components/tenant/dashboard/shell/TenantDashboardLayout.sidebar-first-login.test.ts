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

/** The dependency array of the hook that assigns `name`. */
function depsOf(name: string): string[] {
  const start = source.indexOf(`const ${name} = useMemo(`);
  assert.ok(start >= 0, `${name} not found`);
  const close = source.indexOf("\n  );", start);
  const body = source.slice(start, close);
  const deps = body.slice(body.lastIndexOf("["), body.lastIndexOf("]") + 1);
  return deps
    .replace(/[[\]\s]/g, "")
    .split(",")
    .filter(Boolean);
}

// On a fresh login the layout mounts before the navigation manifest arrives.
// A memo keyed only on `isDoctorUser` kept the empty first list for every
// non-doctor, so the left sidebar stayed blank until a page reload.
test("the sidebar rebuilds when the manifest arrives after first login", () => {
  const roleAdjusted = depsOf("roleAdjustedSidebarModules");
  for (const dep of ["access", "isDoctorUser", "sidebarModules"]) {
    assert.ok(roleAdjusted.includes(dep), `roleAdjustedSidebarModules: ${dep}`);
  }
  assert.ok(depsOf("permissionScopedSidebarModules").includes("access"));
  assert.ok(depsOf("sidebarModules").includes("access"));
});
