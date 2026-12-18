import assert from "node:assert/strict";
import test from "node:test";

import {
  buildViewConsultationTimeline,
  buildViewConsultationPatientSummary,
  getActualConsultationWindow,
  getViewConsultationLabOrders,
  getViewConsultationNoteSections,
} from "./view-consultation.helpers.ts";

test("getViewConsultationNoteSections removes internal markers from clinical notes", () => {
  const sections = getViewConsultationNoteSections({
    consultationNotes: "Fallback note",
    additionalNotes: `Clinical summary

[START_CONSULTATION_SYMPTOMS]
Burning micturition

[START_CONSULTATION_ALLERGIES]
Latex

[START_CONSULTATION_FOLLOW_UP_NOTES]
Review after 1 week`,
  });

  assert.equal(sections.clinicalNotes, "Clinical summary");
  assert.deepEqual(sections.symptoms, ["Burning micturition"]);
  assert.deepEqual(sections.allergies, ["Latex"]);
  assert.equal(sections.followUpNotes, "Review after 1 week");
});

test("getViewConsultationLabOrders shows the lab order as recorded, inventing nothing", () => {
  const items = getViewConsultationLabOrders([
    {
      id: "order-1",
      priority: "Urgent",
      status: "Sample Collected",
      sampleId: null,
      collectedBy: "",
      tests: [
        { testId: "cbc", testName: "CBC", shortName: "CBC", status: "Completed", results: [{ paramName: "Hb", value: "13.5" }] },
        { testId: "urine", testName: "", shortName: "Urine R/M", status: "", results: [] },
      ],
    },
  ] as never);

  assert.equal(items.length, 2);
  assert.equal(items[0]?.priority, "Urgent");
  assert.equal(items[0]?.result, "Hb: 13.5");
  assert.equal(items[1]?.testName, "Urine R/M");
  // A test without its own status takes the order's.
  assert.equal(items[1]?.status, "Sample Collected");
  // No sample or lab on the order: none shown, not "As advised".
  assert.equal(items[0]?.specimen, null);
  assert.equal(items[0]?.lab, null);
});

test("buildViewConsultationPatientSummary keeps medical history separate from past diagnoses", () => {
  const summary = buildViewConsultationPatientSummary({
    sidebarPatient: {
      allergies: [],
      medicalHistory: ["Asthma"],
      currentMedications: [],
    },
    prescriptionPatient: {
      allergies: [],
      medicalHistory: [],
      currentMedications: [],
    },
    noteAllergies: ["Latex"],
    timelineDiagnosis: ["Hypertension (2020)", "Type 2 Diabetes (2022)"],
    timelineMedications: ["Amlodipine 5mg OD"],
    currentPrescriptionMedications: ["Paracetamol 100mg"],
  });

  assert.deepEqual(summary.allergies, ["Latex"]);
  assert.deepEqual(summary.medicalHistory, ["Asthma"]);
  assert.deepEqual(summary.pastDiagnoses, [
    "Hypertension (2020)",
    "Type 2 Diabetes (2022)",
  ]);
  assert.deepEqual(summary.currentMedications, [
    "Paracetamol 100mg",
    "Amlodipine 5mg OD",
  ]);
});

const HISTORY = [
  { at: "2026-10-14T10:52:57.000Z", kind: "booked", status: "scheduled", previousStatus: null, actorName: null, actorNamespace: "patient", cancellationReason: null, appointmentDate: null, startTime: null },
  { at: "2026-10-14T11:28:15.000Z", kind: "status", status: "checked_in", previousStatus: "confirmed", actorName: "Asha Desk", actorNamespace: "tenant", cancellationReason: null, appointmentDate: null, startTime: null },
  { at: "2026-10-14T11:28:21.000Z", kind: "status", status: "in_consultation", previousStatus: "checked_in", actorName: "Dinesh Verma", actorNamespace: "tenant", cancellationReason: null, appointmentDate: null, startTime: null },
  { at: "2026-10-14T11:41:21.000Z", kind: "status", status: "completed", previousStatus: "in_consultation", actorName: "Dinesh Verma", actorNamespace: "tenant", cancellationReason: null, appointmentDate: null, startTime: null },
] as never;

test("buildViewConsultationTimeline uses only recorded events and their own times", () => {
  const events = buildViewConsultationTimeline({
    history: HISTORY,
    prescriptionDetail: {
      context: { doctorName: "Dinesh Verma", prescribedAt: "2026-10-14T11:40:00.000Z" },
      diagnosis: ["Acne"],
      items: [{ id: "rx-1", medication: "Adapalene" }],
      followUpDate: null,
    },
    vitals: { bp: "120/80", recordedAt: "2026-10-14T11:30:00.000Z", recordedBy: null },
    labOrders: [],
  } as never);

  assert.deepEqual(
    events.map((event) => event.event),
    [
      "Appointment booked",
      "Patient checked in (Waiting)",
      "Consultation started (Engaged)",
      "Vitals recorded - BP 120/80",
      "Prescription issued (1 medicine; diagnosis Acne)",
      "Consultation completed (Checked Out)",
    ],
  );
  assert.equal(events[0]?.actor, "Patient (online)");
  assert.equal(events[1]?.actor, "Asha Desk");
  // Nobody was recorded against the vitals, so nobody is named.
  assert.equal(events[3]?.actor, null);
});

test("buildViewConsultationTimeline leaves out what has no recorded time", () => {
  const events = buildViewConsultationTimeline({
    history: [],
    prescriptionDetail: {
      context: { doctorName: "Dr. Ravi", prescribedAt: null },
      diagnosis: ["UTI"],
      items: [],
    },
    vitals: null,
    labOrders: [],
  } as never);

  assert.deepEqual(events, []);
});

test("getActualConsultationWindow reads when the consultation really ran", () => {
  const window = getActualConsultationWindow(HISTORY);
  assert.equal(window.startedAt, "2026-10-14T11:28:21.000Z");
  assert.equal(window.endedAt, "2026-10-14T11:41:21.000Z");
  assert.equal(window.minutes, 13);
  assert.deepEqual(getActualConsultationWindow([]), {
    startedAt: null,
    endedAt: null,
    minutes: null,
  });
});

test("note sections carry the Examination tab", () => {
  const sections = getViewConsultationNoteSections({
    consultationNotes: "",
    additionalNotes: `History noted

[START_CONSULTATION_EXAMINATION]
Plaques on both elbows`,
  });
  assert.equal(sections.clinicalNotes, "History noted");
  assert.equal(sections.examination, "Plaques on both elbows");
});

test("lab orders keep each result with its unit, range and flag", () => {
  const items = getViewConsultationLabOrders([
    {
      id: "order-1",
      priority: "Routine",
      status: "Processing",
      sampleId: "SMP-1",
      collectedBy: null,
      orderDate: "2026-10-10",
      reportFileUrl: "/files/report.pdf",
      reportFileName: "report.pdf",
      tests: [
        {
          testId: "lipid",
          testName: "Lipid Profile",
          shortName: "LIPID",
          status: "Processing",
          results: [
            {
              paramName: "Total Cholesterol",
              value: "232",
              unit: "mg/dL",
              refRange: "<200",
              flag: "High",
            },
            {
              paramName: "HDL",
              value: "",
              unit: "mg/dL",
              refRange: ">40",
              flag: "Normal",
            },
          ],
        },
      ],
    },
  ] as never);
  assert.deepEqual(items[0]?.results, [
    {
      paramName: "Total Cholesterol",
      value: "232",
      unit: "mg/dL",
      refRange: "<200",
      flag: "High",
    },
  ]);
  assert.equal(items[0]?.orderedAt, "2026-10-10");
  assert.equal(items[0]?.reportUrl, "/files/report.pdf");
});

test("timeline adds the record's follow-up booking, referrals and payments at their own times", () => {
  const timeline = buildViewConsultationTimeline({
    history: [],
    prescriptionDetail: null,
    vitals: null,
    labOrders: [
      {
        id: "o1",
        orderDate: "2026-10-10",
        tests: [{ testName: "TSH" }],
        doctorName: "Dr A",
        reportUploadedAt: null,
      },
    ] as never,
    record: {
      appointmentId: "a1",
      booking: {
        bookedAt: "2026-10-09T10:00:00.000Z",
        bookingReference: null,
        rescheduledFromAppointmentId: null,
        services: [],
      },
      prescription: null,
      followUpAppointment: {
        appointmentId: "a2",
        appointmentDate: "2026-10-29",
        startTime: "12:15",
        status: "scheduled",
        doctorName: "Dr A",
        tokenNumber: null,
        bookedAt: "2026-10-10T07:00:00.000Z",
      },
      followUpOf: null,
      referrals: [
        {
          id: "r1",
          referralNumber: "REF-1",
          referralType: "External-Out",
          urgency: "Emergency",
          status: "Pending",
          targetDoctorName: "Dr M",
          targetDepartmentName: null,
          targetHospitalName: "City",
          diagnosis: null,
          reason: null,
          notes: null,
          referralDate: "2026-10-10",
          targetAppointmentDate: null,
          createdAt: "2026-10-10T07:05:00.000Z",
          createdByName: "Dr A",
        },
      ],
      invoice: {
        id: "i1",
        invoiceNumber: "INV-1",
        status: "paid",
        date: "2026-10-10",
        subtotal: 500,
        discount: 0,
        tax: 0,
        total: 500,
        amountPaid: 500,
        amountDue: 0,
        items: [],
        payments: [
          {
            amount: 500,
            method: "UPI",
            status: "success",
            paidAt: "2026-10-10T07:10:00.000Z",
            reference: null,
          },
          {
            amount: 500,
            method: "Card",
            status: "failed",
            paidAt: "2026-10-10T07:09:00.000Z",
            reference: null,
          },
        ],
      },
    },
  });

  assert.deepEqual(
    timeline.map((item) => [item.event, item.type]),
    [
      ["Lab order placed: TSH", "action"],
      ["Follow-up visit booked for 29 Oct 2026, 12:15", "info"],
      ["Referral REF-1 raised to Dr M, City", "alert"],
      ["Payment received: \u20B9500 by UPI", "system"],
    ],
  );
  // The order date has no time, so none is shown.
  assert.doesNotMatch(timeline[0]?.time ?? "", /am|pm/i);
});

// A delivered lab report on the doctor's side (16-10-2026).
const delivered = {
  id: "LAB-JSON-005",
  priority: "Routine",
  status: "Delivered",
  orderDate: "2026-10-12",
  sampleId: "S-1",
  collectedBy: "",
  reportFileUrl: null,
  reportFileName: null,
  reportAcknowledgedAt: null,
  reportAcknowledgedByName: null,
  tests: [
    // The test line lags behind the order.
    { testId: "JSN-CBC", testName: "Complete Blood Count", status: "Processing", results: [] },
  ],
};

test("shows the order's own status, a report link and the receive action", () => {
  const [item] = getViewConsultationLabOrders([delivered] as never);
  assert.equal(item.status, "Delivered");
  assert.equal(item.reportUrl, "/api/v1/lab/orders/LAB-JSON-005/report/pdf");
  assert.equal(item.canAcknowledge, true);
  assert.equal(item.orderId, "LAB-JSON-005");
});

test("is not receivable before the lab has a report", () => {
  const [item] = getViewConsultationLabOrders([
    { ...delivered, status: "Processing" },
  ] as never);
  assert.equal(item.canAcknowledge, false);
  assert.equal(item.reportUrl, null);
});

test("carries the receipt once marked", () => {
  const [item] = getViewConsultationLabOrders([
    {
      ...delivered,
      reportAcknowledgedAt: "2026-10-16T08:00:00.000Z",
      reportAcknowledgedByName: "Dr. Delaware",
    },
  ] as never);
  assert.equal(item.reportAcknowledgedByName, "Dr. Delaware");
});
