import test from "node:test";
import assert from "node:assert/strict";
import { buildIssueSchema } from "./issue.validation.ts";
import {
  describeIssueFailure,
  getIssueRowActions,
  ISSUE_PERMISSIONS,
  issueSummaryLine,
  resolveAuthoriserMode,
  toIssuePayload,
} from "./issue.helpers.ts";

const base = {
  reservationId: "r1",
  receivingDepartmentId: "",
  receivedByName: "",
  remarks: "",
  authorizedByUserId: "",
};
const allow = (...slugs: string[]) => (slug: string) => slugs.includes(slug);

test("self authoriser: no staff pick needed", () => {
  assert.equal(buildIssueSchema("self").safeParse(base).success, true);
});

test("pick authoriser: staff member is required", () => {
  const result = buildIssueSchema("pick").safeParse(base);
  assert.equal(result.success, false);
  if (!result.success) {
    assert.equal(result.error.issues[0].path[0], "authorizedByUserId");
  }
  assert.equal(
    buildIssueSchema("pick").safeParse({ ...base, authorizedByUserId: "u2" }).success,
    true,
  );
});

test("reservation is always required and receiver name is bounded", () => {
  assert.equal(
    buildIssueSchema("self").safeParse({ ...base, reservationId: "" }).success,
    false,
  );
  assert.equal(
    buildIssueSchema("self").safeParse({ ...base, receivedByName: "x".repeat(161) })
      .success,
    false,
  );
});

test("authoriser mode follows the issue:approve permission", () => {
  assert.equal(resolveAuthoriserMode(allow(ISSUE_PERMISSIONS.approve)), "self");
  assert.equal(resolveAuthoriserMode(allow(ISSUE_PERMISSIONS.create)), "pick");
});

test("payload omits blanks and the authoriser in self mode", () => {
  const payload = toIssuePayload(
    { ...base, remarks: " urgent ", authorizedByUserId: "u2" },
    "self",
    "key-12345678",
  );
  assert.deepEqual(payload, {
    reservationId: "r1",
    remarks: "urgent",
    idempotencyKey: "key-12345678",
  });
  const picked = toIssuePayload(
    { ...base, receivingDepartmentId: "d1", receivedByName: "Nurse A", authorizedByUserId: "u2" },
    "pick",
    "key-12345678",
  );
  assert.equal(picked.authorizedByUserId, "u2");
  assert.equal(picked.receivingDepartmentId, "d1");
  assert.equal(picked.receivedByName, "Nurse A");
});

test("row actions by status and permission", () => {
  const all = allow(ISSUE_PERMISSIONS.transfusionCreate, ISSUE_PERMISSIONS.returnCreate);
  assert.deepEqual(getIssueRowActions("ISSUED", all), [
    "view",
    "startTransfusion",
    "recordReturn",
  ]);
  assert.deepEqual(getIssueRowActions("TRANSFUSED", all), ["view"]);
  assert.deepEqual(getIssueRowActions("RETURNED", all), ["view"]);
  assert.deepEqual(getIssueRowActions("ISSUED", allow()), ["view"]);
  assert.deepEqual(
    getIssueRowActions("ISSUED", allow(ISSUE_PERMISSIONS.returnCreate)),
    ["view", "recordReturn"],
  );
});

test("summary line and failure mapping", () => {
  assert.equal(
    issueSummaryLine({
      componentNumber: "BB-2026-000123",
      componentCode: "PRBC",
      bloodGroup: "O+",
      requestNumber: "REQ-2026-000045",
    }),
    "Unit BB-2026-000123 · PRBC · O+ for request REQ-2026-000045",
  );
  assert.equal(issueSummaryLine({}), "Unit");
  assert.equal(
    describeIssueFailure("Reservation has expired").title,
    "The reservation is no longer valid",
  );
  assert.equal(
    describeIssueFailure("Reservation is RELEASED and cannot be issued").title,
    "This unit cannot be issued again",
  );
  assert.equal(describeIssueFailure("Boom").message, "Boom");
});
