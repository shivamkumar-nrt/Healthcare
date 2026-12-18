import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { normalizeTenantDashboardPath } from "./tenant-dashboard-paths.ts";

describe("normalizeTenantDashboardPath", () => {
  test("normalizes tenant-dashboard prefix only", () => {
    assert.equal(
      normalizeTenantDashboardPath("/tenant-dashboard/team/schedules/create"),
      "/team/schedules/create",
    );
    assert.equal(
      normalizeTenantDashboardPath("/tenant-dashboard"),
      "/dashboard/overview",
    );
  });

  test("leaves an ordinary app path alone", () => {
    assert.equal(
      normalizeTenantDashboardPath("/opd/appointments"),
      "/opd/appointments",
    );
    assert.equal(normalizeTenantDashboardPath(""), "");
  });

  test("adds the leading slash a relative target is missing", () => {
    assert.equal(normalizeTenantDashboardPath("opd/queue"), "/opd/queue");
  });

  test("keeps the query and hash attached", () => {
    assert.equal(
      normalizeTenantDashboardPath("/tenant-dashboard/opd/queue?tab=today#top"),
      "/opd/queue?tab=today#top",
    );
  });

  /*
   * A path segment is never read as a branch any more. It used to be, against
   * an allowlist of every module name kept in three separate copies — and a
   * module missing from one of them was taken for a branch slug and stripped,
   * walking the user out of the app onto the public clinic site.
   */
  test("does not strip a leading segment it does not recognise", () => {
    assert.equal(
      normalizeTenantDashboardPath("/mgroad/opd/appointments"),
      "/mgroad/opd/appointments",
    );
  });
});
