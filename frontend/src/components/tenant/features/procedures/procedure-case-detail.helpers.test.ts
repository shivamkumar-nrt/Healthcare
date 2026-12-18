import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  activeFlags,
  averageDurationLabel,
  complicationLabel,
  consumableRows,
  followUpSummary,
  formatDurationMinutes,
  generalDetailRows,
  logPeopleCell,
  logRowDuration,
  minutesBetween,
  parseDurationMinutes,
  personName,
  resolveSittingDuration,
  responseSummary,
  signOffRows,
  sittingBillingLines,
  templateParameterGroups,
  timelineSteps,
  withOtherText,
} from "./procedure-case-detail.helpers";

const DOC = "22222222-2222-4222-8222-222222222222";
const THER = "33333333-3333-4333-8333-333333333333";
const people = { [DOC]: "Dr Tapesh", [THER]: "Therapist Ravi" };

describe("sitting duration", () => {
  test("parses what clinicians type", () => {
    assert.equal(parseDurationMinutes("25 min"), 25);
    assert.equal(parseDurationMinutes("25"), 25);
    assert.equal(parseDurationMinutes("1 hr 10 min"), 70);
    assert.equal(parseDurationMinutes("1.5 h"), 90);
    assert.equal(parseDurationMinutes("90 mins"), 90);
    assert.equal(parseDurationMinutes("1:15"), 75);
    assert.equal(parseDurationMinutes("about half"), null);
    assert.equal(parseDurationMinutes(""), null);
    assert.equal(parseDurationMinutes(null), null);
  });

  test("measures whole minutes and refuses a reversed interval", () => {
    assert.equal(
      minutesBetween("2026-10-15T09:20:00Z", "2026-10-15T09:45:30Z"),
      25,
    );
    assert.equal(
      minutesBetween("2026-10-15T09:45:00Z", "2026-10-15T09:20:00Z"),
      null,
    );
    assert.equal(minutesBetween(null, "2026-10-15T09:20:00Z"), null);
  });

  test("prefers the recorded duration, then the sitting's, then the timeline", () => {
    const times = {
      engagedAt: "2026-10-15T09:20:00Z",
      checkedOutAt: "2026-10-15T09:50:00Z",
    };
    assert.deepEqual(
      resolveSittingDuration({ recordedDuration: "25 min", ...times }),
      { minutes: 25, source: "record" },
    );
    assert.deepEqual(
      resolveSittingDuration({ actualDurationMinutes: 40, ...times }),
      { minutes: 40, source: "sitting" },
    );
    assert.deepEqual(resolveSittingDuration(times), {
      minutes: 30,
      source: "timeline",
    });
    assert.deepEqual(resolveSittingDuration({}), {
      minutes: null,
      source: null,
    });
  });

  test("formats and averages", () => {
    assert.equal(formatDurationMinutes(null), "—");
    assert.equal(formatDurationMinutes(0), "< 1 min");
    assert.equal(formatDurationMinutes(25), "25 min");
    assert.equal(formatDurationMinutes(60), "1 h");
    assert.equal(formatDurationMinutes(75), "1 h 15 min");
    assert.equal(averageDurationLabel([20, null, 30]), "25 min");
    assert.equal(averageDurationLabel([null]), "—");
  });

  test("log rows use the record summary", () => {
    assert.deepEqual(
      logRowDuration(
        { actualDurationMinutes: null },
        {
          scheduledCaseId: "c",
          recordId: "r",
          recordStatus: "locked",
          treatingDoctorName: null,
          performedByName: null,
          complication: null,
          recordedDuration: null,
          engagedAt: "2026-10-15T09:00:00Z",
          checkedOutAt: "2026-10-15T09:12:00Z",
        },
      ),
      { minutes: 12, source: "timeline" },
    );
    assert.deepEqual(logRowDuration({}, undefined), {
      minutes: null,
      source: null,
    });
  });
});

describe("procedure parameters", () => {
  test("labels a peel's answers with the template's own labels and groups", () => {
    const groups = templateParameterGroups("Chemical Peel", {
      peelType: "Glycolic",
      strength: "35%",
      coats: "2",
      contactTime: "3 min",
      neutralization: "Yes",
      peelEndPoint: "Erythema only, Tingling",
    });
    assert.deepEqual(
      groups.map((group) => group.title),
      ["Peel details", "Peel end point"],
    );
    assert.deepEqual(groups[0].rows[0], {
      label: "Peel type",
      value: "Glycolic",
    });
    assert.equal(groups[0].rows[1].label, "Strength / concentration");
    assert.deepEqual(groups[1].rows[0].values, ["Erythema only", "Tingling"]);
  });

  test("skips blanks and keeps answers the template no longer asks", () => {
    const groups = templateParameterGroups("Chemical Peel", {
      peelType: "",
      legacyLayers: "3",
    });
    assert.deepEqual(groups, [
      {
        title: "Other details",
        rows: [{ label: "Legacy layers", value: "3" }],
      },
    ]);
    assert.deepEqual(templateParameterGroups("Other", {}), []);
  });

  test("general details keep the form's order and the pain score", () => {
    const rows = generalDetailRows({
      duration: "25 min",
      procedureName: "Glycolic peel 35%",
      anaesthesia: "Topical",
      painScore: 3,
      machineSettings: "",
    });
    assert.deepEqual(
      rows.map((row) => row.label),
      [
        "Procedure performed",
        "Duration (recorded)",
        "Anaesthesia",
        "Pain score",
      ],
    );
    assert.equal(rows[3].value, "3 / 10");
  });

  test("replaces the Other chip with what was typed and lists ticked flags", () => {
    assert.deepEqual(withOtherText(["Acne", "Other"], "Rosacea"), [
      "Acne",
      "Rosacea",
    ]);
    assert.deepEqual(
      activeFlags({ "Consent taken": true, "Photos taken": false }),
      ["Consent taken"],
    );
    assert.deepEqual(activeFlags({ "Patient tolerated well": true }), [
      "Patient tolerated procedure well",
    ]);
  });
});

describe("response and complications", () => {
  test("keeps not-recorded apart from No", () => {
    assert.equal(responseSummary({}).complication, "not-recorded");
    const summary = responseSummary({
      "Normal redness": true,
      Swelling: false,
      "Any complication": true,
      details: "Mild blister on chin",
    });
    assert.deepEqual(summary, {
      observed: ["Normal redness"],
      absent: ["Swelling"],
      complication: "yes",
      details: "Mild blister on chin",
    });
  });

  test("the log's complication column reads the record", () => {
    assert.equal(complicationLabel(null).label, "Not documented");
    const base = { recordId: "r" };
    assert.equal(
      complicationLabel({ ...base, complication: true }).label,
      "Yes",
    );
    assert.equal(
      complicationLabel({ ...base, complication: false }).label,
      "No",
    );
    assert.equal(
      complicationLabel({ ...base, complication: null }).label,
      "Not recorded",
    );
  });
});

describe("people, consumables, billing, follow-up", () => {
  test("resolves ids to names and prints legacy typed names", () => {
    assert.equal(personName(people, DOC), "Dr Tapesh");
    assert.equal(personName(people, "Nurse Asha"), "Nurse Asha");
    assert.equal(
      personName(people, "99999999-9999-4999-8999-999999999999"),
      null,
    );
    assert.equal(personName(people, ""), null);
  });

  test("sign-offs name who signed and the doctor's decision", () => {
    const rows = signOffRows(
      {
        signOffs: {
          therapist: { userId: THER, at: "2026-10-15T09:50:00Z" },
          doctor: {
            userId: DOC,
            at: "2026-10-15T10:00:00Z",
            decision: "not_required",
          },
        },
      },
      people,
    );
    assert.equal(rows[0].name, "Therapist Ravi");
    assert.equal(rows[1].at, null);
    assert.equal(rows[2].note, "Review not required");
  });

  test("totals priced consumables and names who opened them", () => {
    const { rows, total } = consumableRows(
      [
        {
          productName: "Glycolic 35%",
          qty: 2,
          batchNo: "B1",
          expiry: null,
          openedById: THER,
          verifiedById: DOC,
          consumableId: null,
          unitCost: 120,
        },
        {
          productName: "Gauze",
          qty: 4,
          batchNo: null,
          expiry: null,
          openedById: null,
          verifiedById: null,
          consumableId: null,
          unitCost: null,
        },
      ],
      people,
    );
    assert.equal(rows[0].lineTotal, 240);
    assert.equal(rows[0].openedBy, "Therapist Ravi");
    assert.equal(rows[1].lineTotal, null);
    assert.equal(total, 240);
    assert.equal(consumableRows([], people).total, null);
  });

  test("bills the sitting fee plus its extras", () => {
    const billing = sittingBillingLines({
      procedureName: "Chemical Peel",
      totalCost: 0,
      procedureBaseCost: 1500,
      additionalServices: [{ name: "Serum", quantity: 1, amount: 300 }],
    });
    assert.equal(billing.lines[0].amount, 1500);
    assert.equal(billing.total, 1800);
  });

  test("follow-up is omitted when nothing was planned", () => {
    assert.equal(
      followUpSummary({ procedureDetails: {}, followUpPlan: null }),
      null,
    );
    assert.deepEqual(
      followUpSummary({
        procedureDetails: {
          nextSessionAfter: "2 weeks",
          followUpDate: "2026-10-29",
        },
        followUpPlan: "",
      }),
      {
        nextSessionAfter: "2 weeks",
        followUpDate: "2026-10-29",
        doctorReviewRequired: null,
        plan: null,
      },
    );
  });
});

describe("timeline and log people", () => {
  test("shows real times and never invents one", () => {
    const steps = timelineSteps(
      [
        {
          status: "Scheduled",
          at: "2026-10-14T12:38:00Z",
          byUserId: null,
          source: "booking",
        },
        {
          status: "Engaged",
          at: "2026-10-15T09:20:00Z",
          byUserId: THER,
          source: "status",
        },
      ],
      "Checked Out",
      people,
    );
    assert.deepEqual(
      steps.map((step) => [step.status, step.at, step.reached]),
      [
        ["Scheduled", "2026-10-14T12:38:00Z", true],
        ["Pre-Op", null, true],
        ["Engaged", "2026-10-15T09:20:00Z", true],
        ["Checked Out", null, true],
      ],
    );
    assert.equal(steps[2].by, "Therapist Ravi");
  });

  test("labels the booked provider as the booking, not the doctor", () => {
    assert.deepEqual(logPeopleCell({ doctorName: "Therapist Ravi" }, null), {
      doctor: null,
      performer: null,
      bookedWith: "Therapist Ravi",
    });
    assert.deepEqual(
      logPeopleCell(
        { doctorName: "Therapist Ravi" },
        {
          scheduledCaseId: "c",
          recordId: "r",
          recordStatus: "locked",
          treatingDoctorName: "Dr Tapesh",
          performedByName: "Therapist Ravi",
          complication: false,
          recordedDuration: null,
          engagedAt: null,
          checkedOutAt: null,
        },
      ),
      { doctor: "Dr Tapesh", performer: "Therapist Ravi", bookedWith: null },
    );
  });
});
