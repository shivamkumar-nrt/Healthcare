import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildDisposalTimeline,
  DISPOSAL_PERMISSIONS,
  DISPOSAL_STATUSES,
  getDisposalActions,
  isDisposalClosed,
  selectTimelineItems,
  type DisposalTimelineApiEntry,
} from "./disposal.helpers.ts";
import {
  disposalRequestSchema,
  emptyDisposalRequestValues,
  toDisposalPayload,
} from "./disposal.validation.ts";

const all = new Set<string>(Object.values(DISPOSAL_PERMISSIONS));
const canAll = (slug: string) => all.has(slug);
const canOnly = (...slugs: string[]) => (slug: string) => slugs.includes(slug);

describe("disposal request form", () => {
  test("component mode needs a component and a reason", () => {
    const result = disposalRequestSchema.safeParse(emptyDisposalRequestValues);
    assert.equal(result.success, false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path[0]);
      assert.ok(paths.includes("componentId"));
      assert.ok(paths.includes("reasonCode"));
      assert.ok(!paths.includes("unitId"));
    }
  });

  test("unit mode needs a unit, not a component", () => {
    const result = disposalRequestSchema.safeParse({
      ...emptyDisposalRequestValues,
      kind: "unit",
      reasonCode: "EXPIRED",
    });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.deepEqual(result.error.issues.map((issue) => issue.path[0]), ["unitId"]);
    }
  });

  test("limits category and remarks length", () => {
    const base = { ...emptyDisposalRequestValues, componentId: "c1", reasonCode: "EXPIRED" };
    assert.equal(
      disposalRequestSchema.safeParse({ ...base, category: "x".repeat(81) }).success,
      false,
    );
    assert.equal(
      disposalRequestSchema.safeParse({ ...base, remarks: "x".repeat(2001) }).success,
      false,
    );
    assert.equal(disposalRequestSchema.safeParse(base).success, true);
  });

  test("sends exactly one of componentId and unitId", () => {
    const component = toDisposalPayload({
      ...emptyDisposalRequestValues,
      componentId: "c1",
      unitId: "stale-unit",
      reasonCode: "EXPIRED",
    });
    assert.deepEqual(component, { componentId: "c1", reasonCode: "EXPIRED" });
    const unit = toDisposalPayload({
      ...emptyDisposalRequestValues,
      kind: "unit",
      componentId: "stale",
      unitId: "u1",
      reasonCode: "REACTIVE",
      category: "Lab",
      remarks: "Reactive screen",
    });
    assert.deepEqual(unit, {
      unitId: "u1",
      reasonCode: "REACTIVE",
      category: "Lab",
      remarks: "Reactive screen",
    });
  });
});

describe("disposal actions matrix", () => {
  const expectations: Record<string, string[]> = {
    PENDING: ["view", "review", "approve", "reject", "cancel"],
    UNDER_REVIEW: ["view", "approve", "reject", "cancel"],
    APPROVED: ["view", "execute", "cancel"],
    REJECTED: ["view"],
    DISPOSED: ["view"],
    CANCELLED: ["view"],
  };

  for (const status of DISPOSAL_STATUSES) {
    test(`${status} with every permission`, () => {
      assert.deepEqual(getDisposalActions(status, canAll), expectations[status]);
    });
  }

  test("closed statuses are read-only", () => {
    for (const status of ["DISPOSED", "REJECTED", "CANCELLED"]) {
      assert.equal(isDisposalClosed(status), true);
      assert.deepEqual(getDisposalActions(status, canAll), ["view"]);
    }
    assert.equal(isDisposalClosed("PENDING"), false);
  });

  test("no permission leaves only view", () => {
    for (const status of DISPOSAL_STATUSES) {
      assert.deepEqual(getDisposalActions(status, () => false), ["view"]);
    }
  });

  test("review, approve, execute and cancel follow their own permissions", () => {
    assert.deepEqual(
      getDisposalActions("PENDING", canOnly(DISPOSAL_PERMISSIONS.review)),
      ["view", "review"],
    );
    assert.deepEqual(
      getDisposalActions("UNDER_REVIEW", canOnly(DISPOSAL_PERMISSIONS.review)),
      ["view"],
    );
    assert.deepEqual(
      getDisposalActions("APPROVED", canOnly(DISPOSAL_PERMISSIONS.execute)),
      ["view", "execute"],
    );
    // The requester (create permission) can cancel an open disposal but not approve it.
    assert.deepEqual(
      getDisposalActions("PENDING", canOnly(DISPOSAL_PERMISSIONS.create)),
      ["view", "cancel"],
    );
    assert.deepEqual(
      getDisposalActions("APPROVED", canOnly(DISPOSAL_PERMISSIONS.approve)),
      ["view", "cancel"],
    );
  });
});

describe("disposal timeline", () => {
  const entries: DisposalTimelineApiEntry[] = [
    { source: "EVENT", type: "COLLECTED", at: "2026-01-01T08:00:00Z", fromStatus: null, toStatus: "COLLECTED" },
    { source: "EVENT", type: "EXPIRED", at: "2026-01-05T08:00:00Z", fromStatus: "AVAILABLE", toStatus: "EXPIRED" },
    { source: "EVENT", type: "DISPOSAL_REQUESTED", at: "2026-01-06T08:00:00Z", fromStatus: "EXPIRED", toStatus: "DISPOSAL_PENDING" },
    { source: "DISPOSAL", type: "REQUESTED", at: "2026-01-06T08:00:00Z", fromStatus: null, toStatus: null },
    { source: "DISPOSAL", type: "REVIEWED", at: "2026-01-07T08:00:00Z", fromStatus: null, toStatus: null },
    { source: "DISPOSAL", type: "APPROVED", at: "2026-01-08T08:00:00Z", fromStatus: null, toStatus: null },
    { source: "EVENT", type: "DISPOSED", at: "2026-01-09T08:00:00Z", fromStatus: "DISPOSAL_PENDING", toStatus: "DISPOSED" },
    { source: "DISPOSAL", type: "DISPOSED", at: "2026-01-09T08:00:01Z", fromStatus: null, toStatus: null },
  ];

  test("drops unit events that a milestone already covers", () => {
    const timeline = buildDisposalTimeline(entries);
    const titles = timeline.map((item) => item.title);
    assert.equal(titles.filter((title) => title === "Disposal requested").length, 1);
    assert.equal(titles.filter((title) => title === "Disposed").length, 1);
  });

  test("is ordered oldest first", () => {
    const timeline = buildDisposalTimeline([...entries].reverse());
    const times = timeline.map((item) => item.at);
    assert.deepEqual(times, [...times].sort());
  });

  test("hides unrelated unit history unless asked", () => {
    const timeline = buildDisposalTimeline(entries);
    const steps = selectTimelineItems(timeline, false).map((item) => item.title);
    assert.deepEqual(steps, ["Disposal requested", "Reviewed", "Approved", "Disposed"]);
    const full = selectTimelineItems(timeline, true).map((item) => item.title);
    assert.ok(full.includes("Collected"));
    assert.ok(full.includes("Expired"));
    assert.equal(full.length, 6);
  });

  test("shows a rejection with the decision reason", () => {
    const timeline = buildDisposalTimeline(
      [
        { source: "DISPOSAL", type: "REQUESTED", at: "2026-02-01T08:00:00Z", fromStatus: null, toStatus: null },
        { source: "EVENT", type: "DISPOSAL_REJECTED", at: "2026-02-02T08:00:00Z", fromStatus: "DISPOSAL_PENDING", toStatus: "AVAILABLE" },
      ],
      "Still within shelf life",
    );
    const last = timeline[timeline.length - 1];
    assert.equal(last.title, "Disposal rejected");
    assert.equal(last.subtitle, "Still within shelf life");
    assert.equal(last.tone, "danger");
  });

  test("an empty timeline stays empty", () => {
    assert.deepEqual(buildDisposalTimeline([]), []);
  });
});
