import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { TENANT_MODULE_PATH_SEGMENTS } from "./tenant-module-segments.ts";
import { TEST_MANIFEST } from "./__fixtures__/test-manifest.ts";

/**
 * The hazard this file was written for, and the check that it is gone.
 *
 * Three separate lists used to decide whether the first segment of a URL was a
 * module or a branch slug. A module missing from one of them was not refused —
 * it was taken for a branch name and **stripped**, so `/procedure-master/rooms`
 * became `/rooms`, a public clinic page. The user was walked out of the
 * application onto the marketing site, and nothing raised an error: not the
 * router, not the route guard, not the API.
 *
 * A branch no longer owns a URL segment, so no path is guessed at and there are
 * no lists to keep in step. What is left to protect is that nothing quietly
 * reintroduces one.
 */

const read = (relative: string) =>
  fs.readFileSync(path.join(import.meta.dirname, relative), "utf8");

const OWNERS: Array<[string, string]> = [
  ["client-api", "./client-api.ts"],
  ["proxy", "../proxy.ts"],
  ["tenant-dashboard-paths", "../components/tenant/dashboard/tenant-dashboard-paths.ts"],
];

describe("no path segment is guessed at any more", () => {
  for (const [name, relative] of OWNERS) {
    test(`${name} keeps no reserved-segment allowlist`, () => {
      assert.doesNotMatch(read(relative), /RESERVED_TENANT_PATH_SEGMENTS/);
    });
  }

  test("the shared module list still matches the manifest", () => {
    const segments: readonly string[] = TENANT_MODULE_PATH_SEGMENTS;
    for (const moduleEntry of TEST_MANIFEST.modules) {
      assert.ok(
        segments.includes(moduleEntry.id),
        `${moduleEntry.id} is missing from TENANT_MODULE_PATH_SEGMENTS`,
      );
    }
  });
});
