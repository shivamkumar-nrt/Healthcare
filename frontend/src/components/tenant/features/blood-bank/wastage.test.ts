import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  getWastageActions,
  localDateTimeToIso,
  toLocalDateTimeInput,
  WASTAGE_PERMISSIONS,
  WASTAGE_STATUSES,
} from "./wastage.helpers.ts";
import {
  emptyWastageFormValues,
  toWastagePayload,
  wastageFormSchema,
} from "./wastage.validation.ts";

const past = toLocalDateTimeInput(new Date(Date.now() - 3_600_000));
const manual = {
  ...emptyWastageFormValues,
  bloodBankId: "bank-1",
  componentCode: "PRBC",
  bloodGroup: "O+",
  volumeMl: "250",
  reasonCode: "SPILLAGE",
  wastedAt: past,
};

function issuePaths(values: unknown): string[] {
  const result = wastageFormSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((issue) => String(issue.path[0]));
}

describe("wastage form", () => {
  test("accepts a manual entry", () => {
    assert.deepEqual(issuePaths(manual), []);
  });

  test("manual entry needs bank, code, group and volume", () => {
    const paths = issuePaths({
      ...emptyWastageFormValues,
      reasonCode: "SPILLAGE",
      wastedAt: past,
    });
    for (const field of ["bloodBankId", "componentCode", "bloodGroup", "volumeMl"]) {
      assert.ok(paths.includes(field), `expected ${field}`);
    }
  });

  test("a picked component supplies bank, code, group and volume", () => {
    const values = {
      ...emptyWastageFormValues,
      componentId: "comp-1",
      reasonCode: "SPILLAGE",
      wastedAt: past,
    };
    assert.deepEqual(issuePaths(values), []);
    assert.deepEqual(toWastagePayload(values), {
      componentId: "comp-1",
      reasonCode: "SPILLAGE",
      wastedAt: new Date(past).toISOString(),
    });
  });

  test("requires a reason and a time", () => {
    const paths = issuePaths({ ...manual, reasonCode: "", wastedAt: "" });
    assert.ok(paths.includes("reasonCode"));
    assert.ok(paths.includes("wastedAt"));
  });

  test("refuses a future time but tolerates a minute of clock skew", () => {
    const future = toLocalDateTimeInput(new Date(Date.now() + 3_600_000));
    assert.deepEqual(issuePaths({ ...manual, wastedAt: future }), ["wastedAt"]);
    const nearlyNow = toLocalDateTimeInput(new Date(Date.now() + 60_000));
    assert.deepEqual(issuePaths({ ...manual, wastedAt: nearlyNow }), []);
  });

  test("volume must be a whole number between 1 and 5000", () => {
    for (const volumeMl of ["0", "5001", "12.5", "abc", "-4"]) {
      assert.deepEqual(issuePaths({ ...manual, volumeMl }), ["volumeMl"], volumeMl);
    }
    assert.deepEqual(issuePaths({ ...manual, volumeMl: "5000" }), []);
  });

  test("manual payload carries optional link and remarks only when filled", () => {
    const payload = toWastagePayload({ ...manual, disposalId: "disp-1", remarks: "Dropped" });
    assert.equal(payload.disposalId, "disp-1");
    assert.equal(payload.remarks, "Dropped");
    assert.equal(payload.volumeMl, 250);
    assert.equal("disposalId" in toWastagePayload(manual), false);
  });
});

describe("wastage actions matrix", () => {
  const canApprove = (slug: string) => slug === WASTAGE_PERMISSIONS.approve;

  test("a recorded entry can be approved or rejected by an approver", () => {
    assert.deepEqual(getWastageActions("RECORDED", canApprove), ["approve", "reject"]);
  });

  test("decided entries are read-only", () => {
    for (const status of WASTAGE_STATUSES.filter((s) => s !== "RECORDED")) {
      assert.deepEqual(getWastageActions(status, canApprove), []);
    }
  });

  test("without the approve permission nothing is offered", () => {
    for (const status of WASTAGE_STATUSES) {
      assert.deepEqual(getWastageActions(status, () => false), []);
      assert.deepEqual(
        getWastageActions(status, (slug) => slug === WASTAGE_PERMISSIONS.create),
        [],
      );
    }
  });
});

describe("date-time helpers", () => {
  test("round-trips local input to an ISO instant", () => {
    const input = "2026-03-04T10:30";
    assert.equal(localDateTimeToIso(input), new Date(input).toISOString());
    assert.equal(localDateTimeToIso(""), null);
    assert.equal(localDateTimeToIso("not a date"), null);
  });

  test("formats a date for a datetime-local input", () => {
    assert.equal(toLocalDateTimeInput(new Date(2026, 0, 5, 7, 4)), "2026-01-05T07:04");
  });
});
