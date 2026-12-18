import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  addPickedComponents,
  buildTransferTimeline,
  countReceiveDecisions,
  getTransferActions,
  MAX_TRANSFER_ITEMS,
  removePickedComponent,
  TRANSFER_PERMISSIONS,
  TRANSFER_STATUSES,
} from "./transfer.helpers.ts";
import {
  emptyTransferFormValues,
  receiveFormSchema,
  toReceivePayload,
  toTransferCreatePayload,
  toTransferUpdatePayload,
  transferFormSchema,
} from "./transfer.validation.ts";

const ALL_PERMISSIONS = new Set<string>(Object.values(TRANSFER_PERMISSIONS));
const canAll = (slug: string) => ALL_PERMISSIONS.has(slug);
const canOnly = (...slugs: string[]) => (slug: string) => slugs.includes(slug);

const validForm = {
  ...emptyTransferFormValues,
  sourceBloodBankId: "bank-a",
  destinationBloodBankId: "bank-b",
  componentIds: ["c1"],
};

describe("transfer form", () => {
  test("accepts a valid draft", () => {
    assert.equal(transferFormSchema.safeParse(validForm).success, true);
  });

  test("rejects the same source and destination", () => {
    const result = transferFormSchema.safeParse({
      ...validForm,
      destinationBloodBankId: "bank-a",
    });
    assert.equal(result.success, false);
    if (!result.success) {
      const issue = result.error.issues[0];
      assert.deepEqual(issue.path, ["destinationBloodBankId"]);
      assert.match(issue.message, /must be different/);
    }
  });

  test("requires at least one component", () => {
    const result = transferFormSchema.safeParse({ ...validForm, componentIds: [] });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.match(result.error.issues[0].message, /at least one component/);
    }
  });

  test("rejects duplicate components and more than the server limit", () => {
    assert.equal(
      transferFormSchema.safeParse({ ...validForm, componentIds: ["c1", "c1"] }).success,
      false,
    );
    const many = Array.from({ length: MAX_TRANSFER_ITEMS + 1 }, (_, i) => `c${i}`);
    assert.equal(
      transferFormSchema.safeParse({ ...validForm, componentIds: many }).success,
      false,
    );
  });

  test("requires both banks", () => {
    const result = transferFormSchema.safeParse(emptyTransferFormValues);
    assert.equal(result.success, false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path[0]);
      assert.ok(paths.includes("sourceBloodBankId"));
      assert.ok(paths.includes("destinationBloodBankId"));
    }
  });

  test("create payload omits blank optional fields; update never sends the source bank", () => {
    assert.deepEqual(toTransferCreatePayload(validForm), {
      sourceBloodBankId: "bank-a",
      destinationBloodBankId: "bank-b",
      componentIds: ["c1"],
    });
    const update = toTransferUpdatePayload({ ...validForm, reason: "URGENT", remarks: "" });
    assert.equal("sourceBloodBankId" in update, false);
    assert.equal(update.reason, "URGENT");
  });
});

describe("receive form", () => {
  const items = [
    { componentId: "c1", accept: true },
    { componentId: "c2", accept: false },
  ];

  test("needs a location while any item is accepted", () => {
    const result = receiveFormSchema.safeParse({ storageLocationId: "", items });
    assert.equal(result.success, false);
    if (!result.success) {
      assert.deepEqual(result.error.issues[0].path, ["storageLocationId"]);
    }
  });

  test("a location is optional when every item is returned", () => {
    const result = receiveFormSchema.safeParse({
      storageLocationId: "",
      items: items.map((item) => ({ ...item, accept: false })),
    });
    assert.equal(result.success, true);
  });

  test("rejects an empty item list", () => {
    assert.equal(
      receiveFormSchema.safeParse({ storageLocationId: "loc", items: [] }).success,
      false,
    );
  });

  test("builds the payload and counts decisions", () => {
    assert.deepEqual(toReceivePayload({ storageLocationId: "loc", items }), {
      storageLocationId: "loc",
      items,
    });
    assert.deepEqual(countReceiveDecisions(items), { accepted: 1, returned: 1 });
  });
});

describe("transfer actions matrix", () => {
  const expectations: Record<string, string[]> = {
    DRAFT: ["view", "edit", "request", "cancel"],
    REQUESTED: ["view", "approve", "reject", "cancel"],
    APPROVED: ["view", "dispatch", "cancel"],
    DISPATCHED: ["view", "in-transit", "receive", "reject"],
    IN_TRANSIT: ["view", "receive", "reject"],
    RECEIVED: ["view"],
    REJECTED: ["view"],
    CANCELLED: ["view"],
  };

  for (const status of TRANSFER_STATUSES) {
    test(`${status} with every permission`, () => {
      assert.deepEqual(getTransferActions(status, canAll), expectations[status]);
    });
  }

  test("without permissions only view remains", () => {
    for (const status of TRANSFER_STATUSES) {
      assert.deepEqual(getTransferActions(status, () => false), ["view"]);
    }
  });

  test("each permission unlocks only its own actions", () => {
    assert.deepEqual(
      getTransferActions("REQUESTED", canOnly(TRANSFER_PERMISSIONS.approve)),
      ["view", "approve", "reject"],
    );
    assert.deepEqual(
      getTransferActions("APPROVED", canOnly(TRANSFER_PERMISSIONS.update)),
      ["view", "cancel"],
    );
    assert.deepEqual(
      getTransferActions("DISPATCHED", canOnly(TRANSFER_PERMISSIONS.receive)),
      ["view", "receive"],
    );
    assert.deepEqual(
      getTransferActions("DRAFT", canOnly(TRANSFER_PERMISSIONS.create)),
      ["view", "request"],
    );
  });

  test("an unknown status offers nothing but view", () => {
    assert.deepEqual(getTransferActions("MYSTERY", canAll), ["view"]);
  });
});

describe("transfer timeline", () => {
  test("lists only the dates the API returns, oldest first", () => {
    const timeline = buildTransferTimeline({
      status: "IN_TRANSIT",
      createdAt: "2026-01-01T08:00:00Z",
      approvedAt: "2026-01-01T09:00:00Z",
      dispatchedAt: "2026-01-01T10:00:00Z",
      receivedAt: null,
      decisionReason: "ok",
    });
    assert.deepEqual(
      timeline.map((entry) => entry.id),
      ["created", "approved", "dispatched"],
    );
    assert.equal(timeline[1].subtitle, "ok");
    assert.equal(timeline[2].subtitle, "Now in transit");
  });

  test("a draft has just the creation entry", () => {
    const timeline = buildTransferTimeline({
      status: "DRAFT",
      createdAt: "2026-01-01T08:00:00Z",
      approvedAt: null,
      dispatchedAt: null,
      receivedAt: null,
      decisionReason: null,
    });
    assert.equal(timeline.length, 1);
  });
});

describe("item picker helpers", () => {
  const a = { id: "a" };
  const b = { id: "b" };

  test("de-duplicates by id and keeps the first occurrence", () => {
    const next = addPickedComponents([a], [a, b, { id: "b" }]);
    assert.deepEqual(next.map((item) => item.id), ["a", "b"]);
  });

  test("does not mutate its input and respects the cap", () => {
    const current = [a];
    addPickedComponents(current, [b]);
    assert.equal(current.length, 1);
    assert.equal(addPickedComponents([a], [b], 1).length, 1);
  });

  test("removes by id", () => {
    assert.deepEqual(removePickedComponent([a, b], "a"), [b]);
    assert.deepEqual(removePickedComponent([a], "zzz"), [a]);
  });
});
