import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { canAccessTenantPath } from "../../../../lib/tenant-permissions.ts";
import { TEST_ACCESS } from "../../../../lib/__fixtures__/test-manifest.ts";

/**
 * "Reception can book OPD consultations and procedures, but must not see or
 * open the consultation or procedure record."
 *
 * Reported from a receptionist's screen with a procedure record — consumables,
 * sign-offs — open over the OPD calendar. The router and the API already refused
 * both records to the Reception role; the booking screens simply offered the way
 * in anyway, and the procedure record opens as a modal where no route guard runs.
 */

const FEATURES = path.join(import.meta.dirname, "..");
const read = (relative: string) =>
  fs
    .readFileSync(path.join(FEATURES, relative), "utf8")
    // Comments name the permissions and the old behaviour; only code counts.
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");

const hookSource = fs.readFileSync(
  path.join(import.meta.dirname, "use-clinical-record-access.ts"),
  "utf8",
);
const CONSULTATION_RECORD_PATH = hookSource.match(
  /CONSULTATION_RECORD_PATH = "([^"]+)"/,
)?.[1] as string;
const CONSULTATION_RECORD_VIEW_PATH = hookSource.match(
  /CONSULTATION_RECORD_VIEW_PATH = "([^"]+)"/,
)?.[1] as string;
const PROCEDURE_RECORD_PATH = hookSource.match(
  /PROCEDURE_RECORD_PATH = "([^"]+)"/,
)?.[1] as string;

/** The Reception role's OPD and procedure permissions, as `/auth/me` returned them. */
const RECEPTION = new Set([
  "tenant:nav.opd.appointments:read",
  "tenant:nav.opd.follow-ups:read",
  "tenant:nav.opd.queue:read",
  "tenant:nav.opd.referrals:read",
  "tenant:nav.procedures.room-schedule:read",
  "tenant:nav.procedures.rooms:read",
  "tenant:nav.procedures.schedule:read",
  "tenant:nav.procedures.scheduled:read",
  "tenant:opd.appointment:booking",
  "tenant:opd.consultation:view",
  "tenant:procedure.catalog:read",
  "tenant:procedure.packages:read",
  "tenant:procedure.rooms:read",
]);

describe("who may open a clinical record", () => {
  test("the probe paths are the real record routes", () => {
    assert.match(CONSULTATION_RECORD_PATH, /^\/opd\/consultations\/[^/]+\/start$/);
    assert.equal(PROCEDURE_RECORD_PATH, "/procedures/record");
  });

  test("reception may book and read the consultation, but may not write either record", () => {
    assert.equal(canAccessTenantPath(TEST_ACCESS, "/opd/appointments", RECEPTION), true);
    assert.equal(canAccessTenantPath(TEST_ACCESS, CONSULTATION_RECORD_VIEW_PATH, RECEPTION), true);
    assert.equal(canAccessTenantPath(TEST_ACCESS, CONSULTATION_RECORD_PATH, RECEPTION), false);
    assert.equal(canAccessTenantPath(TEST_ACCESS, PROCEDURE_RECORD_PATH, RECEPTION), false);
  });

  test("booking alone opens neither the record nor its read-only view", () => {
    const crm = new Set(
      [...RECEPTION].filter((slug) => slug !== "tenant:opd.consultation:view"),
    );
    assert.equal(canAccessTenantPath(TEST_ACCESS, CONSULTATION_RECORD_VIEW_PATH, crm), false);
    assert.equal(canAccessTenantPath(TEST_ACCESS, CONSULTATION_RECORD_PATH, crm), false);
  });

  test("a clinician keeps both", () => {
    const clinician = new Set([
      ...RECEPTION,
      "tenant:opd.consultation:emr",
      "tenant:procedure.workflow:read",
    ]);
    assert.equal(canAccessTenantPath(TEST_ACCESS, CONSULTATION_RECORD_PATH, clinician), true);
    assert.equal(canAccessTenantPath(TEST_ACCESS, PROCEDURE_RECORD_PATH, clinician), true);
  });
});

describe("booking screens offer the records only to roles that may open them", () => {
  test("OPD calendar: grid syringe, list actions, popup EMR and procedure row, and the record modal", () => {
    const page = read("schedule/ScheduleCalendarPage.tsx");
    assert.match(page, /canOpenProcedureRecord \? \(\s*(<CalendarTooltip[^>]*>\s*)?<button/);
    assert.match(page, /\.\.\.\(canViewConsultationRecord \? \[\{\s*key: "emr"/);
    assert.match(page, /\.\.\.\(canOpenProcedureRecord && bookingInvolvesProcedure\(appt\) \? \[\{\s*key: "procedure"/);
    assert.match(page, /consultationRecordPath\(appt, canOpenConsultationRecord\)/);
    assert.match(page, /\{canViewConsultationRecord \? \(\s*(<CalendarTooltip[^>]*>\s*)?<Button[\s\S]{0,900}?EMR\s*<\/Button>/);
    assert.match(page, /\{canOpenProcedureRecord && hasProcedureHalf \? \(\s*<div className=\{FIELD_ROW\}>\s*<label className=\{FIELD_LABEL\}>Procedure<\/label>/);
    assert.match(page, /open=\{Boolean\(recordEntry\) && canOpenProcedureRecord\}/);
  });

  test("procedure calendar: card Open, popup EMR and Record, and the record modal", () => {
    const page = read("procedures/ScheduledProceduresPage.tsx");
    assert.equal((page.match(/canOpenProcedureRecord\s*\?/g) ?? []).length, 2);
    assert.match(page, /open=\{Boolean\(recordEntry\) && canOpenProcedureRecord\}/);

    const calendar = read("procedures/ProcedureScheduleCalendar.tsx");
    assert.match(calendar, /onOpenRecord\?: \(item: ProcedureScheduledCase\) => void;/);
    assert.match(calendar, /\.\.\.\(onOpenRecord\s*\?\s*\[\s*\{\s*key: "open"/);

    const modal = read("procedures/ProcedureBookingModal.tsx");
    assert.match(modal, /onOpenRecord\?: \(\) => void;/);
    assert.match(modal, /\{canOpenConsultationRecord \? \(\s*<Button/);
    assert.equal((modal.match(/\{onOpenRecord \? \(/g) ?? []).length, 2);
    assert.match(modal, /if \(!canOpenConsultationRecord\) return;/, "no EMR lookup for reception");
  });

  test("queue: View Details, vitals and AI intake", () => {
    const page = read("consultations/ConsultationQueuePage.tsx");
    assert.match(page, /const viewConsultation = canViewConsultationRecord\s*\?/);
    assert.doesNotMatch(page, /onView=\{\(?(id)?\)? =>\s*navigateTo\(`\/opd\/consultations/);
    assert.match(page, /hasPermissionSlug\(permissionSlugs, "tenant:opd\.consultation:emr"\)/);
    assert.equal((page.match(/\{onView \? \(\s*</g) ?? []).length, 3);
  });

  test("follow-ups, patient appointments, patient journey and the patient quick sidebar", () => {
    const followUps = read("consultations/FollowUpManagementPage.tsx");
    assert.equal((followUps.match(/canViewConsultationRecord/g) ?? []).length >= 5, true);

    const appointments = read("patients/PatientAppointmentsPage.tsx");
    assert.match(appointments, /onViewFull=\{canViewConsultationRecord \? handleViewFull : undefined\}/);

    const journey = read("patients/journey/PatientJourneyPage.tsx");
    assert.match(journey, /onAdvise=\{\s*canOpenProcedureRecord/);

    const sidebar = fs.readFileSync(
      path.join(FEATURES, "../dashboard/shell/PatientQuickSidebar.tsx"),
      "utf8",
    );
    assert.match(sidebar, /\{canOpenConsultationRecord\s*\?\s*renderAction\(\s*"Go to EMR"/);
  });
});
