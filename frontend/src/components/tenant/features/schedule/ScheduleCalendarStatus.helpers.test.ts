import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  appointmentDropReasonFormSchema,
  canOverrideUnpaidConsultationStart,
  getAppointmentDropReasonOptions,
  isUnpaidConsultationGateError,
  resolveAppointmentDropReason,
  unpaidStartReasonFormSchema,
} from "./ScheduleCalendarStatus.helpers.ts";

describe("schedule calendar status helpers", () => {
  test("detects unpaid consultation gate only for the engaged transition", () => {
    assert.equal(
      isUnpaidConsultationGateError(
        "Engaged",
        "Consultation cannot start until consultation invoice is paid or waived.",
      ),
      true,
    );

    assert.equal(
      isUnpaidConsultationGateError(
        "Waiting",
        "Consultation cannot start until consultation invoice is paid or waived.",
      ),
      false,
    );
  });

  test("requires custom reason text when other is selected", () => {
    const result = unpaidStartReasonFormSchema.safeParse({
      reasonOption: "other",
      reasonOther: "   ",
    });

    assert.equal(result.success, false);
    assert.equal(
      result.error.issues.some(
        (issue) =>
          issue.path.join(".") === "reasonOther" &&
          issue.message === "Reason is required to proceed without payment.",
      ),
      true,
    );
  });

  test("allows billing, booking or EMR permissions to bypass the unpaid consultation gate", () => {
    assert.equal(
      canOverrideUnpaidConsultationStart(
        new Set(["tenant:finance.billing:payment"]),
      ),
      true,
    );
    assert.equal(
      canOverrideUnpaidConsultationStart(
        new Set(["tenant:opd.appointment:booking"]),
      ),
      true,
    );
    assert.equal(
      canOverrideUnpaidConsultationStart(
        new Set(["tenant:opd.consultation:emr"]),
      ),
      true,
    );
    assert.equal(
      canOverrideUnpaidConsultationStart(
        new Set(["tenant:opd.consultation:view"]),
      ),
      false,
    );
    assert.equal(
      canOverrideUnpaidConsultationStart(
        new Set(["tenant:finance.billing:invoice"]),
      ),
      false,
    );
  });
});

describe("appointment drop reason", () => {
  test("offers different presets for cancelling and no-showing", () => {
    const cancel = getAppointmentDropReasonOptions("Cancelled");
    const noShow = getAppointmentDropReasonOptions("Not Available");

    assert.ok(cancel.includes("Doctor unavailable"));
    assert.ok(noShow.includes("Patient did not arrive"));
    assert.ok(!noShow.includes("Doctor unavailable"));
    // Both must keep an escape hatch for anything the presets miss.
    assert.ok(cancel.includes("other"));
    assert.ok(noShow.includes("other"));
  });

  test("resolves a picked preset to itself", () => {
    assert.equal(
      resolveAppointmentDropReason("Doctor unavailable", ""),
      "Doctor unavailable",
    );
  });

  test("resolves 'other' to the typed text, trimmed", () => {
    assert.equal(
      resolveAppointmentDropReason("other", "  Patient moved city  "),
      "Patient moved city",
    );
  });

  test("returns null rather than a blank reason the API would reject", () => {
    assert.equal(resolveAppointmentDropReason("other", "   "), null);
    assert.equal(resolveAppointmentDropReason("other", undefined), null);
    assert.equal(resolveAppointmentDropReason("", "anything"), null);
  });

  test("requires a selection", () => {
    const result = appointmentDropReasonFormSchema.safeParse({
      reasonOption: "",
      reasonOther: "",
    });
    assert.equal(result.success, false);
  });

  test("requires free text only when 'other' is picked", () => {
    assert.equal(
      appointmentDropReasonFormSchema.safeParse({
        reasonOption: "other",
        reasonOther: "",
      }).success,
      false,
    );
    assert.equal(
      appointmentDropReasonFormSchema.safeParse({
        reasonOption: "Doctor unavailable",
        reasonOther: "",
      }).success,
      true,
    );
  });
});
