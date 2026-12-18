import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";

import {
  buildConsultationReferralPayload,
  buildConsultationReferralSchema,
  describeReferralTarget,
  describeReferralDoctorAvailability,
  emptyConsultationReferral,
  formatReferralDiagnosis,
  referralErrorField,
} from "./consultation-referral.helpers.ts";
import {
  CONSULTATION_PRINTABLE_SECTION_IDS,
  CONSULTATION_SECTION_DEFINITIONS,
} from "./consultation-sections.ts";

const schema = buildConsultationReferralSchema({
  currentDoctorId: "doctor-me",
  today: "2026-11-13",
});

const issues = (values: object) => {
  const result = schema.safeParse({ ...emptyConsultationReferral(), ...values });
  return result.success
    ? {}
    : Object.fromEntries(
        result.error.issues.map((issue) => [issue.path.join("."), issue.message]),
      );
};

describe("consultation referral form", () => {
  test("an internal referral needs another doctor of the clinic", () => {
    assert.ok(issues({}).targetDoctorId);
    assert.match(
      issues({ targetDoctorId: "doctor-me" }).targetDoctorId,
      /other than the consulting doctor/,
    );
    assert.deepEqual(issues({ targetDoctorId: "doctor-2" }), {});
  });

  test("an outside referral needs the doctor and department, and usable contacts", () => {
    const missing = issues({ referralType: "External-Out" });
    assert.ok(missing.targetDoctorName);
    assert.ok(missing.targetDepartmentName);

    const badContacts = issues({
      referralType: "External-Out",
      targetDoctorName: "Dr. Nair",
      targetDepartmentName: "Cardiology",
      targetDoctorEmail: "not-an-email",
      targetDoctorPhone: "call me",
    });
    assert.ok(badContacts.targetDoctorEmail);
    assert.ok(badContacts.targetDoctorPhone);
  });

  test("the patient cannot be asked to be seen in the past", () => {
    assert.ok(
      issues({ targetDoctorId: "doctor-2", targetAppointmentDate: "2026-11-12" })
        .targetAppointmentDate,
    );
    assert.deepEqual(
      issues({ targetDoctorId: "doctor-2", targetAppointmentDate: "2026-11-13" }),
      {},
    );
  });
});

describe("buildConsultationReferralPayload", () => {
  test("sends an internal referral with the picked doctor's department", () => {
    const payload = buildConsultationReferralPayload(
      {
        ...emptyConsultationReferral("Psoriasis (L40.0)"),
        targetDoctorId: "doctor-2",
        targetDoctorName: "left over from the other tab",
        urgency: "Urgent",
        reason: "  Joint pain  ",
      },
      { departmentId: "dept-rheum" },
    );
    assert.deepEqual(payload, {
      referralType: "Internal",
      urgency: "Urgent",
      diagnosis: "Psoriasis (L40.0)",
      reason: "Joint pain",
      notes: undefined,
      targetAppointmentDate: undefined,
      targetDoctorId: "doctor-2",
      targetDepartmentId: "dept-rheum",
    });
  });

  test("sends an outside referral without any internal doctor", () => {
    const payload = buildConsultationReferralPayload(
      {
        ...emptyConsultationReferral(),
        referralType: "External-Out",
        targetDoctorId: "doctor-2",
        targetDoctorName: "Dr. Nair",
        targetDepartmentName: "Cardiology",
        targetHospitalName: "",
      },
      null,
    );
    assert.equal(payload.targetDoctorId, undefined);
    assert.equal(payload.targetDoctorName, "Dr. Nair");
    assert.equal(payload.targetHospitalName, undefined);
    // Nothing the server reads from the consultation itself is sent.
    assert.equal("patientId" in payload, false);
    assert.equal("sourceDoctorId" in payload, false);
  });
});

describe("referral display helpers", () => {
  test("joins the consultation's diagnoses with their codes", () => {
    assert.equal(
      formatReferralDiagnosis([
        { code: "L40.0", description: "Psoriasis vulgaris" },
        { code: "", description: "Eczema" },
        { code: "R51", description: "" },
      ]),
      "Psoriasis vulgaris (L40.0); Eczema; R51",
    );
  });

  test("describes where the patient was referred", () => {
    assert.equal(
      describeReferralTarget({
        referredTo: "Dr. Nair",
        referredToDept: "Cardiology",
        referredToHospital: "Manipal Hospital",
      }),
      "Dr. Nair · Cardiology · Manipal Hospital",
    );
    assert.equal(
      describeReferralTarget({ referredTo: "Dr. Mehta", referredToDept: "" }),
      "Dr. Mehta",
    );
  });

  test("puts an API refusal under the field it is about", () => {
    assert.equal(referralErrorField("Enter a valid doctor email"), "targetDoctorEmail");
    assert.equal(
      referralErrorField("Target doctor must be different from the referring doctor"),
      "targetDoctorId",
    );
    assert.equal(referralErrorField("Appointment not found"), null);
  });
});

describe("the Referral section", () => {
  test("sits right under Follow-Up and matches the backend's section list", () => {
    const ids = CONSULTATION_SECTION_DEFINITIONS.map((section) => section.id);
    assert.equal(ids[ids.indexOf("followUp") + 1], "referral");

    const backend = readFileSync(
      join(
        process.cwd(),
        "..",
        "backend",
        "src",
        "modules",
        "settings",
        "consultation-layout-settings.defaults.ts",
      ),
      "utf8",
    );
    // Each list on its own: the file also holds the printable sections.
    const idsIn = (listName: string) => {
      const start = backend.indexOf(`export const ${listName} = [`);
      const block = backend.slice(start, backend.indexOf("]", start));
      return [...block.matchAll(/^\s+'([A-Za-z]+)',$/gm)].map(
        (match) => match[1],
      );
    };
    assert.deepEqual(idsIn("CONSULTATION_LAYOUT_SECTIONS"), ids);
    // The sections a clinic can leave off the print (17-11-2026).
    assert.deepEqual(
      idsIn("CONSULTATION_PRINTABLE_SECTIONS"),
      [...CONSULTATION_PRINTABLE_SECTION_IDS],
    );
  });
});

// QA 04-12-2026 (AdminDoctor #231): referring to a doctor for a date they do
// not work gave no warning. The panel reads the doctor's slots for that date.
describe("describeReferralDoctorAvailability", () => {
  const slot = (isAvailable: boolean) => ({ isAvailable });
  const NOT_SCHEDULED = "The selected doctor is not scheduled on this date.";

  test("warns when the doctor has no sitting that day", () => {
    assert.equal(describeReferralDoctorAvailability({ slots: [] }), NOT_SCHEDULED);
  });

  test("warns when the doctor has no schedule at the branch", () => {
    assert.equal(
      describeReferralDoctorAvailability({
        error: "No active schedule found for the selected doctor and branch.",
      }),
      NOT_SCHEDULED,
    );
  });

  test("warns when every slot that day is taken", () => {
    assert.equal(
      describeReferralDoctorAvailability({ slots: [slot(false), slot(false)] }),
      "The selected doctor has no free slots on this date.",
    );
  });

  test("says nothing when the doctor has a free slot", () => {
    assert.equal(
      describeReferralDoctorAvailability({ slots: [slot(false), slot(true)] }),
      null,
    );
  });

  test("says nothing when the check itself failed for another reason", () => {
    assert.equal(
      describeReferralDoctorAvailability({ error: "Network error" }),
      null,
    );
  });
});
