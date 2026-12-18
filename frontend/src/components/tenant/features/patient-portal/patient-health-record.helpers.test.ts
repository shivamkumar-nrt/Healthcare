import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  advisedPlanEstimate,
  advisedPlanStatusLabel,
  describeSittingInterval,
} from "./patient-health-record.helpers.ts";

const read = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");

test("a plan's estimate is sittings × rate, less the discount, before tax", () => {
  assert.deepEqual(
    advisedPlanEstimate({
      discountPercent: "10",
      items: [
        {
          name: "Chemical peel",
          area: "Face",
          sessions: 4,
          rate: 2500,
          gstPercent: 18,
          intervalWeeks: 3,
          intervalDays: null,
        },
        {
          name: "Consult",
          area: null,
          sessions: 1,
          rate: 1000,
          gstPercent: 0,
          intervalWeeks: null,
          intervalDays: null,
        },
      ],
    }),
    { subtotal: 11000, discountPercent: 10, total: 9900 },
  );
});

test("plan statuses and intervals read in plain words", () => {
  assert.equal(advisedPlanStatusLabel("CONVERTED"), "Booked");
  assert.equal(advisedPlanStatusLabel("EXPIRED"), "Quote expired");
  assert.equal(
    describeSittingInterval({ sessions: 4, intervalWeeks: 3, intervalDays: null }),
    "every 3 weeks",
  );
  assert.equal(
    describeSittingInterval({ sessions: 6, intervalWeeks: null, intervalDays: 10 }),
    "every 10 days",
  );
  assert.equal(
    describeSittingInterval({ sessions: 1, intervalWeeks: 3, intervalDays: null }),
    "",
  );
});

test("the clinic's record is cards in the rail, history on Home — no extra tab", () => {
  // User request 26-10-2026: no "Health Record" tab; the cards always sit in
  // the left rail.
  const views = read("./desktop/portal-desktop-ui.tsx");
  assert.doesNotMatch(views, /Health Record/);

  const rail = read("./desktop/portal-rail.tsx");
  for (const title of [
    "Latest vitals",
    "Abnormal labs",
    "Chief complaints",
    "Procedures done",
    "Active diagnoses",
    "Active package",
    "Current medication",
    "Communication preference",
    "Visits & billing",
  ]) {
    assert.match(rail, new RegExp(`title="${title}"`), title);
  }
  assert.match(rail, /const \{ portalData, healthRecords \} = usePatientPortalData\(\);/);
  // Every clinic card has its empty state, as the clinic's does.
  assert.match(rail, /<EmptyLine>No out-of-range results\.<\/EmptyLine>/);
  assert.match(rail, /<EmptyLine>No active package\.<\/EmptyLine>/);

  const history = read("./PortalClinicHistory.tsx");
  assert.match(history, /<JourneyAiHistory/);
  assert.match(history, /<PortalAdvisedPlans/);
  // Staff actions are not offered.
  assert.doesNotMatch(history, /JourneyAdvisedPlans|JourneyMessageDialog|onAdvise/);

  const home = read("./PatientHomePage.tsx");
  assert.match(home, /\{view === "all" \? <PortalClinicHistory \/> : null\}/);
  assert.match(
    home,
    /healthRecords\.flatMap\(\(record\) => record\.journey\.records\)/,
  );

  const context = read("./patient-portal-context.tsx");
  assert.match(context, /getPatientPortalHealthRecords\(\)/);
});
