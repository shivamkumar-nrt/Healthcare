import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  canPopHistory,
  createNavigationHistoryState,
  markHistoryPop,
  recordPathChange,
} from "./tenant-dashboard-history.ts";

describe("navigation history depth", () => {
  test("a freshly opened screen has nothing to pop", () => {
    const state = createNavigationHistoryState();
    recordPathChange(state, "/patients/all-patients/abc");

    assert.equal(canPopHistory(state), false);
  });

  test("each in-app route change adds a step", () => {
    const state = createNavigationHistoryState();
    recordPathChange(state, "/dashboard/overview");
    recordPathChange(state, "/patients/all-patients");
    recordPathChange(state, "/patients/all-patients/abc");

    assert.equal(state.depth, 2);
    assert.equal(canPopHistory(state), true);
  });

  test("re-rendering on the same path does not add a step", () => {
    const state = createNavigationHistoryState();
    recordPathChange(state, "/dashboard/overview");
    recordPathChange(state, "/dashboard/overview");
    recordPathChange(state, "/dashboard/overview");

    assert.equal(state.depth, 0);
  });

  test("a back navigation consumes exactly one step", () => {
    const state = createNavigationHistoryState();
    recordPathChange(state, "/dashboard/overview");
    recordPathChange(state, "/patients/all-patients");
    assert.equal(state.depth, 1);

    markHistoryPop(state);
    recordPathChange(state, "/dashboard/overview");

    assert.equal(state.depth, 0);
    assert.equal(canPopHistory(state), false);
    assert.equal(state.isPopping, false);
  });

  test("depth never goes negative", () => {
    const state = createNavigationHistoryState();
    recordPathChange(state, "/dashboard/overview");

    markHistoryPop(state);
    recordPathChange(state, "/somewhere-else");

    assert.equal(state.depth, 0);
  });

  test("forward navigation after a back is counted again", () => {
    const state = createNavigationHistoryState();
    recordPathChange(state, "/dashboard/overview");
    recordPathChange(state, "/patients/all-patients");
    markHistoryPop(state);
    recordPathChange(state, "/dashboard/overview");
    recordPathChange(state, "/billing/invoices");

    assert.equal(state.depth, 1);
    assert.equal(canPopHistory(state), true);
  });
});
