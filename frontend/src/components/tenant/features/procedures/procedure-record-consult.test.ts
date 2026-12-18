import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import type { ProcedureRecord } from "../../../../services/procedure-record.service";
import {
  SCREENING_QUESTIONS,
  carryTechniqueForward,
  findLastSession,
  nextSessionNumber,
  isScreeningComplete,
  positiveScreeningCautions,
  screeningAnsweredCount,
  sortSessionsNewestFirst,
  toPreviousSession,
} from "./procedure-record-consult.helpers";

const PREGNANCY = SCREENING_QUESTIONS[0].question;
const ISOTRETINOIN = SCREENING_QUESTIONS[1].question;

describe("screening cautions", () => {
  test("raises a caution for each question answered Yes", () => {
    const cautions = positiveScreeningCautions({
      [PREGNANCY]: true,
      [ISOTRETINOIN]: true,
    });

    assert.equal(cautions.length, 2);
    assert.equal(cautions[0], SCREENING_QUESTIONS[0].caution);
    assert.equal(cautions[1], SCREENING_QUESTIONS[1].caution);
  });

  test("a No is not a caution", () => {
    assert.deepEqual(positiveScreeningCautions({ [PREGNANCY]: false }), []);
  });

  // The distinction the whole screen turns on: a screening nobody has taken
  // must not read the same as one that came back clear.
  test("an unanswered question is not treated as a No", () => {
    assert.deepEqual(positiveScreeningCautions({}), []);
    assert.equal(screeningAnsweredCount({}), 0);
    assert.equal(isScreeningComplete({}), false);

    const allNo = Object.fromEntries(
      SCREENING_QUESTIONS.map((item) => [item.question, false]),
    );
    assert.equal(screeningAnsweredCount(allNo), SCREENING_QUESTIONS.length);
    assert.equal(isScreeningComplete(allNo), true);
  });

  test("survives a record saved before screening existed", () => {
    assert.deepEqual(positiveScreeningCautions(null), []);
    assert.deepEqual(positiveScreeningCautions(undefined), []);
    assert.equal(screeningAnsweredCount(undefined), 0);
  });

  test("ignores keys that are not screening questions", () => {
    assert.deepEqual(positiveScreeningCautions({ "Some old wording": true }), []);
  });

  test("every question carries a caution written for the plan", () => {
    for (const item of SCREENING_QUESTIONS) {
      assert.ok(item.caution.length > 0, `${item.question} has no caution`);
      assert.notEqual(item.caution, item.question);
    }
  });
});

function recordFixture(overrides: Partial<ProcedureRecord> = {}): ProcedureRecord {
  return {
    id: "rec-1",
    patientId: "pat-1",
    procedureScheduledCaseId: null,
    recordDate: "2026-08-02",
    procedureCategory: "Laser Hair Reduction",
    diagnosis: ["Hair reduction"],
    areaTreated: ["Face"],
    concernZones: [],
    patientExpectation: null,
    treatmentsTried: null,
    timelineDriver: null,
    fitzpatrickType: null,
    glogauType: null,
    attachedReports: null,
    areaFindings: null,
    screeningFlags: {},
    preNotes: null,
    preFlags: {},
    procedureDetails: {
      procedureName: "Laser Hair Reduction",
      sessionNumber: "3 of 6",
      productDevice: "Diode 808nm",
      categorySpecific: { fluence: "32", spotSize: "12" },
    },
    immediateResponse: {},
    postNotes: null,
    postFlags: {},
    followUpPlan: null,
    consumables: [],
    equipmentUsed: [],
    status: "locked",
    signOffs: {},
    lockedAt: null,
    amendments: [],
    ...overrides,
  };
}

describe("previous sessions", () => {
  test("summarises the device parameters this session is titrated against", () => {
    const session = toPreviousSession(recordFixture());

    assert.equal(session.title, "Laser Hair Reduction · Session 3 of 6");
    assert.match(session.detail, /Diode 808nm/);
    assert.match(session.detail, /32/);
    assert.match(session.detail, /No adverse events/);
  });

  test("names the adverse events instead when there were some", () => {
    const session = toPreviousSession(
      recordFixture({
        immediateResponse: {
          Swelling: true,
          "Normal redness": false,
          details: "settled same day",
        },
      }),
    );

    assert.match(session.detail, /Swelling/);
    assert.doesNotMatch(session.detail, /No adverse events/);
    // `details` is prose, not an answered question — it must not be listed.
    assert.doesNotMatch(session.detail, /settled same day/);
  });

  // A draft is not a completed sitting; badging it as one would let an
  // unsigned record be read as clinical history.
  test("an unsigned record is badged a draft, not a completed session", () => {
    assert.equal(toPreviousSession(recordFixture({ status: "draft" })).badge, "draft");
    assert.equal(toPreviousSession(recordFixture()).badge, "ongoing");
    assert.equal(
      toPreviousSession(
        recordFixture({ procedureDetails: { procedureName: "HydraFacial" } }),
      ).badge,
      "completed",
    );
  });

  // A patient seen at two branches: each sitting says where it was performed.
  test("carries the branch the sitting was performed at", () => {
    assert.equal(
      toPreviousSession(recordFixture({ branchName: "Aakash" })).branchName,
      "Aakash",
    );
    assert.equal(toPreviousSession(recordFixture()).branchName, null);
  });

  test("falls back to the category when no procedure name was typed", () => {
    const session = toPreviousSession(
      recordFixture({ procedureDetails: {}, procedureCategory: "IPL" }),
    );

    assert.equal(session.title, "IPL");
  });

  test("orders newest first", () => {
    const sorted = sortSessionsNewestFirst([
      { id: "a", date: "2026-05-10", title: "", detail: "", badge: "completed" },
      { id: "b", date: "2026-08-02", title: "", detail: "", badge: "completed" },
      { id: "c", date: "2026-06-21", title: "", detail: "", badge: "completed" },
    ]);

    assert.deepEqual(
      sorted.map((session) => session.id),
      ["b", "c", "a"],
    );
  });
});

describe("the consultation reaches the plan", () => {
  const page = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordPage.tsx"),
    "utf8",
  );
  const planStep = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordPlanStep.tsx"),
    "utf8",
  );

  // The point of asking the screening questions on this screen: a Yes is
  // written onto the plan, so the estimate carries the reason a procedure was
  // spaced or deferred rather than it living only in conversation.
  test("screening cautions are saved onto the advised plan", () => {
    assert.match(page, /positiveScreeningCautions\(form\.screeningFlags\)/);
    assert.match(page, /screeningCautions,/);
  });

  // A gate recorded for a plan with no injectable would be an attestation
  // nobody made; the API also refuses the opposite case.
  test("the injectables gate is attested only when the plan needs one", () => {
    assert.match(
      page,
      /injectablesAcknowledgements: needsGate\s*\?\s*\[\.\.\.INJECTABLE_GATE_CHECKS\]\s*:\s*undefined,/,
    );
    assert.match(page, /if \(needsGate && !planDraft\.gateChecked\.every\(Boolean\)\)/);
  });

  // Only the catalogue knows what is an injectable. A hand-typed line must not
  // be able to raise — or silently satisfy — the gate.
  test("only a catalogue line can be an injectable", () => {
    assert.match(planStep, /isInjectable: Boolean\(row\.isInjectable\)/);
    assert.match(planStep, /isInjectable: false,/);
  });

  // The gate and the discount threshold come from the advised-plans module, so
  // this screen cannot drift from the patient record's copy of the rules.
  test("the plan rules are imported, not restated", () => {
    assert.match(
      planStep,
      /from "@\/components\/tenant\/features\/patients\/journey\/journey\.helpers"/,
    );
    assert.doesNotMatch(planStep, /Anatomy danger zones reviewed/);
    assert.doesNotMatch(planStep, /const ADVISED_DISCOUNT_APPROVAL_THRESHOLD/);
  });
});

// QA (04-11-2026): with the payment plan and reason picked the discount
// stayed at 0. Picking either applies the payment plan's discount, and a new
// plan opens on the default payment plan's.
describe("the plan step applies the payment plan's discount", () => {
  const planStep = fs.readFileSync(
    path.join(import.meta.dirname, "ProcedureRecordPlanStep.tsx"),
    "utf8",
  );

  test("on picking a payment plan or a reason", () => {
    assert.match(
      planStep,
      /onChange\(\{\s*discountReason: value,\s*discountPercent: autoDiscountFor\(\s*draft\.paymentPlan,\s*value,/,
    );
    assert.match(
      planStep,
      /onChange\(\{\s*paymentPlan: value,\s*discountPercent: autoDiscountFor\(\s*value,\s*draft\.discountReason,/,
    );
  });

  test("on a new plan", () => {
    assert.match(
      planStep,
      /discountPercent: autoDiscountFor\(PAYMENT_PLANS\[0\], DISCOUNT_REASONS\[0\], "0"\)/,
    );
  });
});

// 04-11-2026: the plan selling a package to the patient charges GST picked
// from GST & Taxes on the estimate, whatever the package itself carries.
describe("the estimate picks the plan's GST", () => {
  const read = (file: string) =>
    fs.readFileSync(path.join(import.meta.dirname, file), "utf8");
  const planStep = read("ProcedureRecordPlanStep.tsx");
  const sheet = read("ProcedureRecordEstimateSheet.tsx");
  const page = read("ProcedureRecordPage.tsx");

  test("offers a GST dropdown on a package plan", () => {
    assert.match(planStep, /<TaxRateSelect/);
    assert.match(
      planStep,
      /onChange\(\{\s*planTax: \{\s*taxRateId: rate\.id,\s*ratePercent: rate\.ratePercent,\s*isExempt: rate\.isExempt,/,
    );
  });

  test("shows and prints the package price with that GST", () => {
    assert.doesNotMatch(planStep, /isPackagePriced\(draft\) \? draft\.packagePricing/);
    assert.doesNotMatch(sheet, /isPackagePriced\(draft\) \? draft\.packagePricing/);
    assert.match(planStep, /effectivePackagePricing\(draft\)/);
    assert.match(sheet, /effectivePackagePricing\(draft\)/);
  });

  test("saves it on the plan", () => {
    assert.match(page, /taxRateId: planDraft\.planTax\?\.taxRateId \?\? undefined/);
  });
});

describe("carrying a sitting forward", () => {
  test("proposes the technique that was used last time", () => {
    const carried = carryTechniqueForward(recordFixture());

    assert.equal(carried.procedureCategory, "Laser Hair Reduction");
    assert.equal(carried.productDevice, "Diode 808nm");
    assert.deepEqual(carried.areaTreated, ["Face"]);
    assert.deepEqual(carried.diagnosis, ["Hair reduction"]);
    assert.equal(carried.categorySpecific.fluence, "32");
  });

  // The safety argument for the whole feature. Copying any of these forward
  // writes an assertion nobody made today: a pre-ticked "Consent taken" is a
  // consent never taken, and a copied "no adverse events" is a falsification.
  test("carries nothing that records what happened", () => {
    const carried = carryTechniqueForward(
      recordFixture({
        preFlags: { "Consent taken": true, "Photos taken": true },
        postFlags: { "Patient tolerated well": true },
        preNotes: "Numbing applied at 10:15.",
        postNotes: "Ice applied 5 min.",
        immediateResponse: { "Normal redness": true, details: "settled" },
        procedureDetails: {
          ...recordFixture().procedureDetails,
          painScore: 4,
          tolerance: "Good",
        },
        consumables: [
          {
            productName: "Lignocaine gel",
            qty: 1,
            batchNo: "B-77",
            expiry: "2027-01-01",
            openedById: null,
            verifiedById: null,
            consumableId: "c1",
            unitCost: 20,
          },
        ],
      }),
    );

    const keys = Object.keys(carried);
    for (const forbidden of [
      "preFlags",
      "postFlags",
      "preNotes",
      "postNotes",
      "response",
      "immediateResponse",
      "painScore",
      "tolerance",
      "consumables",
      "equipment",
      "recordDate",
      "followUpDate",
    ]) {
      assert.ok(
        !keys.includes(forbidden),
        `${forbidden} must not carry forward — it records what happened, not what was planned`,
      );
    }
  });

  test("advances the sitting number within its package", () => {
    assert.equal(nextSessionNumber("3 of 6"), "4 of 6");
    assert.equal(nextSessionNumber("3/6"), "4 of 6");
    assert.equal(nextSessionNumber("3"), "4");
  });

  // Proposing a seventh sitting of a six-sitting package would invent a
  // sitting the patient has not bought.
  test("does not invent a sitting past the end of the package", () => {
    assert.equal(nextSessionNumber("6 of 6"), "");
  });

  test("guesses nothing from a sitting that was never counted", () => {
    assert.equal(nextSessionNumber(""), "");
    assert.equal(nextSessionNumber("top-up"), "");
  });
});

describe("the last session shown beside today's parameters", () => {
  test("reports the parameters and that the sitting was uneventful", () => {
    const last = findLastSession(
      [recordFixture({ immediateResponse: { "Normal redness": false } })],
      "Laser Hair Reduction",
    );

    assert.ok(last);
    assert.equal(last.device, "Diode 808nm");
    assert.deepEqual(last.parameters, [
      { key: "fluence", value: "32" },
      { key: "spotSize", value: "12" },
    ]);
    assert.deepEqual(last.adverseEvents, []);
    assert.equal(last.responseRecorded, true);
  });

  // "Nothing went wrong" and "nobody wrote down what happened" must not look
  // the same next to a field somebody is about to raise the energy on.
  test("an unanswered response is not reported as uneventful", () => {
    const last = findLastSession(
      [recordFixture({ immediateResponse: {} })],
      "Laser Hair Reduction",
    );

    assert.equal(last?.responseRecorded, false);
  });

  // Titrating off somebody's half-finished typing is how a wrong parameter
  // propagates down a whole package.
  test("ignores drafts", () => {
    assert.equal(
      findLastSession(
        [recordFixture({ status: "draft" })],
        "Laser Hair Reduction",
      ),
      null,
    );
  });

  // A peel's settings say nothing about a laser's fluence, and a number shown
  // beside a fluence field will be read as a fluence.
  test("ignores a different procedure category", () => {
    assert.equal(
      findLastSession([recordFixture()], "Chemical Peel"),
      null,
    );
  });

  test("takes the most recent and never the record being edited", () => {
    const older = recordFixture({ id: "old", recordDate: "2026-06-21" });
    const newer = recordFixture({ id: "new", recordDate: "2026-08-02" });

    assert.equal(
      findLastSession([older, newer], "Laser Hair Reduction")?.id,
      "new",
    );
    assert.equal(
      findLastSession([older, newer], "Laser Hair Reduction", "new")?.id,
      "old",
    );
  });
});
