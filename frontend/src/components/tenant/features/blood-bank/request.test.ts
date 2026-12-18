import test from "node:test";
import assert from "node:assert/strict";
import {
  dayRangeToIso,
  getRequestActions,
  requestProgress,
  requiredAtTone,
} from "./request.helpers.ts";
import {
  buildRequestFormSchema,
  reasonSchema,
  toCreateRequestPayload,
  toUpdateRequestPayload,
} from "./request.validation.ts";
import {
  crossMatchCreateSchema,
  crossMatchResultSchema,
  reservationCreateSchema,
} from "./crossmatch.validation.ts";
import { getCrossMatchActions } from "./crossmatch.helpers.ts";
import {
  canReserve,
  getReservationActions,
  reservationExpiryTone,
} from "./reservation.helpers.ts";

const NOW = new Date("2026-10-05T10:00:00Z");
const schema = buildRequestFormSchema(() => NOW.getTime());

const validForm = {
  patientId: "p-1",
  encounterType: "IPD",
  encounterId: "",
  bloodBankId: "",
  departmentId: "",
  wardName: "",
  bedLabel: "",
  doctorUserId: "",
  componentCode: "PRBC",
  bloodGroup: "O+",
  quantity: "2",
  priority: "URGENT",
  requiredAt: "2026-10-06T10:00",
  clinicalIndication: "",
  notes: "",
  submit: false,
};

const grant = (...slugs: string[]) => (slug: string) => slugs.includes(slug);
const UPDATE = "tenant:blood_bank.request:update";
const APPROVE = "tenant:blood_bank.request:approve";

test("request form: a complete form passes", () => {
  assert.equal(schema.safeParse(validForm).success, true);
});

test("request form: patient, component, group and priority are required", () => {
  for (const field of ["patientId", "componentCode", "bloodGroup", "priority"] as const) {
    const result = schema.safeParse({ ...validForm, [field]: "" });
    assert.equal(result.success, false, field);
  }
});

test("request form: quantity must be a whole number of at least 1", () => {
  for (const bad of ["", "0", "-1", "1.5", "two"]) {
    assert.equal(schema.safeParse({ ...validForm, quantity: bad }).success, false, bad);
  }
  assert.equal(schema.safeParse({ ...validForm, quantity: "1" }).success, true);
});

test("request form: required-at cannot be in the past", () => {
  const past = schema.safeParse({ ...validForm, requiredAt: "2020-01-01T00:00" });
  assert.equal(past.success, false);
  assert.match(String(past.error?.issues[0]?.message), /past/);
  assert.equal(schema.safeParse({ ...validForm, requiredAt: "" }).success, false);
  assert.equal(schema.safeParse({ ...validForm, requiredAt: "not-a-date" }).success, false);
});

test("request form: rejects an unknown blood group or encounter type and oversized text", () => {
  assert.equal(schema.safeParse({ ...validForm, bloodGroup: "Z+" }).success, false);
  assert.equal(schema.safeParse({ ...validForm, encounterType: "HOME" }).success, false);
  assert.equal(schema.safeParse({ ...validForm, notes: "x".repeat(2001) }).success, false);
  assert.equal(schema.safeParse({ ...validForm, wardName: "x".repeat(81) }).success, false);
  assert.equal(schema.safeParse({ ...validForm, bedLabel: "x".repeat(41) }).success, false);
});

test("create payload: omits blanks, sends numbers and the idempotency key", () => {
  const payload = toCreateRequestPayload(
    { ...validForm, encounterType: "", submit: true },
    "key-12345678",
  );
  assert.equal(payload.quantity, 2);
  assert.equal(payload.encounterType, undefined);
  assert.equal(payload.departmentId, undefined);
  assert.equal(payload.submit, true);
  assert.equal(payload.idempotencyKey, "key-12345678");
  assert.equal(payload.requiredAt, new Date("2026-10-06T10:00").toISOString());
});

test("update payload: never carries the patient, submit flag or key", () => {
  const payload = toUpdateRequestPayload(validForm) as Record<string, unknown>;
  assert.equal("patientId" in payload, false);
  assert.equal("submit" in payload, false);
  assert.equal("idempotencyKey" in payload, false);
});

test("reason: 3 to 1000 characters after trimming", () => {
  assert.equal(reasonSchema.safeParse({ reason: "  " }).success, false);
  assert.equal(reasonSchema.safeParse({ reason: "ab" }).success, false);
  assert.equal(reasonSchema.safeParse({ reason: "abc" }).success, true);
  assert.equal(reasonSchema.safeParse({ reason: "x".repeat(1001) }).success, false);
});

test("cross-match forms: sample reference, result and reservation pick are validated", () => {
  assert.equal(
    crossMatchCreateSchema.safeParse({ requestId: "r", componentId: "c", sampleReference: " " })
      .success,
    false,
  );
  assert.equal(
    crossMatchCreateSchema.safeParse({ requestId: "r", componentId: "", sampleReference: "S1" })
      .success,
    false,
  );
  assert.equal(
    crossMatchCreateSchema.safeParse({ requestId: "r", componentId: "c", sampleReference: "S1" })
      .success,
    true,
  );
  assert.equal(crossMatchResultSchema.safeParse({ status: "PENDING", remarks: "" }).success, false);
  assert.equal(
    crossMatchResultSchema.safeParse({ status: "COMPATIBLE", remarks: "x".repeat(2001) }).success,
    false,
  );
  assert.equal(
    crossMatchResultSchema.safeParse({ status: "INCOMPATIBLE", remarks: "agglutination" }).success,
    true,
  );
  assert.equal(
    reservationCreateSchema.safeParse({ requestId: "r", crossMatchId: "" }).success,
    false,
  );
});

test("request actions: status matrix with full permissions", () => {
  const all = grant(UPDATE, APPROVE);
  assert.deepEqual(getRequestActions("DRAFT", all), ["view", "edit", "submit", "cancel"]);
  assert.deepEqual(getRequestActions("SUBMITTED", all), [
    "view",
    "acknowledge",
    "approve",
    "reject",
    "cancel",
  ]);
  assert.deepEqual(getRequestActions("PENDING", all), ["view", "approve", "reject", "cancel"]);
  assert.deepEqual(getRequestActions("APPROVED", all), ["view", "cancel"]);
  assert.deepEqual(getRequestActions("PARTIALLY_FULFILLED", all), ["view", "complete", "cancel"]);
  assert.deepEqual(getRequestActions("FULFILLED", all), ["view", "complete"]);
  for (const terminal of ["REJECTED", "CANCELLED", "COMPLETED"]) {
    assert.deepEqual(getRequestActions(terminal, all), ["view"], terminal);
  }
});

test("request actions: permissions narrow the matrix", () => {
  assert.deepEqual(getRequestActions("DRAFT", grant()), ["view"]);
  assert.deepEqual(getRequestActions("DRAFT", grant(APPROVE)), ["view"]);
  assert.deepEqual(getRequestActions("SUBMITTED", grant(APPROVE)), [
    "view",
    "acknowledge",
    "approve",
    "reject",
  ]);
  assert.deepEqual(getRequestActions("SUBMITTED", grant(UPDATE)), ["view", "cancel"]);
  assert.deepEqual(getRequestActions("FULFILLED", grant(APPROVE)), ["view"]);
});

test("request actions: edit exists only for drafts", () => {
  const all = grant(UPDATE, APPROVE);
  for (const status of ["SUBMITTED", "PENDING", "APPROVED", "FULFILLED", "COMPLETED"]) {
    assert.equal(getRequestActions(status, all).includes("edit"), false, status);
  }
});

test("request progress: reserved and issued units against the requested quantity", () => {
  const progress = requestProgress({ quantity: 4, fulfilledQuantity: 1, activeReservations: 2 });
  assert.equal(progress.fulfilledLabel, "1/4");
  assert.equal(progress.issuedPercent, 25);
  assert.equal(progress.reservedPercent, 50);
  assert.equal(progress.remaining, 1);
});

test("request progress: never exceeds 100% or goes negative", () => {
  const over = requestProgress({ quantity: 2, fulfilledQuantity: 2, activeReservations: 3 });
  assert.equal(over.issuedPercent + over.reservedPercent <= 100, true);
  assert.equal(over.remaining, 0);
  const zero = requestProgress({ quantity: 0, fulfilledQuantity: 0, activeReservations: 0 });
  assert.equal(zero.issuedPercent, 0);
  assert.equal(zero.remaining, 0);
  const negative = requestProgress({ quantity: 3, fulfilledQuantity: -1, activeReservations: -2 });
  assert.equal(negative.issued, 0);
  assert.equal(negative.reserved, 0);
});

test("required-at tone: overdue only while the request is open", () => {
  assert.equal(requiredAtTone("2026-10-05T08:00:00Z", "APPROVED", NOW), "danger");
  assert.equal(requiredAtTone("2026-10-05T08:00:00Z", "COMPLETED", NOW), "neutral");
  assert.equal(requiredAtTone("2026-10-05T12:00:00Z", "SUBMITTED", NOW), "orange");
  assert.equal(requiredAtTone("2026-10-07T12:00:00Z", "SUBMITTED", NOW), "neutral");
  assert.equal(requiredAtTone(null, "SUBMITTED", NOW), "neutral");
});

test("day range: inclusive local-day bounds, blanks stay blank", () => {
  const range = dayRangeToIso("2026-10-01", "2026-10-02");
  assert.equal(range.from, new Date("2026-10-01T00:00:00").toISOString());
  assert.equal(range.to, new Date("2026-10-02T23:59:59.999").toISOString());
  assert.deepEqual(dayRangeToIso("", ""), { from: "", to: "" });
});

const RESULTS = "tenant:blood_bank.crossmatch:results";
const XM_CREATE = "tenant:blood_bank.crossmatch:create";

test("cross-match actions: status matrix with full permissions", () => {
  const all = grant(RESULTS, XM_CREATE);
  assert.deepEqual(getCrossMatchActions({ status: "PENDING", verifiedAt: null }, all), [
    "result",
    "cancel",
  ]);
  assert.deepEqual(getCrossMatchActions({ status: "COMPATIBLE", verifiedAt: null }, all), [
    "verify",
    "cancel",
  ]);
  assert.deepEqual(
    getCrossMatchActions({ status: "COMPATIBLE", verifiedAt: "2026-10-05T09:00:00Z" }, all),
    ["cancel"],
  );
  assert.deepEqual(getCrossMatchActions({ status: "INCOMPATIBLE", verifiedAt: null }, all), []);
  assert.deepEqual(getCrossMatchActions({ status: "CANCELLED", verifiedAt: null }, all), []);
});

test("cross-match actions: result and verify need results, cancel needs create", () => {
  assert.deepEqual(getCrossMatchActions({ status: "PENDING", verifiedAt: null }, grant(XM_CREATE)), [
    "cancel",
  ]);
  assert.deepEqual(getCrossMatchActions({ status: "PENDING", verifiedAt: null }, grant(RESULTS)), [
    "result",
  ]);
  assert.deepEqual(getCrossMatchActions({ status: "COMPATIBLE", verifiedAt: null }, grant()), []);
});

test("reservation actions: only ACTIVE can be released, and only with update", () => {
  const update = grant("tenant:blood_bank.reservation:update");
  assert.deepEqual(getReservationActions("ACTIVE", update), ["release"]);
  assert.deepEqual(getReservationActions("ACTIVE", grant()), []);
  for (const status of ["RELEASED", "CONSUMED", "EXPIRED"]) {
    assert.deepEqual(getReservationActions(status, update), [], status);
  }
});

test("reservation expiry tone: lapsed red, last hours orange, others neutral", () => {
  assert.equal(reservationExpiryTone("2026-10-05T09:00:00Z", "ACTIVE", NOW), "danger");
  assert.equal(reservationExpiryTone("2026-10-05T12:00:00Z", "ACTIVE", NOW), "orange");
  assert.equal(reservationExpiryTone("2026-10-06T12:00:00Z", "ACTIVE", NOW), "neutral");
  assert.equal(reservationExpiryTone("2026-10-05T09:00:00Z", "RELEASED", NOW), "neutral");
  assert.equal(reservationExpiryTone(null, "ACTIVE", NOW), "neutral");
});

const baseReserve = {
  crossMatch: { id: "x1", status: "COMPATIBLE", componentId: "c1" },
  request: { status: "APPROVED", quantity: 2, fulfilledQuantity: 0 },
  reservations: [] as Array<{ status: string; componentId: string; crossMatchId: string | null }>,
  canCreate: true,
};

test("reserve rule: enabled for a compatible cross-match on an approved request", () => {
  assert.deepEqual(canReserve(baseReserve), { enabled: true, reason: null });
  assert.equal(
    canReserve({ ...baseReserve, request: { ...baseReserve.request, status: "PARTIALLY_FULFILLED", fulfilledQuantity: 1 } })
      .enabled,
    true,
  );
});

test("reserve rule: disabled without permission or a compatible cross-match", () => {
  assert.equal(canReserve({ ...baseReserve, canCreate: false }).enabled, false);
  for (const status of ["PENDING", "INCOMPATIBLE", "CANCELLED"]) {
    const result = canReserve({ ...baseReserve, crossMatch: { ...baseReserve.crossMatch, status } });
    assert.equal(result.enabled, false, status);
    assert.ok(result.reason);
  }
});

test("reserve rule: disabled when the request is not allocatable", () => {
  for (const status of ["DRAFT", "SUBMITTED", "FULFILLED", "CANCELLED", "COMPLETED"]) {
    assert.equal(
      canReserve({ ...baseReserve, request: { ...baseReserve.request, status } }).enabled,
      false,
      status,
    );
  }
});

test("reserve rule: disabled when the unit is already reserved or the quantity is covered", () => {
  const reserved = canReserve({
    ...baseReserve,
    reservations: [{ status: "ACTIVE", componentId: "c1", crossMatchId: "x1" }],
  });
  assert.equal(reserved.enabled, false);
  assert.match(String(reserved.reason), /already reserved/);

  const released = canReserve({
    ...baseReserve,
    reservations: [{ status: "RELEASED", componentId: "c1", crossMatchId: "x1" }],
  });
  assert.equal(released.enabled, true);

  const covered = canReserve({
    ...baseReserve,
    request: { status: "APPROVED", quantity: 1, fulfilledQuantity: 0 },
    reservations: [{ status: "ACTIVE", componentId: "c2", crossMatchId: "x2" }],
  });
  assert.equal(covered.enabled, false);

  const issued = canReserve({
    ...baseReserve,
    request: { status: "PARTIALLY_FULFILLED", quantity: 2, fulfilledQuantity: 1 },
    reservations: [{ status: "ACTIVE", componentId: "c2", crossMatchId: "x2" }],
  });
  assert.equal(issued.enabled, false);
});
