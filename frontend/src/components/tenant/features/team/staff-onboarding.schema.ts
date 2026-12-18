import { z } from "zod";
import { isNotFutureIsoDate } from "@/lib/iso-date";
import type { components } from "@/types/openapi.generated";
import type { UserItem } from "@/services/users.service";
import {
  BOOKABLE_STAFF_CATEGORIES,
  NEVER_PUBLISHED_ROWS,
  PUBLISH_CONSENT_ROWS,
  SEPARATE_CONSENT_ROWS,
  SLOT_RULE_DEFINITIONS,
  WEEKDAYS,
} from "./staff-onboarding.constants";
import { resolveStaffErrorStep, staffFormSchema } from "./staff-form";
import {
  fromStaffSchedule,
  type StaffScheduleDetail,
} from "./staff-schedule.helpers";
import type { StaffFormValues } from "./staff-form";

export type StaffOnboardingPayload =
  components["schemas"]["StaffOnboardingDto"];
export type StaffOnboardingDetail =
  components["schemas"]["StaffOnboardingResponseDto"];

/**
 * An optional calendar year typed as text (registration, degree, membership).
 *
 * The server takes a whole year from 1900 on; "201", "2014.5" or "20145"
 * used to reach it, or trip the bare length limit, and came back as a raw
 * validation message naming no field.
 */
export const optionalYearField = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    if (value === "") return;
    if (!/^\d{4}$/.test(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter a 4-digit year, e.g. 2014",
      });
      return;
    }
    const year = Number(value);
    if (year < 1900) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter a year from 1900 onwards",
      });
    } else if (year > new Date().getFullYear()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "The year cannot be in the future",
      });
    }
  });

/** The most years in practice the server accepts. */
export const MAX_YEARS_IN_PRACTICE = 90;

/**
 * Whole years only: the server stores an integer from 0 to 90. "12.5" used to
 * fail a bare three-character limit and surface as "Too big: expected string
 * to have <=3 characters".
 */
export const yearsInPracticeField = z
  .string()
  .trim()
  .superRefine((value, ctx) => {
    if (value === "") return;
    if (!/^\d+$/.test(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Enter whole years, e.g. 12",
      });
      return;
    }
    if (Number(value) > MAX_YEARS_IN_PRACTICE) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Years in practice cannot be more than ${MAX_YEARS_IN_PRACTICE}`,
      });
    }
  });

/**
 * Repeatable rows carry a client-side `key` so React can identify them while
 * they are still unsaved. It is stripped before the payload is sent.
 */
const councilRegistrationSchema = z.object({
  key: z.string(),
  kind: z.enum(["medical", "pharmacy"]),
  councilName: z.string().trim().max(160),
  registrationNumber: z.string().trim().max(80),
  registeredSince: optionalYearField,
  validTill: z.string().trim(),
}).superRefine((row, ctx) => {
  // A row without its number is not sent, so a valid-till date typed into it
  // was dropped on save without a word and was missing on the next view. (A
  // missing council is caught by the step's own check.)
  if (row.validTill !== "" && row.registrationNumber === "") {
    ctx.addIssue({
      code: "custom",
      path: ["registrationNumber"],
      message: "Enter the registration number so the valid-till date can be saved",
    });
  }
});

const qualificationRowSchema = z.object({
  key: z.string(),
  title: z.string().trim().max(200),
  institution: z.string().trim().max(200),
  year: optionalYearField,
});

const membershipSchema = z.object({
  key: z.string(),
  body: z.string().trim().max(200),
  membershipNumber: z.string().trim().max(80),
  memberSince: optionalYearField,
});

const profileLinkSchema = z.object({
  key: z.string(),
  site: z.string().trim().max(32),
  // Empty rows are dropped on save; anything typed has to be a real address,
  // or the server refuses the whole form with a message naming no field.
  url: z
    .string()
    .trim()
    .max(500)
    .refine(
      (value) => value === "" || /^https?:\/\/[^\s.]+\.[^\s]+$/i.test(value),
      {
        message: "Enter a full web address, starting with https://",
      },
    ),
});

const consultationTypeSchema = z.object({
  key: z.string(),
  name: z.string().trim().max(160),
  duration: z.string().trim().max(5),
  durationUnit: z.enum(["minutes", "hours"]),
  amount: z.string().trim().max(12),
  /** The GST & Taxes entry it is charged at; none is exempt (04-11-2026). */
  taxRateId: z.string().nullable().optional(),
});

const slotRuleSchema = z.object({
  ruleKey: z.string(),
  useCustom: z.boolean(),
  numericValue: z.string().trim().max(6),
  unit: z.string().trim().max(16),
  textValue: z.string().trim().max(48),
});

const breakSchema = z.object({
  key: z.string(),
  type: z.string().trim().max(32),
  startTime: z.string().trim().max(5),
  endTime: z.string().trim().max(5),
  note: z.string().trim().max(200),
});

const sessionSchema = z.object({
  key: z.string(),
  startTime: z.string().trim().max(5),
  endTime: z.string().trim().max(5),
  /** What the sitting is open for: "OPD", "Procedure" or "Both". */
  type: z.string(),
});

const dayScheduleSchema = z.object({
  day: z.string(),
  isWorking: z.boolean(),
  frequency: z.string().trim().max(24),
  sessions: z.array(sessionSchema),
  breaks: z.array(breakSchema),
});

export const staffOnboardingSchema = z.object({
  // Step 01
  gender: z.string().trim().max(24),
  /*
   * Nobody is born tomorrow. The picker was offering years up to 2030 and the
   * schema accepted whatever came back, so a staff member could be saved with a
   * date of birth in the future — which then reads as a negative age wherever
   * one is derived.
   *
   * Still optional: this only refuses a date that is present and impossible.
   */
  dateOfBirth: z.string().trim().refine(isNotFutureIsoDate, {
    message: "Date of birth cannot be in the future",
  }),
  displayName: z.string().trim().max(160),

  // Step 02
  staffCategory: z.string().trim().max(40),
  reportsToUserId: z.string().trim(),
  employmentType: z.string().trim().max(32),
  dateOfJoining: z.string().trim(),
  employeeCode: z.string().trim().max(40),

  // Step 03
  councilRegistrations: z.array(councilRegistrationSchema),
  undergraduate: qualificationRowSchema,
  postgraduate: qualificationRowSchema,
  fellowships: z.array(qualificationRowSchema),
  certifications: z.array(qualificationRowSchema),
  highestQualification: qualificationRowSchema,
  deviceCompetencies: z.array(z.string()),
  indemnityInsurer: z.string().trim().max(160),
  indemnityValidTill: z.string().trim(),

  // Step 04
  acceptingOnlineBookings: z.boolean(),
  acceptingNewPatients: z.boolean(),
  teleconsultationEnabled: z.boolean(),
  slotRules: z.array(slotRuleSchema),
  scheduleBranchId: z.string().trim(),
  weeklySchedule: z.array(dayScheduleSchema),
  consultationTypes: z.array(consultationTypeSchema),
  recurringDaysOff: z.array(z.string()),
  leaveNoticeDays: z.string().trim().max(3),

  // Step 05
  uiLanguage: z.string().trim().max(10),
  professionalHeadline: z.string().trim().max(200),
  yearsInPractice: yearsInPracticeField,
  profileSummary: z.string().trim().max(600),
  conditionsTreated: z.array(z.string()),
  consultationLanguages: z.array(z.string()),
  memberships: z.array(membershipSchema),
  publications: z.string().trim().max(4000),
  awards: z.string().trim().max(4000),
  profileLinks: z.array(profileLinkSchema),

  // Step 06
  consents: z.record(z.string(), z.boolean()),
  declarationSigned: z.boolean(),
  dataUseAcknowledged: z.boolean(),
  declarationSignedName: z.string().trim().max(160),
  declarationDate: z.string().trim(),
});

export const staffWizardSchema = staffFormSchema.extend({
  onboarding: staffOnboardingSchema,
});

export type StaffOnboardingValues = z.infer<typeof staffOnboardingSchema>;
export type StaffWizardValues = z.infer<typeof staffWizardSchema>;

/**
 * What the form schema refuses on the given wizard steps, keyed by form path.
 *
 * The required-field checks (`getStepBlockers`) never looked at format, so a
 * year typed as "12.5" or "20145" let Continue through and only came back at
 * Submit, as a toast on another step. Checking the schema per step keeps the
 * member on the step with the field red and its own message under it.
 */
export function getStepFormatErrors(
  values: unknown,
  stepIds: readonly string[],
): Record<string, string> {
  const result = staffWizardSchema.safeParse(values);
  if (result.success) return {};
  const steps = new Set(stepIds);
  const errors: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const path = issue.path.map(String).join(".");
    if (!path || errors[path]) continue;
    const target = resolveStaffErrorStep([path]);
    if (target && steps.has(target.step)) errors[path] = issue.message;
  }
  return errors;
}

let rowKeySeed = 0;
export const nextRowKey = () => `row-${(rowKeySeed += 1)}`;

export const emptyQualificationRow =
  (): StaffOnboardingValues["undergraduate"] => ({
    key: nextRowKey(),
    title: "",
    institution: "",
    year: "",
  });

export const emptyCouncilRegistration =
  (): StaffOnboardingValues["councilRegistrations"][number] => ({
    key: nextRowKey(),
    kind: "medical",
    councilName: "",
    registrationNumber: "",
    registeredSince: "",
    validTill: "",
  });

export const emptyMembership =
  (): StaffOnboardingValues["memberships"][number] => ({
    key: nextRowKey(),
    body: "",
    membershipNumber: "",
    memberSince: "",
  });

export const emptyProfileLink =
  (): StaffOnboardingValues["profileLinks"][number] => ({
    key: nextRowKey(),
    site: "linkedin",
    url: "",
  });

export const emptyConsultationType =
  (): StaffOnboardingValues["consultationTypes"][number] => ({
    key: nextRowKey(),
    name: "",
    duration: "15",
    durationUnit: "minutes",
    amount: "",
    taxRateId: null,
  });

export const emptyBreak =
  (): StaffOnboardingValues["weeklySchedule"][number]["breaks"][number] => ({
    key: nextRowKey(),
    type: "lunch",
    startTime: "13:00",
    endTime: "13:30",
    note: "",
  });

const emptyWeeklySchedule = (): StaffOnboardingValues["weeklySchedule"] =>
  WEEKDAYS.map((day) => ({
    day,
    isWorking: day !== "Sunday",
    frequency: "every_week",
    sessions: [
      { key: nextRowKey(), startTime: "10:00", endTime: "14:00", type: "OPD" },
      { key: nextRowKey(), startTime: "16:00", endTime: "19:00", type: "OPD" },
    ],
    breaks: [],
  }));

const emptySlotRules = (): StaffOnboardingValues["slotRules"] =>
  SLOT_RULE_DEFINITIONS.map((definition) => ({
    ruleKey: definition.ruleKey,
    useCustom: false,
    numericValue: "",
    unit: definition.units?.[0]?.value ?? "",
    textValue: definition.choices?.[0]?.value ?? "",
  }));

export const emptyStaffOnboardingValues = (): StaffOnboardingValues => ({
  gender: "",
  dateOfBirth: "",
  displayName: "",

  staffCategory: "",
  reportsToUserId: "",
  employmentType: "full_time",
  dateOfJoining: "",
  employeeCode: "",

  councilRegistrations: [emptyCouncilRegistration()],
  undergraduate: emptyQualificationRow(),
  postgraduate: emptyQualificationRow(),
  fellowships: [],
  certifications: [],
  highestQualification: emptyQualificationRow(),
  deviceCompetencies: [],
  indemnityInsurer: "",
  indemnityValidTill: "",

  acceptingOnlineBookings: true,
  acceptingNewPatients: true,
  teleconsultationEnabled: false,
  slotRules: emptySlotRules(),
  scheduleBranchId: "",
  weeklySchedule: emptyWeeklySchedule(),
  consultationTypes: [],
  recurringDaysOff: [],
  leaveNoticeDays: "14",

  uiLanguage: "",
  professionalHeadline: "",
  yearsInPractice: "",
  profileSummary: "",
  conditionsTreated: [],
  consultationLanguages: [],
  memberships: [],
  publications: "",
  awards: "",
  profileLinks: [],

  consents: {},
  declarationSigned: false,
  dataUseAcknowledged: false,
  declarationSignedName: "",
  declarationDate: "",
});

export const isBookableCategory = (category: string): boolean =>
  BOOKABLE_STAFF_CATEGORIES.has(category);

const trimmedOrUndefined = (value: string | undefined) => {
  const trimmed = (value ?? "").trim();
  return trimmed === "" ? undefined : trimmed;
};

const numberOrUndefined = (value: string | undefined) => {
  const trimmed = (value ?? "").trim();
  if (trimmed === "") return undefined;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : undefined;
};

/** Rows the member left completely blank are dropped rather than saved empty. */
const isQualificationFilled = (row: { title: string }) =>
  row.title.trim() !== "";

/**
 * Builds the API payload from form state.
 *
 * Collections are always sent, so clearing the last row of one actually clears
 * it server-side — the API treats an omitted collection as "leave alone".
 */
/** Council recorded for a pharmacist's registration, which has no picker. */
export const PHARMACY_COUNCIL_NAME = "State Pharmacy Council";

export function toStaffOnboardingPayload(
  values: StaffOnboardingValues,
  onboardingStatus: StaffOnboardingPayload["onboardingStatus"] = "draft",
): StaffOnboardingPayload {
  const qualifications: NonNullable<StaffOnboardingPayload["qualifications"]> =
    [];

  if (isQualificationFilled(values.undergraduate)) {
    qualifications.push({
      kind: "undergraduate",
      title: values.undergraduate.title.trim(),
      institution: trimmedOrUndefined(values.undergraduate.institution),
      year: numberOrUndefined(values.undergraduate.year),
    });
  }
  if (isQualificationFilled(values.postgraduate)) {
    qualifications.push({
      kind: "postgraduate",
      title: values.postgraduate.title.trim(),
      institution: trimmedOrUndefined(values.postgraduate.institution),
      year: numberOrUndefined(values.postgraduate.year),
    });
  }
  if (isQualificationFilled(values.highestQualification)) {
    qualifications.push({
      kind: "highest",
      title: values.highestQualification.title.trim(),
      institution: trimmedOrUndefined(values.highestQualification.institution),
      year: numberOrUndefined(values.highestQualification.year),
    });
  }
  for (const row of values.fellowships.filter(isQualificationFilled)) {
    qualifications.push({
      kind: "fellowship",
      title: row.title.trim(),
      institution: trimmedOrUndefined(row.institution),
      year: numberOrUndefined(row.year),
    });
  }
  for (const row of values.certifications.filter(isQualificationFilled)) {
    qualifications.push({
      kind: "certification",
      title: row.title.trim(),
      institution: trimmedOrUndefined(row.institution),
      year: numberOrUndefined(row.year),
    });
  }

  return {
    gender: trimmedOrUndefined(values.gender) as
      StaffOnboardingPayload["gender"] | undefined,
    dateOfBirth: trimmedOrUndefined(values.dateOfBirth),
    displayName: trimmedOrUndefined(values.displayName),

    staffCategory: trimmedOrUndefined(values.staffCategory) as
      StaffOnboardingPayload["staffCategory"] | undefined,
    reportsToUserId: trimmedOrUndefined(values.reportsToUserId),
    employmentType: trimmedOrUndefined(values.employmentType) as
      StaffOnboardingPayload["employmentType"] | undefined,
    dateOfJoining: trimmedOrUndefined(values.dateOfJoining),
    employeeCode: trimmedOrUndefined(values.employeeCode),

    councilRegistrations: values.councilRegistrations
      .map((row) =>
        // The pharmacist step asks only for the state pharmacy council number
        // and its valid-till date; there is no council picker beside it. The
        // row used to be dropped here for its empty council, so a pharmacist's
        // registration and valid-till were never saved and never shown again.
        values.staffCategory === "pharmacist" && row.councilName.trim() === ""
          ? { ...row, kind: "pharmacy" as const, councilName: PHARMACY_COUNCIL_NAME }
          : row,
      )
      .filter(
        (row) =>
          row.councilName.trim() !== "" && row.registrationNumber.trim() !== "",
      )
      .map((row) => ({
        kind: row.kind,
        councilName: row.councilName.trim(),
        registrationNumber: row.registrationNumber.trim(),
        registeredSince: numberOrUndefined(row.registeredSince),
        validTill: trimmedOrUndefined(row.validTill),
      })),
    qualifications,
    deviceCompetencies: values.deviceCompetencies,
    indemnityInsurer: trimmedOrUndefined(values.indemnityInsurer),
    indemnityValidTill: trimmedOrUndefined(values.indemnityValidTill),

    acceptingOnlineBookings: values.acceptingOnlineBookings,
    acceptingNewPatients: values.acceptingNewPatients,
    teleconsultationEnabled: values.teleconsultationEnabled,
    recurringDaysOff: values.recurringDaysOff,
    leaveNoticeDays: numberOrUndefined(values.leaveNoticeDays),
    consultationTypes: values.consultationTypes
      .filter((row) => row.name.trim() !== "")
      .map((row) => ({
        name: row.name.trim(),
        duration: numberOrUndefined(row.duration) ?? 15,
        durationUnit: row.durationUnit,
        amount: (row.amount.trim() || "0").replace(/[^0-9.]/g, "") || "0",
        taxRateId: row.taxRateId ?? null,
      })),
    // Only overridden rules are sent; the rest fall back to the clinic standard
    // simply by having no row of their own.
    slotRules: values.slotRules
      .filter((rule) => rule.useCustom)
      .map((rule) => ({
        ruleKey: rule.ruleKey as NonNullable<
          StaffOnboardingPayload["slotRules"]
        >[number]["ruleKey"],
        numericValue: numberOrUndefined(rule.numericValue),
        unit: trimmedOrUndefined(rule.unit) as NonNullable<
          StaffOnboardingPayload["slotRules"]
        >[number]["unit"],
        textValue: trimmedOrUndefined(rule.textValue),
      })),

    uiLanguage: trimmedOrUndefined(values.uiLanguage),
    professionalHeadline: trimmedOrUndefined(values.professionalHeadline),
    yearsInPractice: numberOrUndefined(values.yearsInPractice),
    profileSummary: trimmedOrUndefined(values.profileSummary),
    conditionsTreated: values.conditionsTreated,
    consultationLanguages: values.consultationLanguages,
    memberships: values.memberships
      .filter((row) => row.body.trim() !== "")
      .map((row) => ({
        body: row.body.trim(),
        membershipNumber: trimmedOrUndefined(row.membershipNumber),
        memberSince: numberOrUndefined(row.memberSince),
      })),
    publications: trimmedOrUndefined(values.publications),
    awards: trimmedOrUndefined(values.awards),
    profileLinks: values.profileLinks
      .filter((row) => row.url.trim() !== "")
      .map((row) => ({
        site: row.site as NonNullable<
          StaffOnboardingPayload["profileLinks"]
        >[number]["site"],
        url: row.url.trim(),
      })),

    consents: Object.entries(values.consents).map(
      ([consentKey, isGranted]) => ({
        consentKey: consentKey as NonNullable<
          StaffOnboardingPayload["consents"]
        >[number]["consentKey"],
        isGranted,
      }),
    ),
    declarationSigned: values.declarationSigned,
    dataUseAcknowledged: values.dataUseAcknowledged,
    declarationSignedName: trimmedOrUndefined(values.declarationSignedName),
    onboardingStatus,
  };
}

const findQualification = (
  detail: StaffOnboardingDetail,
  kind: string,
): StaffOnboardingValues["undergraduate"] => {
  const found = detail.qualifications.find((item) => item.kind === kind);
  if (!found) {
    return emptyQualificationRow();
  }
  return {
    key: found.id,
    title: found.title,
    institution: found.institution ?? "",
    year: found.year != null ? String(found.year) : "",
  };
};

/** Rebuilds form state from a saved staff member. */
export function fromStaffOnboardingDetail(
  user: UserItem & { staffOnboarding?: StaffOnboardingDetail | null },
): StaffOnboardingValues {
  const base = emptyStaffOnboardingValues();
  const detail = user.staffOnboarding;
  if (!detail) {
    return base;
  }

  const scheduleDetail = (detail as { schedule?: StaffScheduleDetail | null })
    .schedule;
  const slotRuleByKey = new Map(
    detail.slotRules.map((rule) => [rule.ruleKey, rule]),
  );

  return {
    ...base,
    gender: detail.gender ?? "",
    dateOfBirth: detail.dateOfBirth ?? "",
    displayName: detail.displayName ?? "",

    staffCategory: detail.staffCategory ?? "",
    reportsToUserId: detail.reportsToUserId ?? "",
    employmentType: detail.employmentType ?? "full_time",
    dateOfJoining: detail.dateOfJoining ?? "",
    employeeCode: detail.employeeCode ?? "",

    councilRegistrations:
      detail.councilRegistrations.length > 0
        ? detail.councilRegistrations.map((row) => ({
            key: row.id,
            kind: (row.kind === "pharmacy" ? "pharmacy" : "medical") as
              "medical" | "pharmacy",
            councilName: row.councilName,
            registrationNumber: row.registrationNumber,
            registeredSince:
              row.registeredSince != null ? String(row.registeredSince) : "",
            validTill: row.validTill ?? "",
          }))
        : [emptyCouncilRegistration()],
    undergraduate: findQualification(detail, "undergraduate"),
    postgraduate: findQualification(detail, "postgraduate"),
    highestQualification: findQualification(detail, "highest"),
    fellowships: detail.qualifications
      .filter((item) => item.kind === "fellowship")
      .map((item) => ({
        key: item.id,
        title: item.title,
        institution: item.institution ?? "",
        year: item.year != null ? String(item.year) : "",
      })),
    certifications: detail.qualifications
      .filter((item) => item.kind === "certification")
      .map((item) => ({
        key: item.id,
        title: item.title,
        institution: item.institution ?? "",
        year: item.year != null ? String(item.year) : "",
      })),
    deviceCompetencies: detail.deviceCompetencies ?? [],
    indemnityInsurer: detail.indemnityInsurer ?? "",
    indemnityValidTill: detail.indemnityValidTill ?? "",

    acceptingOnlineBookings: detail.acceptingOnlineBookings,
    acceptingNewPatients: detail.acceptingNewPatients,
    teleconsultationEnabled: detail.teleconsultationEnabled,
    recurringDaysOff: detail.recurringDaysOff ?? [],
    leaveNoticeDays: String(detail.leaveNoticeDays ?? 14),
    consultationTypes: detail.consultationTypes.map((row) => ({
      key: row.id,
      name: row.name,
      duration: String(row.duration),
      durationUnit: (row.durationUnit === "hours" ? "hours" : "minutes") as
        "minutes" | "hours",
      amount: String(row.amount ?? ""),
      taxRateId: row.taxRateId ?? null,
    })),
    slotRules: base.slotRules.map((rule) => {
      const saved = slotRuleByKey.get(rule.ruleKey);
      if (!saved) {
        return rule;
      }
      return {
        ...rule,
        useCustom: true,
        numericValue:
          saved.numericValue != null ? String(saved.numericValue) : "",
        unit: saved.unit ?? rule.unit,
        textValue: saved.textValue ?? rule.textValue,
      };
    }),

    uiLanguage: detail.uiLanguage ?? "",
    professionalHeadline: detail.professionalHeadline ?? "",
    yearsInPractice:
      detail.yearsInPractice != null ? String(detail.yearsInPractice) : "",
    profileSummary: detail.profileSummary ?? "",
    conditionsTreated: detail.conditionsTreated ?? [],
    consultationLanguages: detail.consultationLanguages ?? [],
    memberships: detail.memberships.map((row) => ({
      key: row.id,
      body: row.body,
      membershipNumber: row.membershipNumber ?? "",
      memberSince: row.memberSince != null ? String(row.memberSince) : "",
    })),
    publications: detail.publications ?? "",
    awards: detail.awards ?? "",
    profileLinks: detail.profileLinks.map((row) => ({
      key: row.id,
      site: row.site,
      url: row.url,
    })),

    consents: Object.fromEntries(
      detail.consents.map((item) => [item.consentKey, item.isGranted]),
    ),
    declarationSigned: detail.declarationSignedAt != null,
    dataUseAcknowledged: detail.dataUseAcknowledgedAt != null,
    declarationSignedName: detail.declarationSignedName ?? "",
    declarationDate: detail.declarationSignedAt
      ? String(detail.declarationSignedAt).slice(0, 10)
      : "",
    // The weekly timings are read back from the doctor's consultation
    // schedule, so the form shows what reception can actually book.
    ...(scheduleDetail
      ? {
          scheduleBranchId: scheduleDetail.branchId,
          weeklySchedule: fromStaffSchedule(
            scheduleDetail,
            base.weeklySchedule,
          ),
        }
      : {}),
  };
}

/** Counts for the consent tally shown beside the form. */
export function summariseConsents(values: StaffOnboardingValues) {
  const published = PUBLISH_CONSENT_ROWS.filter(
    (row) => values.consents[row.consentKey],
  ).length;
  const extraGranted = SEPARATE_CONSENT_ROWS.filter(
    (row) => values.consents[row.consentKey],
  ).length;

  return {
    published,
    withheld: PUBLISH_CONSENT_ROWS.length - published,
    lockedPrivate: NEVER_PUBLISHED_ROWS.length,
    extraGranted,
    extraTotal: SEPARATE_CONSENT_ROWS.length,
    recordLogged: values.declarationSigned && values.dataUseAcknowledged,
  };
}

export type { StaffFormValues };
