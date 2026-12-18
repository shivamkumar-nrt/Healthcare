import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
  getReferralActionVisibility,
  hasPermissionSlug,
  isReferralsColumnServerSortable,
  mapReferralsSortingToApi,
  REFERRAL_DECLINE_REASON_MAX,
  referralDeclineSchema,
  referralStatusConfirmation,
} from "./referrals.helpers.ts";

describe("referrals helpers", () => {
test("hasPermissionSlug supports exact and scoped slug match", () => {
  const granted = new Set([
    "tenant:opd.appointment:booking",
    "org:tenant:opd.appointment:reschedule",
  ]);

  assert.equal(hasPermissionSlug(granted, "tenant:opd.appointment:booking"), true);
  assert.equal(
    hasPermissionSlug(granted, "tenant:opd.appointment:reschedule"),
    true,
  );
  assert.equal(
    hasPermissionSlug(granted, "tenant:opd.consultation:prescription"),
    false,
  );
});

test("mapReferralsSortingToApi maps supported columns and falls back safely", () => {
  assert.deepEqual(mapReferralsSortingToApi([]), {
    sortBy: "referralDate",
    sortOrder: "DESC",
  });
  assert.deepEqual(
    mapReferralsSortingToApi([{ id: "status", desc: false }]),
    { sortBy: "status", sortOrder: "ASC" },
  );
  assert.deepEqual(
    mapReferralsSortingToApi([{ id: "patientName", desc: true }]),
    { sortBy: "referralDate", sortOrder: "DESC" },
  );
});

test("isReferralsColumnServerSortable is limited to core sortable fields", () => {
  assert.equal(isReferralsColumnServerSortable("status"), true);
  assert.equal(isReferralsColumnServerSortable("urgency"), true);
  assert.equal(isReferralsColumnServerSortable("patientName"), false);
});

test("getReferralActionVisibility honors status + permission gates", () => {
  assert.deepEqual(
    getReferralActionVisibility({
      status: "Pending",
      canManageReferrals: true,
      canRunWorkflow: true,
    }),
    {
      canView: true,
      canAccept: true,
      canDecline: true,
      canComplete: false,
      canCancel: true,
    },
  );

  assert.deepEqual(
    getReferralActionVisibility({
      status: "Completed",
      canManageReferrals: true,
      canRunWorkflow: true,
    }),
    {
      canView: true,
      canAccept: false,
      canDecline: false,
      canComplete: false,
      canCancel: false,
    },
  );
});
});

test("the referring doctor cannot accept or decline their own referral (16-10-2026)", () => {
  const asReferrer = getReferralActionVisibility({
    status: "Pending",
    canManageReferrals: true,
    canRunWorkflow: true,
    viewerUserId: "ramesh",
    sourceDoctorId: "ramesh",
  });
  assert.equal(asReferrer.canAccept, false);
  assert.equal(asReferrer.canDecline, false);
  // They may still cancel it.
  assert.equal(asReferrer.canCancel, true);

  const asReceiver = getReferralActionVisibility({
    status: "Pending",
    canManageReferrals: true,
    canRunWorkflow: true,
    viewerUserId: "lalit",
    sourceDoctorId: "ramesh",
  });
  assert.equal(asReceiver.canAccept, true);
  assert.equal(asReceiver.canDecline, true);
});

// QA A220: a referral could be declined with no reason.
test("declining a referral needs a reason", () => {
  assert.equal(referralDeclineSchema.safeParse({ reason: "" }).success, false);
  assert.equal(referralDeclineSchema.safeParse({ reason: "   " }).success, false);
  assert.equal(
    referralDeclineSchema.safeParse({ reason: "x".repeat(REFERRAL_DECLINE_REASON_MAX + 1) }).success,
    false,
  );
  const parsed = referralDeclineSchema.safeParse({ reason: "  Doctor on leave  " });
  assert.equal(parsed.success, true);
  assert.equal(parsed.success && parsed.data.reason, "Doctor on leave");
});

// QA A227 / A228: Accept and Complete are confirmed first, like Cancel.
test("accepting, completing and cancelling each ask first", () => {
  const accept = referralStatusConfirmation("Accepted", "Subham");
  assert.equal(accept.title, "Accept the referral for Subham?");
  assert.equal(accept.confirmLabel, "Accept");
  assert.equal(accept.destructive, false);

  const complete = referralStatusConfirmation("Completed", null);
  assert.equal(complete.title, "Complete this referral?");
  assert.equal(complete.confirmLabel, "Complete");
  assert.equal(complete.destructive, false);

  const cancel = referralStatusConfirmation("Cancelled", "Subham");
  assert.equal(cancel.title, "Cancel the referral for Subham?");
  assert.equal(cancel.confirmLabel, "Cancel referral");
  assert.notEqual(cancel.destructive, false);
});
