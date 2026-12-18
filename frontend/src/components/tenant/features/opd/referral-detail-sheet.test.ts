import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { formatReferralDate, formatReferralPatient } from "./referrals.helpers.ts";

/**
 * OPD > Referrals > View Details. Reported as "not showing proper": the sheet
 * printed five bare "Label: value" lines flush against its left edge, with no
 * padding, no status, and most of the referral left out.
 */

const page = fs.readFileSync(path.join(import.meta.dirname, "ReferralsPage.tsx"), "utf8");
const detailSheet = page.slice(
  page.indexOf("<Sheet open={isDetailOpen}"),
  page.indexOf("<Sheet open={isCreateOpen}"),
);

describe("referral detail sheet layout", () => {
  test("is padded like the New Referral sheet instead of running into the edge", () => {
    assert.match(detailSheet, /<SheetContent className="flex w-full flex-col gap-0 [^"]*\bp-0\b/);
    assert.match(detailSheet, /<SheetHeader variant="brand"/);
    assert.match(page, /className="flex-1 space-y-5 overflow-y-auto px-6 py-5"/);
    assert.doesNotMatch(detailSheet, /<span className="text-gray-500">From:<\/span>/);
  });

  test("shows the whole referral, not just five fields", () => {
    for (const field of [
      "referral.status",
      "referral.urgency",
      "referral.referredByDept",
      "referral.referredToHospital",
      "referral.diagnosis",
      "referral.reason",
      "referral.notes",
      "referral.feedbackNotes",
      "referral.referralDate",
      "referral.appointmentDate",
      "referral.completedDate",
      "referral.branch",
    ]) {
      assert.ok(page.includes(field), `${field} is shown`);
    }
  });
});

describe("referral detail formatting", () => {
  test("patient line leaves out what is missing", () => {
    assert.equal(
      formatReferralPatient({ patientName: "Nobita", patientAge: 46, patientGender: "Female" }),
      "Nobita · 46 yrs · Female",
    );
    assert.equal(formatReferralPatient({ patientName: "Nobita", patientAge: null, patientGender: null }), "Nobita");
    assert.equal(formatReferralPatient({ patientName: "Baby", patientAge: 0, patientGender: null }), "Baby · 0 yrs");
  });

  test("a bare date keeps its calendar day in any timezone", () => {
    const shown = formatReferralDate("2026-09-16");
    assert.ok(shown?.startsWith("16 "), String(shown));
    assert.match(String(shown), /2026/);
    assert.equal(formatReferralDate(null), null);
    assert.equal(formatReferralDate("not a date"), null);
  });
});
