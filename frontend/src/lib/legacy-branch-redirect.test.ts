import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { TENANT_MODULE_PATH_SEGMENTS } from "./tenant-module-segments.ts";

const proxySource = fs.readFileSync(
  path.join(import.meta.dirname, "../proxy.ts"),
  "utf8",
);

/**
 * The one piece of branch-slug handling that survives, and the shape of it.
 *
 * Links to `/mg-road/opd/queue` were shared before branch URLs went away, so
 * they still have to land on `/opd/queue`. What matters is *how* it decides: a
 * positive test — the second segment must be a real module — rather than the
 * negative one it replaces, which asked whether the first segment was absent
 * from an allowlist of module names kept in three separate copies. A module
 * missing from any one of them was read as a branch and stripped, walking the
 * user out of the app onto the public clinic site with nothing raising an error.
 */
test("the legacy redirect recognises a branch prefix by the module after it", () => {
  assert.match(proxySource, /resolveLegacyBranchPrefixRedirect/);
  assert.match(proxySource, /moduleSegments\.includes\(second\)/);
  assert.match(proxySource, /NextResponse\.redirect\(target, 308\)/);
});

// Re-derived here so the rule is checked rather than only described.
function resolveLegacyBranchPrefixRedirect(pathname: string): string | null {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length < 2) {
    return null;
  }

  const moduleSegments: readonly string[] = TENANT_MODULE_PATH_SEGMENTS;
  const [first, second] = segments;
  if (
    moduleSegments.includes(first) ||
    !moduleSegments.includes(second)
  ) {
    return null;
  }

  return `/${segments.slice(1).join("/")}`;
}

test("drops a branch prefix that sits in front of a module", () => {
  assert.equal(
    resolveLegacyBranchPrefixRedirect("/mg-road/opd/appointments"),
    "/opd/appointments",
  );
});

test("leaves an ordinary module path alone", () => {
  assert.equal(resolveLegacyBranchPrefixRedirect("/opd/appointments"), null);
  assert.equal(resolveLegacyBranchPrefixRedirect("/dashboard/overview"), null);
});

// The failure mode of the old negative test: an unrecognised first segment was
// stripped on sight. Here it is only stripped when a module follows it.
test("leaves a path alone when nothing that follows is a module", () => {
  assert.equal(resolveLegacyBranchPrefixRedirect("/about/clinic"), null);
  assert.equal(resolveLegacyBranchPrefixRedirect("/login"), null);
  assert.equal(resolveLegacyBranchPrefixRedirect("/doctors/dr-richa"), null);
});
