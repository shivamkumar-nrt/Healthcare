import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  buildFollowUpWhatsAppMessage,
  buildFollowUpsCsv,
  filterFollowUps,
  getFollowUpConsultationDisplayId,
  getFollowUpPatientDisplayId,
  toFollowUpListItem,
} from "./follow-up-management.helpers.ts";

const sampleFollowUps = [
  toFollowUpListItem({
    id: "follow-up-1",
    appointmentId: "appointment-1",
    consultationId: "appointment-1",
    consultationDisplayId: "T-001",
    patientId: "patient-1",
    patientNumber: "001001",
    patientName: "Aarav Sharma",
    patientAge: 41,
    patientGender: "Male",
    patientPhone: "9876543210",
    doctorName: "Dr. Rajesh Kumar",
    department: "Cardiology",
    branch: "Main Branch",
    diagnosis: ["Essential hypertension (I10)"],
    chiefComplaint: "Blood pressure follow-up",
    originalDate: "2026-03-20",
    followUpDate: "2026-03-28",
    status: "scheduled",
    mode: "In-Person",
    notes: "Review BP log",
    daysUntil: 1,
    followUpTests: ["ECG"],
    followUpMonitoring: ["BP"],
  }),
  toFollowUpListItem({
    id: "follow-up-2",
    appointmentId: "appointment-2",
    consultationId: "appointment-2",
    consultationDisplayId: "T-002",
    patientId: "patient-2",
    patientNumber: "001002",
    patientName: "Sunita Devi",
    patientAge: 58,
    patientGender: "Female",
    patientPhone: null,
    doctorName: "Dr. Rajesh Kumar",
    department: "Cardiology",
    branch: "Main Branch",
    diagnosis: ["Atrial Fibrillation (I48.91)"],
    chiefComplaint: "Rhythm review",
    originalDate: "2026-03-10",
    followUpDate: "2026-03-20",
    status: "overdue",
    mode: "Video",
    notes: "Echo follow-up",
    daysUntil: -2,
    followUpTests: [],
    followUpMonitoring: [],
  }),
];

describe("follow-up management helpers", () => {
  test("filters by search, status, doctor, and period", () => {
    const result = filterFollowUps(sampleFollowUps, {
      searchQuery: "001002",
      statusFilter: "Overdue",
      doctorFilter: "Dr. Rajesh Kumar",
      periodFilter: "overdue",
    });

    assert.equal(result.length, 1);
    assert.equal(result[0]?.patientName, "Sunita Devi");
  });

  test("builds export csv with visible follow-up fields", () => {
    const csv = buildFollowUpsCsv(sampleFollowUps);

    assert.match(csv, /Patient,Patient ID,Follow-up Date/);
    assert.match(csv, /Aarav Sharma/);
    assert.match(csv, /001001/);
    assert.match(csv, /T-001/);
    assert.doesNotMatch(csv, /appointment-1/);
    assert.match(csv, /Scheduled/);
    assert.match(csv, /Sunita Devi/);
    assert.match(csv, /Overdue/);
  });

  test("the WhatsApp reminder names the patient, the doctor and the date", () => {
    const message = buildFollowUpWhatsAppMessage(sampleFollowUps[0]!, "Twacha");

    assert.match(message, /^Hello Aarav Sharma,/);
    assert.match(message, /Dr\. Rajesh Kumar/);
    // en-IN puts a comma before the year — pinned as the locale renders it
    // rather than as it reads, so a locale change is a visible test failure.
    assert.match(message, /Sat, 28 Mar, 2026/);
    assert.match(message, /— Twacha$/);
  });

  test("the reminder carries no clinical detail", () => {
    // It goes out over a staff member's personal WhatsApp and may be seen by
    // whoever else looks at that phone, so diagnosis and complaint stay out of
    // it. This is the assertion that stops someone "helpfully" adding them.
    const message = buildFollowUpWhatsAppMessage(sampleFollowUps[0]!, "Twacha");

    assert.doesNotMatch(message, /hypertension/i);
    assert.doesNotMatch(message, /Blood pressure/i);
    assert.doesNotMatch(message, /I10/);
    assert.doesNotMatch(message, /Review BP log/i);
  });

  test("appends the time only when the follow-up has one", () => {
    assert.match(
      buildFollowUpWhatsAppMessage(
        { ...sampleFollowUps[0]!, followUpTime: "11:30 AM" },
        null,
      ),
      /on Sat, 28 Mar, 2026 at 11:30 AM\./,
    );
    assert.match(
      buildFollowUpWhatsAppMessage({ ...sampleFollowUps[0]!, followUpTime: "  " }, null),
      /on Sat, 28 Mar, 2026\. /,
    );
  });

  test("falls back to the raw date rather than printing Invalid Date", () => {
    const message = buildFollowUpWhatsAppMessage(
      { ...sampleFollowUps[0]!, followUpDate: "not-a-date" },
      null,
    );

    assert.match(message, /on not-a-date\./);
    assert.doesNotMatch(message, /Invalid Date/);
  });

  test("omits the sign-off when the clinic name is missing", () => {
    const message = buildFollowUpWhatsAppMessage(sampleFollowUps[0]!, "  ");

    assert.doesNotMatch(message, /—/);
    assert.match(message, /reschedule\.$/);
  });
});

test("follow-up ids never fall back to a uuid", () => {
  const uuid = "01a19bd1-d73b-7054-9d8c-a61cd980cb10";
  const item = toFollowUpListItem({
    ...sampleFollowUps[0],
    consultationId: uuid,
    consultationDisplayId: null,
    patientId: uuid,
    patientNumber: null,
  } as never);

  assert.equal(item.patientNumber, "—");
  assert.equal(item.consultationDisplayId, "—");
  assert.equal(getFollowUpPatientDisplayId({ patientId: uuid }), "—");
  assert.equal(getFollowUpConsultationDisplayId({ consultationId: uuid }), "—");
});
