import assert from "node:assert/strict";
import test from "node:test";

import {
  emptyConsultationType,
  emptyStaffOnboardingValues,
  getStepFormatErrors,
  isBookableCategory,
  staffOnboardingSchema,
  summariseConsents,
  toStaffOnboardingPayload,
  type StaffOnboardingValues,
} from "./staff-onboarding.schema.ts";
import { PUBLISH_CONSENT_ROWS } from "./staff-onboarding.constants.ts";
import { emptyStaffFormValues, resolveStaffErrorStep } from "./staff-form.ts";

const values = (
  overrides: Partial<StaffOnboardingValues> = {},
): StaffOnboardingValues => ({
  ...emptyStaffOnboardingValues(),
  ...overrides,
});

test("an untouched form sends no personal fields", () => {
  const payload = toStaffOnboardingPayload(values());

  assert.equal(payload.gender, undefined);
  assert.equal(payload.displayName, undefined);
  assert.equal(payload.professionalHeadline, undefined);
});

test("blank text is sent as undefined rather than an empty string", () => {
  const payload = toStaffOnboardingPayload(
    values({ professionalHeadline: "   ", displayName: "  Dr. Neha  " }),
  );

  assert.equal(payload.professionalHeadline, undefined);
  assert.equal(payload.displayName, "Dr. Neha");
});

test("collections are always sent, so clearing the last row actually clears it", () => {
  const payload = toStaffOnboardingPayload(values());

  // An omitted collection would mean "leave alone" to the API, which would make
  // deleting the final row impossible.
  assert.deepEqual(payload.memberships, []);
  assert.deepEqual(payload.profileLinks, []);
  assert.deepEqual(payload.consultationTypes, []);
});

test("a council registration missing its number is dropped", () => {
  const payload = toStaffOnboardingPayload(
    values({
      councilRegistrations: [
        {
          key: "a",
          kind: "medical",
          councilName: "Delhi Medical Council",
          registrationNumber: "",
          registeredSince: "",
          validTill: "",
        },
        {
          key: "b",
          kind: "medical",
          councilName: "Delhi Medical Council",
          registrationNumber: "DMC/R/1",
          registeredSince: "2014",
          validTill: "",
        },
      ],
    }),
  );

  assert.equal(payload.councilRegistrations?.length, 1);
  assert.equal(payload.councilRegistrations?.[0].registrationNumber, "DMC/R/1");
  assert.equal(payload.councilRegistrations?.[0].registeredSince, 2014);
});

test("qualifications from separate form sections collapse into one list", () => {
  const base = emptyStaffOnboardingValues();
  const payload = toStaffOnboardingPayload(
    values({
      undergraduate: { ...base.undergraduate, title: "MBBS", year: "2012" },
      postgraduate: { ...base.postgraduate, title: "MD" },
      fellowships: [
        { key: "f1", title: "Fellowship in Dermatosurgery", institution: "IADVL", year: "2018" },
        { key: "f2", title: "   ", institution: "", year: "" },
      ],
    }),
  );

  assert.deepEqual(
    payload.qualifications?.map((item) => [item.kind, item.title]),
    [
      ["undergraduate", "MBBS"],
      ["postgraduate", "MD"],
      ["fellowship", "Fellowship in Dermatosurgery"],
    ],
  );
});

test("a non-numeric year is dropped rather than sent as NaN", () => {
  const base = emptyStaffOnboardingValues();
  const payload = toStaffOnboardingPayload(
    values({
      undergraduate: { ...base.undergraduate, title: "MBBS", year: "abc" },
    }),
  );

  assert.equal(payload.qualifications?.[0].year, undefined);
});

test("only overridden slot rules are sent", () => {
  const base = emptyStaffOnboardingValues();
  const payload = toStaffOnboardingPayload(
    values({
      slotRules: base.slotRules.map((rule) =>
        rule.ruleKey === "default_appointment_length"
          ? { ...rule, useCustom: true, numericValue: "20", unit: "minutes" }
          : rule,
      ),
    }),
  );

  // Everything else falls back to the clinic standard by having no row at all.
  assert.equal(payload.slotRules?.length, 1);
  assert.equal(payload.slotRules?.[0].ruleKey, "default_appointment_length");
  assert.equal(payload.slotRules?.[0].numericValue, 20);
});

test("a consultation amount is stripped of anything but digits and a point", () => {
  const payload = toStaffOnboardingPayload(
    values({
      consultationTypes: [
        {
          key: "c1",
          name: "New consultation",
          duration: "15",
          durationUnit: "minutes",
          amount: "₹1,000.50",
        },
      ],
    }),
  );

  assert.equal(payload.consultationTypes?.[0].amount, "1000.50");
});

// GST on every patient bill (04-11-2026): each type sends the GST picked for
// it, exempt when none is, and a new type starts exempt.
test("a consultation type carries the GST picked for it", () => {
  assert.equal(emptyConsultationType().taxRateId, null);
  const payload = toStaffOnboardingPayload(
    values({
      consultationTypes: [
        {
          key: "c1",
          name: "Laser consult",
          duration: "15",
          durationUnit: "minutes",
          amount: "1500",
          taxRateId: "tax-18",
        },
        { ...emptyConsultationType(), name: "Review", amount: "500" },
      ],
    }),
  );

  assert.deepEqual(
    payload.consultationTypes?.map((row) => row.taxRateId),
    ["tax-18", null],
  );
});

test("an empty consultation amount becomes zero, meaning waived", () => {
  const payload = toStaffOnboardingPayload(
    values({
      consultationTypes: [
        {
          key: "c1",
          name: "Follow-up",
          duration: "10",
          durationUnit: "minutes",
          amount: "",
        },
      ],
    }),
  );

  assert.equal(payload.consultationTypes?.[0].amount, "0");
});

test("every consent switch is sent, including the ones left off", () => {
  const payload = toStaffOnboardingPayload(
    values({ consents: { display_name: true, photograph: false } }),
  );

  assert.deepEqual(payload.consents, [
    { consentKey: "display_name", isGranted: true },
    { consentKey: "photograph", isGranted: false },
  ]);
});

test("the submit intent decides the onboarding status", () => {
  assert.equal(toStaffOnboardingPayload(values()).onboardingStatus, "draft");
  assert.equal(
    toStaffOnboardingPayload(values(), "submitted").onboardingStatus,
    "submitted",
  );
});

test("only patient-facing categories are bookable", () => {
  assert.equal(isBookableCategory("dermatologist"), true);
  assert.equal(isBookableCategory("aesthetic_physician"), true);
  assert.equal(isBookableCategory("therapist"), true);
  assert.equal(isBookableCategory("front_office"), false);
  assert.equal(isBookableCategory(""), false);
});

test("the consent tally counts published against withheld", () => {
  const tally = summariseConsents(
    values({
      consents: { display_name: true, photograph: true, marketing_use: true },
      declarationSigned: true,
      dataUseAcknowledged: true,
    }),
  );

  assert.equal(tally.published, 2);
  assert.equal(tally.withheld, PUBLISH_CONSENT_ROWS.length - 2);
  assert.equal(tally.extraGranted, 1);
  assert.equal(tally.extraTotal, 4);
  assert.equal(tally.recordLogged, true);
});

test("the consent record is not logged until both declarations are ticked", () => {
  const tally = summariseConsents(
    values({ declarationSigned: true, dataUseAcknowledged: false }),
  );

  assert.equal(tally.recordLogged, false);
});

/*
 * The app language the reference design asks for.
 *
 * `staff.ui_language` is on step 01 beside date of birth in the design this
 * wizard was built from, and was the one data field the build had left out.
 * It rides the profile's existing `language` column, so it is carried as a
 * code rather than the label — renaming "हिन्दी" must not rewrite what is
 * already stored.
 */
test("toStaffOnboardingPayload carries the preferred app language", () => {
  assert.equal(
    toStaffOnboardingPayload(values({ uiLanguage: "hi" })).uiLanguage,
    "hi",
  );
});

test("an unset app language is sent as nothing rather than an empty string", () => {
  assert.equal(toStaffOnboardingPayload(values()).uiLanguage, undefined);
});

const onboardingIssue = (overrides: Partial<StaffOnboardingValues>) => {
  const parsed = staffOnboardingSchema.safeParse(values(overrides));
  return parsed.success
    ? null
    : parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      }));
};

test("years in practice takes whole years only, with a readable message", () => {
  assert.equal(onboardingIssue({ yearsInPractice: "" }), null);
  assert.equal(onboardingIssue({ yearsInPractice: "12" }), null);
  const decimal = onboardingIssue({ yearsInPractice: "12.5" });
  assert.deepEqual(decimal, [
    { path: "yearsInPractice", message: "Enter whole years, e.g. 12" },
  ]);
  assert.doesNotMatch(decimal?.[0].message ?? "", /Too big|expected string/);
  assert.match(
    onboardingIssue({ yearsInPractice: "120" })?.[0].message ?? "",
    /cannot be more than 90/,
  );
});

test("registration and qualification years must be real 4-digit years", () => {
  const base = emptyStaffOnboardingValues();
  const withYear = (registeredSince: string) =>
    onboardingIssue({
      councilRegistrations: [{ ...base.councilRegistrations[0], registeredSince }],
    });
  assert.equal(withYear(""), null);
  assert.equal(withYear("2014"), null);
  assert.match(withYear("201")?.[0].message ?? "", /4-digit year/);
  assert.match(withYear("2014.5")?.[0].message ?? "", /4-digit year/);
  assert.match(withYear("1850")?.[0].message ?? "", /1900/);
  assert.match(
    withYear(String(new Date().getFullYear() + 1))?.[0].message ?? "",
    /future/,
  );
  assert.match(
    onboardingIssue({ undergraduate: { ...base.undergraduate, year: "20a4" } })?.[0]
      .message ?? "",
    /4-digit year/,
  );
});

test("a bad year blocks only the step that holds it, on its own field", () => {
  const base = emptyStaffOnboardingValues();
  const form = {
    ...emptyStaffFormValues,
    fullName: "Neha Gupta",
    email: "neha@clinic.com",
    roleId: "role-1",
    onboarding: {
      ...base,
      yearsInPractice: "12.5",
      councilRegistrations: [
        { ...base.councilRegistrations[0], registeredSince: "20145" },
      ],
    },
  };
  assert.deepEqual(getStepFormatErrors(form, ["credentials"]), {
    "onboarding.councilRegistrations.0.registeredSince":
      "Enter a 4-digit year, e.g. 2014",
  });
  assert.deepEqual(getStepFormatErrors(form, ["profile"]), {
    "onboarding.yearsInPractice": "Enter whole years, e.g. 12",
  });
  assert.deepEqual(getStepFormatErrors(form, ["identity", "role"]), {});
});

test("fellowship years and the joining date open their own steps", () => {
  assert.equal(
    resolveStaffErrorStep(["onboarding.fellowships.0.year"])?.step,
    "credentials",
  );
  assert.equal(
    resolveStaffErrorStep(["onboarding.dateOfJoining"])?.step,
    "role",
  );
});

test("a pharmacist's registration and valid-till are saved", () => {
  // The pharmacist step has no council picker, so the row's council is empty.
  const payload = toStaffOnboardingPayload(
    values({
      staffCategory: "pharmacist",
      councilRegistrations: [
        {
          key: "row-1",
          kind: "medical",
          councilName: "",
          registrationNumber: "KSPC/12345",
          registeredSince: "",
          validTill: "2027-10-21",
        },
      ],
    }),
  );
  assert.deepEqual(payload.councilRegistrations, [
    {
      kind: "pharmacy",
      councilName: "State Pharmacy Council",
      registrationNumber: "KSPC/12345",
      registeredSince: undefined,
      validTill: "2027-10-21",
    },
  ]);
});

test("a valid-till date without a registration number is refused, not dropped", () => {
  const result = staffOnboardingSchema.safeParse(
    values({
      councilRegistrations: [
        {
          key: "row-1",
          kind: "medical",
          councilName: "",
          registrationNumber: "",
          registeredSince: "",
          validTill: "2027-10-21",
        },
      ],
    }),
  );
  assert.equal(result.success, false);
  assert.ok(
    !result.success &&
      result.error.issues.some(
        (issue) =>
          issue.path.join(".") === "councilRegistrations.0.registrationNumber",
      ),
  );
});

test("the consent list offers Turn all off once everything is on", async () => {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "staff-wizard", "StaffConsentStep.tsx"),
    "utf8",
  );
  assert.match(source, /allPublishOn \? "Turn all off" : "Turn all on"/);
  assert.match(source, /setAllPublish\(!allPublishOn\)/);
});

test("a member patients do not book is asked only for the declaration", async () => {
  const { STAFF_WIZARD_STEPS, stepHeading } = await import("./staff-onboarding.constants");
  const consent = STAFF_WIZARD_STEPS.find((step) => step.id === "consent");
  assert.ok(consent);
  assert.deepEqual(stepHeading(consent, false), { title: "Declaration", description: "" });
  assert.equal(stepHeading(consent, true).title, "What patients may see");
  const identity = STAFF_WIZARD_STEPS.find((step) => step.id === "identity");
  assert.ok(identity);
  assert.equal(stepHeading(identity, false).title, identity.title);
});
