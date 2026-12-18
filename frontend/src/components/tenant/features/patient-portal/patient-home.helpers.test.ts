import assert from "node:assert/strict";
import test from "node:test";

import {
  buildActivityFeed,
  buildActivityFilters,
  buildAttentionItems,
  buildBillingLedger,
  buildPortalHeaderChips,
  buildHealthJourney,
  buildSafetyFlags,
  buildSparklinePoints,
  buildVisitSummary,
  buildVitalTrends,
  daysUntil,
  formatRelativeDay,
  getDueFollowUps,
  getRefillAlerts,
  getUpcomingAppointments,
  groupActivityByYear,
  parsePortalDate,
  resolveGreeting,
} from "./patient-home.helpers.ts";
import { EMPTY_PORTAL_PATIENT_DETAILS } from "@/services/patient-portal.service";
import type {
  PatientPortalAppointment,
  PatientPortalData,
  PatientPortalEmrMedication,
  PatientPortalEmrVital,
  PatientPortalInvoice,
  PatientPortalPrescription,
  PatientPortalRecord,
} from "@/services/patient-portal.service";

const NOW = new Date("2026-03-12T10:00:00");

const ROUTES = {
  invoices: "/invoices",
  appointments: "/appointments",
  prescriptions: "/prescriptions",
  records: "/records",
  book: "/book",
};

function appointment(
  overrides: Partial<PatientPortalAppointment> = {},
): PatientPortalAppointment {
  return {
    id: "APT-1",
    clinicName: "Klinivate MG Road",
    clinicLogo: "KM",
    doctorName: "Dr. Ananya Reddy",
    doctorAvatar: "AR",
    department: "General Medicine",
    date: "2026-03-15",
    time: "10:30 AM",
    type: "In-Person",
    status: "Upcoming",
    consultationFee: 800,
    appointmentType: "Follow-up",
    notes: "",
    prescriptionId: null,
    invoiceId: null,
    canReschedule: true,
    meeting: null,
    ...overrides,
  };
}

function invoice(
  overrides: Partial<PatientPortalInvoice> = {},
): PatientPortalInvoice {
  return {
    id: "INV-1",
    invoiceNo: "KMR-2026-0451",
    clinicName: "Klinivate MG Road",
    doctorName: "Dr. Ananya Reddy",
    date: "2026-03-15",
    dueDate: "2026-03-15",
    status: "Pending",
    items: [],
    discount: 0,
    total: 800,
    currency: "INR",
    paymentMethod: null,
    paidDate: null,
    refundStatus: null,
    refundAmount: null,
    refundRequestedDate: null,
    refundProcessedDate: null,
    appointmentId: "APT-1",
    ...overrides,
  };
}

function prescription(
  overrides: Partial<PatientPortalPrescription> = {},
): PatientPortalPrescription {
  return {
    id: "PRE-1",
    doctorName: "Dr. Ananya Reddy",
    doctorAvatar: "AR",
    department: "General Medicine",
    clinicName: "Klinivate MG Road",
    date: "2026-03-05",
    time: "11:00 AM",
    tenantId: "T1",
    tenantSlug: "klinivate",
    doctorId: "DOC-1",
    branchId: "B1",
    branchName: "MG Road",
    departmentId: "D1",
    departmentName: "General Medicine",
    diagnosis: "Type 2 Diabetes Mellitus",
    medicines: [],
    advice: "",
    clinicalNotes: "",
    examination: "",
    generalInstructions: "",
    symptoms: [],
    allergies: [],
    followUpNotes: "",
    followUp: null,
    appointmentId: "APT-1",
    dispenseStatus: null,
    refillRequestedAt: null,
    canReorder: true,
    homeDeliveryAvailable: false,
    latestRefill: null,
    ...overrides,
  };
}

function record(
  overrides: Partial<PatientPortalRecord> = {},
): PatientPortalRecord {
  return {
    id: "REC-1",
    title: "HbA1c Blood Test Report",
    type: "Lab Report",
    date: "2026-03-05",
    clinicName: "Klinivate MG Road",
    doctorName: "Dr. Ananya Reddy",
    result: "6.8%",
    status: "Normal",
    fileType: "PDF",
    ...overrides,
  };
}

function medication(
  overrides: Partial<PatientPortalEmrMedication> = {},
): PatientPortalEmrMedication {
  return {
    id: "MED-1",
    name: "Metformin 500mg",
    dosage: "1-0-1",
    frequency: "Twice daily",
    prescribedBy: "Dr. Ananya Reddy",
    startDate: "2020-06-15",
    condition: "Type 2 Diabetes",
    status: "Active",
    refillDate: "2026-04-05",
    ...overrides,
  };
}

function vital(
  overrides: Partial<PatientPortalEmrVital> = {},
): PatientPortalEmrVital {
  return {
    id: "VIT-1",
    date: "2026-03-05",
    bp: "128/82",
    pulse: 76,
    spo2: 98,
    temp: 98.4,
    weight: 78.5,
    height: 175,
    bmi: 25.6,
    sugar: 142,
    clinic: "Klinivate MG Road",
    doctor: "Dr. Ananya Reddy",
    ...overrides,
  };
}

function portalData(
  overrides: Partial<PatientPortalData> = {},
): PatientPortalData {
  return {
    patient: {
      id: "PAT-1",
      patientNumber: "TW-2024-08113",
      name: "Aarav Sharma",
      email: "aarav@example.com",
      phone: "+91 98765 43210",
      gender: "Male",
      dateOfBirth: "1985-03-15",
      age: 41,
      bloodGroup: "O+",
      address: "",
      city: "Bangalore",
      state: "Karnataka",
      pincode: "560034",
      emergencyContact: "",
      emergencyPhone: "",
      relationship: "",
      insuranceProvider: "",
      policyNumber: "",
      insuranceExpiry: "",
      allergies: ["Penicillin"],
      medicalHistory: ["Hypertension"],
      currentMedications: [],
      avatar: "AS",
      avatarUrl: "",
      ...EMPTY_PORTAL_PATIENT_DETAILS,
    },
    appointments: [],
    invoices: [],
    prescriptions: [],
    records: [],
    clinics: [],
    clinicDoctors: [],
    recentActivity: [],
    emr: {
      vitals: [],
      conditions: [],
      medications: [],
      immunizations: [],
      visitNotes: [],
      familyHistory: [],
    },
    ...overrides,
  };
}

const formatAmount = (amount: number) => `₹${amount}`;

/* ── Dates ──────────────────────────────────────────────────────────────── */

test("parses date-only strings in local time so the calendar day does not shift", () => {
  const parsed = parsePortalDate("2026-03-15");

  assert.equal(parsed?.getFullYear(), 2026);
  assert.equal(parsed?.getMonth(), 2);
  assert.equal(parsed?.getDate(), 15);
});

test("returns null for missing or unparseable dates", () => {
  assert.equal(parsePortalDate(null), null);
  assert.equal(parsePortalDate(""), null);
  assert.equal(parsePortalDate("not-a-date"), null);
  assert.equal(daysUntil(null, NOW), null);
});

test("counts whole calendar days regardless of time of day", () => {
  assert.equal(daysUntil("2026-03-15", NOW), 3);
  assert.equal(daysUntil("2026-03-12", NOW), 0);
  assert.equal(daysUntil("2026-03-05", NOW), -7);
});

test("phrases countdowns in human terms", () => {
  assert.equal(formatRelativeDay("2026-03-12", NOW), "Today");
  assert.equal(formatRelativeDay("2026-03-13", NOW), "Tomorrow");
  assert.equal(formatRelativeDay("2026-03-15", NOW), "in 3 days");
  assert.equal(formatRelativeDay("2026-04-12", NOW), "in 4 weeks");
  assert.equal(formatRelativeDay("2026-03-11", NOW), "Yesterday");
  assert.equal(formatRelativeDay("2026-03-05", NOW), "7 days ago");
});

test("greets by local hour", () => {
  assert.equal(
    resolveGreeting(new Date("2026-03-12T08:00:00")),
    "Good Morning",
  );
  assert.equal(
    resolveGreeting(new Date("2026-03-12T13:00:00")),
    "Good Afternoon",
  );
  assert.equal(
    resolveGreeting(new Date("2026-03-12T19:00:00")),
    "Good Evening",
  );
});

/* ── Upcoming appointments ──────────────────────────────────────────────── */

test("sorts upcoming appointments by date and drops non-upcoming ones", () => {
  const upcoming = getUpcomingAppointments(
    [
      appointment({ id: "late", date: "2026-03-28" }),
      appointment({ id: "done", date: "2026-03-01", status: "Completed" }),
      appointment({ id: "soon", date: "2026-03-15" }),
    ],
    null,
    NOW,
  );

  assert.deepEqual(
    upcoming.map((item) => item.id),
    ["soon", "late"],
  );
});

test("floats the preferred clinic ahead of an earlier appointment elsewhere", () => {
  const upcoming = getUpcomingAppointments(
    [
      appointment({ id: "other", date: "2026-03-14", clinicName: "Other" }),
      appointment({ id: "preferred", date: "2026-03-20" }),
    ],
    "Klinivate MG Road",
    NOW,
  );

  assert.equal(upcoming[0].id, "preferred");
});

test("a visit whose time has passed is no longer next, even if never closed", () => {
  // The clinic left it "Upcoming"; it was shown as next "6 days ago".
  const upcoming = getUpcomingAppointments(
    [
      appointment({ id: "stale", date: "2026-03-06", time: "18:45" }),
      appointment({ id: "ahead", date: "2026-03-20", time: "10:00" }),
    ],
    null,
    NOW,
  );

  assert.deepEqual(
    upcoming.map((item) => item.id),
    ["ahead"],
  );
});

test("a visit in progress stays next for an hour after it starts", () => {
  const at = (time: string) =>
    getUpcomingAppointments(
      [appointment({ id: "today", date: "2026-03-12", time })],
      null,
      NOW, // 10:00
    ).map((item) => item.id);

  assert.deepEqual(at("09:30"), ["today"]);
  assert.deepEqual(at("08:30"), []);
  assert.deepEqual(at("09:30 AM"), ["today"]);
});

test("two visits on one day come in the order they happen", () => {
  const upcoming = getUpcomingAppointments(
    [
      appointment({ id: "evening", date: "2026-03-15", time: "06:45 PM" }),
      appointment({ id: "morning", date: "2026-03-15", time: "09:15" }),
    ],
    null,
    NOW,
  );

  assert.deepEqual(
    upcoming.map((item) => item.id),
    ["morning", "evening"],
  );
});

test("the journey's Next line skips a visit that has already passed", () => {
  const journey = buildHealthJourney(
    portalData({
      appointments: [
        appointment({ id: "stale", date: "2026-03-06", time: "18:45" }),
        appointment({ id: "ahead", date: "2026-03-15", time: "11:00" }),
      ],
    }),
    NOW,
  );
  const next = journey.find((entry) => entry.isOpen);

  assert.equal(next?.id, "open-ahead");
  assert.match(next?.body ?? "", /in 3 days/);
});

/* ── Attention items ────────────────────────────────────────────────────── */

test("flags pending invoices as critical once the due date has passed", () => {
  const items = buildAttentionItems(
    portalData({ invoices: [invoice({ dueDate: "2026-03-01" })] }),
    ROUTES,
    NOW,
  );

  const payment = items.find((item) => item.id === "pending-payments");
  assert.equal(payment?.tone, "critical");
  assert.equal(payment?.title, "1 payment pending");
});

test("keeps not-yet-due pending invoices at warning", () => {
  const items = buildAttentionItems(
    portalData({ invoices: [invoice({ dueDate: "2026-03-20" })] }),
    ROUTES,
    NOW,
  );

  assert.equal(
    items.find((item) => item.id === "pending-payments")?.tone,
    "warning",
  );
});

test("raises a refill alert only inside the lookahead window", () => {
  const soon = getRefillAlerts([medication({ refillDate: "2026-03-15" })], NOW);
  const later = getRefillAlerts(
    [medication({ refillDate: "2026-04-05" })],
    NOW,
  );
  const inactive = getRefillAlerts(
    [medication({ refillDate: "2026-03-15", status: "Completed" })],
    NOW,
  );

  assert.equal(soon.length, 1);
  assert.equal(later.length, 0);
  assert.equal(inactive.length, 0);
});

test("marks an overdue refill as critical", () => {
  const items = buildAttentionItems(
    portalData({
      emr: {
        ...portalData().emr,
        medications: [medication({ refillDate: "2026-03-01" })],
      },
    }),
    ROUTES,
    NOW,
  );

  assert.equal(
    items.find((item) => item.id === "medication-refill")?.tone,
    "critical",
  );
});

test("suppresses a due follow-up when an appointment is already booked", () => {
  const due = prescription({ followUp: "2026-03-10" });

  assert.equal(getDueFollowUps([due], [], NOW).length, 1);
  assert.equal(getDueFollowUps([due], [appointment()], NOW).length, 0);
});

test("flags abnormal reports for review", () => {
  const items = buildAttentionItems(
    portalData({
      records: [record({ status: "Abnormal", title: "Knee X-Ray" })],
    }),
    ROUTES,
    NOW,
  );

  const flagged = items.find((item) => item.id === "flagged-reports");
  assert.equal(flagged?.title, "1 report flagged abnormal");
  assert.equal(flagged?.href, "/records");
});

test("returns no attention items for a fully settled patient", () => {
  assert.deepEqual(buildAttentionItems(portalData(), ROUTES, NOW), []);
});

/* ── Vitals ─────────────────────────────────────────────────────────────── */

test("builds vital trends from oldest to newest and scores improvement", () => {
  const trends = buildVitalTrends([
    vital({
      id: "v2",
      date: "2026-03-05",
      bp: "128/82",
      sugar: 142,
      weight: 78.5,
    }),
    vital({
      id: "v1",
      date: "2026-02-10",
      bp: "134/88",
      sugar: 155,
      weight: 80,
    }),
  ]);

  const sugar = trends.find((trend) => trend.key === "sugar");
  assert.deepEqual(sugar?.series, [155, 142]);
  assert.equal(sugar?.delta, -13);
  assert.equal(sugar?.direction, "down");
  assert.equal(sugar?.tone, "good");
  assert.equal(sugar?.deltaLabel, "-13 vs last visit");

  const bp = trends.find((trend) => trend.key === "bp");
  assert.equal(bp?.value, "128/82");
  assert.deepEqual(bp?.series, [134, 128]);
});

test("treats a rise in a lower-is-better vital as a warning", () => {
  const trends = buildVitalTrends([
    vital({ id: "v1", date: "2026-02-10", sugar: 130 }),
    vital({ id: "v2", date: "2026-03-05", sugar: 148 }),
  ]);

  const sugar = trends.find((trend) => trend.key === "sugar");
  assert.equal(sugar?.direction, "up");
  assert.equal(sugar?.tone, "warning");
});

test("leaves pulse neutral because neither direction is inherently better", () => {
  const trends = buildVitalTrends([
    vital({ id: "v1", date: "2026-02-10", pulse: 74 }),
    vital({ id: "v2", date: "2026-03-05", pulse: 82 }),
  ]);

  assert.equal(trends.find((trend) => trend.key === "pulse")?.tone, "neutral");
});

test("omits vitals with no usable reading and returns nothing without history", () => {
  const trends = buildVitalTrends([vital({ sugar: null })]);

  assert.equal(
    trends.some((trend) => trend.key === "sugar"),
    false,
  );
  assert.deepEqual(buildVitalTrends([]), []);
});

test("reports no delta from a single reading", () => {
  const trends = buildVitalTrends([vital()]);
  const sugar = trends.find((trend) => trend.key === "sugar");

  assert.equal(sugar?.delta, null);
  assert.equal(sugar?.deltaLabel, null);
});

/* ── Activity register ──────────────────────────────────────────────────── */

test("merges every record type into one feed ordered newest first", () => {
  const events = buildActivityFeed(
    portalData({
      appointments: [appointment({ date: "2026-03-15" })],
      prescriptions: [prescription({ date: "2026-03-05" })],
      records: [record({ date: "2026-02-20" })],
      invoices: [invoice({ date: "2026-01-15", paidDate: "2026-01-15" })],
    }),
    ROUTES,
    formatAmount,
  );

  assert.deepEqual(
    events.map((event) => event.kind),
    ["consultation", "prescription", "report", "payment"],
  );
  assert.equal(events[0].href, "/appointments/APT-1");
  assert.equal(events[3].outcome, "₹800");
});

test("tones outcomes by clinical and payment state", () => {
  const events = buildActivityFeed(
    portalData({
      appointments: [appointment({ status: "Cancelled" })],
      records: [record({ status: "Abnormal", date: "2026-02-01" })],
      invoices: [invoice({ status: "Paid", date: "2026-01-01" })],
    }),
    ROUTES,
    formatAmount,
  );

  assert.equal(
    events.find((event) => event.kind === "consultation")?.outcomeTone,
    "critical",
  );
  assert.equal(
    events.find((event) => event.kind === "report")?.outcomeTone,
    "critical",
  );
  assert.equal(
    events.find((event) => event.kind === "payment")?.outcomeTone,
    "good",
  );
});

test("carries expandable detail and pills for each record type", () => {
  const events = buildActivityFeed(
    portalData({
      appointments: [
        appointment({
          date: "2026-03-15",
          notes: "Bring previous reports",
          time: "10:30 AM",
          type: "Video",
          meeting: { provider: "zoom", status: "ready", joinUrl: "https://x" },
        }),
      ],
      prescriptions: [
        prescription({
          date: "2026-03-05",
          advice: "Walk 30 min daily",
          medicines: [
            {
              name: "Metformin 500mg",
              type: null,
              dosage: "1-0-1",
              frequency: null,
              route: null,
              duration: "30 days",
              instructions: "",
              quantity: null,
              refills: null,
            },
          ],
        }),
      ],
      invoices: [
        invoice({
          date: "2026-01-15",
          status: "Pending",
          discount: 50,
          items: [{ description: "Consultation Fee", amount: 800 }],
        }),
      ],
    }),
    ROUTES,
    formatAmount,
  );

  const consult = events.find((event) => event.kind === "consultation");
  assert.equal(consult?.detail, "Bring previous reports");
  assert.deepEqual(
    consult?.pills.map((pill) => pill.label),
    ["10:30 AM", "Video", "Video link ready"],
  );

  const rx = events.find((event) => event.kind === "prescription");
  assert.equal(rx?.detail, "Walk 30 min daily");
  assert.deepEqual(
    rx?.pills.map((pill) => pill.label),
    ["Metformin 500mg · 1-0-1"],
  );

  const payment = events.find((event) => event.kind === "payment");
  assert.equal(payment?.detail, "Consultation Fee — ₹800");
  assert.deepEqual(
    payment?.pills.map((pill) => pill.label),
    ["Discount ₹50", "Payment pending"],
  );
});

test("leaves detail empty when a record carries no extra text", () => {
  const events = buildActivityFeed(
    portalData({ appointments: [appointment({ notes: "" })] }),
    ROUTES,
    formatAmount,
  );

  assert.equal(events[0].detail, "");
});

test("builds every filter with its count, zero included", () => {
  const events = buildActivityFeed(
    portalData({
      appointments: [appointment(), appointment({ id: "APT-2" })],
      records: [record()],
    }),
    ROUTES,
    formatAmount,
  );

  assert.deepEqual(
    buildActivityFilters(events).map((filter) => [filter.id, filter.count]),
    [
      ["all", 3],
      ["consultation", 2],
      ["prescription", 0],
      ["report", 1],
      ["document", 0],
      ["procedure", 0],
      ["communication", 0],
      ["payment", 0],
    ],
  );
});

test("a document row carries its file, to open and download in place", () => {
  const events = buildActivityFeed(
    portalData({
      records: [
        record({ id: "doc", type: "Document", fileUrl: "/files/intake.pdf" }),
        record({ id: "lab", type: "Lab Report", fileUrl: "/files/lab.pdf" }),
      ],
    }),
    ROUTES,
    formatAmount,
  );
  assert.equal(
    events.find((event) => event.id === "record-doc")?.fileUrl,
    "/files/intake.pdf",
  );
  // Lab reports keep their own page (results, flags), not a bare file link.
  assert.equal(events.find((event) => event.id === "record-lab")?.fileUrl, undefined);
});

test("procedures and communication come from the clinic's register", () => {
  const events = buildActivityFeed(portalData(), ROUTES, formatAmount, [
    {
      id: "p1",
      category: "PROCEDURE",
      date: "2026-03-10",
      title: "Chemical peel",
      detail: {
        status: "COMPLETED",
        areaTreated: ["Cheeks"],
        postNotes: "Mild redness",
      },
    },
    {
      id: "c1",
      category: "COMMUNICATION",
      date: "2026-03-11",
      title: "Follow-up call",
      detail: {
        channel: "CALL",
        direction: "OUTBOUND",
        deliveryStatus: "READ",
        staffName: "Priya Singh",
        body: "Reminded about sunscreen",
      },
    },
    // Already in the portal's own data: never doubled from the register.
    {
      id: "x1",
      category: "CONSULT",
      date: "2026-03-09",
      title: "Consultation",
      detail: null,
    },
  ]);
  const procedure = events.find((event) => event.kind === "procedure");
  assert.equal(procedure?.title, "Chemical peel");
  assert.equal(procedure?.outcome, "Completed");
  assert.deepEqual(procedure?.pills.map((pill) => pill.label), ["Cheeks"]);
  assert.equal(procedure?.href, "");
  const message = events.find((event) => event.kind === "communication");
  assert.equal(message?.detail, "Reminded about sunscreen");
  assert.ok(message?.pills.some((pill) => pill.label === "Handled by Priya Singh"));
  assert.equal(events.some((event) => event.id === "clinic-x1"), false);
});

test("Reports holds lab reports only; filed papers are Documents", () => {
  const events = buildActivityFeed(
    portalData({
      records: [
        record({ id: "lab", type: "Lab Report" }),
        record({ id: "doc", type: "Document" }),
        record({
          id: "outside",
          type: "Outside Lab Report",
          fileUrl: "/files/outside.pdf",
        }),
        record({ id: "bill", type: "Billing", title: "Invoice - INV-1" }),
        record({ id: "rx", type: "Prescription" }),
        record({ id: "vit", type: "Vitals" }),
        record({ id: "visit", type: "Consultation" }),
      ],
    }),
    ROUTES,
    formatAmount,
  );

  // The intake form and consent forms are not reports (user request,
  // 26-10-2026): Reports is lab reports, and they have a Documents chip.
  // An outside lab's report is a report too (26-10-2026), opened in place.
  assert.deepEqual(
    events.filter((event) => event.kind === "report").map((event) => event.id),
    ["record-lab", "record-outside"],
  );
  assert.equal(
    events.find((event) => event.id === "record-outside")?.fileUrl,
    "/files/outside.pdf",
  );
  assert.deepEqual(
    events
      .filter((event) => event.kind === "document")
      .map((event) => event.id),
    ["record-doc"],
  );
});

test("groups feed events by calendar year in feed order", () => {
  const groups = groupActivityByYear(
    buildActivityFeed(
      portalData({
        appointments: [
          appointment({ id: "a", date: "2026-03-15" }),
          appointment({ id: "b", date: "2025-11-10" }),
          appointment({ id: "c", date: "2026-01-02" }),
        ],
      }),
      ROUTES,
      formatAmount,
    ),
  );

  assert.deepEqual(
    groups.map((group) => [group.year, group.events.length]),
    [
      ["2026", 2],
      ["2025", 1],
    ],
  );
});

/* ── Journey & care team ────────────────────────────────────────────────── */

test("closes the journey with the next appointment as an open item", () => {
  const journey = buildHealthJourney(
    portalData({
      appointments: [
        appointment({ date: "2026-03-15", notes: "Bring reports" }),
      ],
      emr: {
        ...portalData().emr,
        visitNotes: [
          {
            id: "VN-1",
            date: "2026-03-05",
            doctor: "Dr. Ananya Reddy",
            department: "General Medicine",
            clinic: "Klinivate MG Road",
            chiefComplaint: "Routine diabetes follow-up",
            examination: "BP 128/82",
            assessment: "DM Type 2 controlled",
            plan: "Continue medication",
          },
        ],
      },
    }),
    NOW,
  );

  assert.equal(journey.length, 2);
  assert.equal(journey[0].headline, "Routine diabetes follow-up");
  assert.equal(journey[0].body, "DM Type 2 controlled — Continue medication");
  assert.equal(journey[0].isOpen, false);
  assert.equal(journey[1].isOpen, true);
  assert.equal(journey[1].dateLabel, "Next");
  assert.match(journey[1].body, /in 3 days/);
});

test("keeps only the most recent visit notes", () => {
  const visitNotes = Array.from({ length: 6 }).map((_, index) => ({
    id: `VN-${index}`,
    date: `2026-0${index + 1}-01`,
    doctor: "Dr. A",
    department: "General Medicine",
    clinic: "Klinivate",
    chiefComplaint: `Visit ${index}`,
    examination: "",
    assessment: "",
    plan: "",
  }));

  const journey = buildHealthJourney(
    portalData({ emr: { ...portalData().emr, visitNotes } }),
    NOW,
  );

  assert.deepEqual(
    journey.map((entry) => entry.headline),
    ["Visit 2", "Visit 3", "Visit 4", "Visit 5"],
  );
});

/* ── Safety flags ───────────────────────────────────────────────────────── */

test("surfaces allergies recorded on a prescription when the patient record has none", () => {
  const base = portalData();
  const flags = buildSafetyFlags(
    portalData({
      patient: { ...base.patient, allergies: [], medicalHistory: [] },
      prescriptions: [prescription({ allergies: ["Seafood"] })],
    }),
  );

  assert.deepEqual(flags.allergies, ["Seafood"]);
});

test("merges both allergy sources and de-duplicates case-insensitively", () => {
  const base = portalData();
  const flags = buildSafetyFlags(
    portalData({
      patient: { ...base.patient, allergies: ["Penicillin", "Dust"] },
      prescriptions: [
        prescription({ id: "P1", allergies: ["penicillin", "Seafood"] }),
        prescription({ id: "P2", allergies: ["  "] }),
      ],
    }),
  );

  assert.deepEqual(flags.allergies, ["Penicillin", "Dust", "Seafood"]);
});

test("reports no safety flags when neither source has anything", () => {
  const base = portalData();
  const flags = buildSafetyFlags(
    portalData({
      patient: { ...base.patient, allergies: [], medicalHistory: [] },
      prescriptions: [prescription({ allergies: [] })],
    }),
  );

  assert.deepEqual(flags, { allergies: [], history: [] });
});

/* ── Visits & billing ledger ────────────────────────────────────────────── */

test("summarises visits and takes the latest completed one as the last visit", () => {
  const summary = buildVisitSummary([
    appointment({ id: "1", date: "2026-01-10", status: "Completed" }),
    appointment({ id: "2", date: "2026-03-05", status: "Completed" }),
    appointment({ id: "3", date: "2026-04-01", status: "Upcoming" }),
    appointment({ id: "4", date: "2026-02-01", status: "Cancelled" }),
  ]);

  assert.equal(summary.totalVisits, 2);
  assert.equal(summary.completedVisits, 2);
  assert.equal(summary.cancelledVisits, 1);
  // The later Upcoming appointment must not win — only completed visits count.
  assert.equal(summary.lastVisit, "2026-03-05");
});

test("reports no last visit when nothing has been completed", () => {
  const summary = buildVisitSummary([appointment({ status: "Upcoming" })]);

  assert.equal(summary.lastVisit, null);
  assert.equal(summary.completedVisits, 0);
});

test("splits the billing ledger into outstanding and settled with totals", () => {
  const sections = buildBillingLedger(
    [
      invoice({ id: "a", status: "Pending", total: 800, date: "2026-03-15" }),
      invoice({ id: "b", status: "Pending", total: 1200, date: "2026-03-20" }),
      invoice({
        id: "c",
        status: "Paid",
        total: 1250,
        date: "2026-03-05",
        paidDate: "2026-03-05",
      }),
    ],
    "/invoices",
  );

  assert.deepEqual(
    sections.map((section) => [
      section.key,
      section.items.length,
      section.total,
    ]),
    [
      ["outstanding", 2, 2000],
      ["settled", 1, 1250],
    ],
  );
  // Newest first within a section.
  assert.equal(sections[0].items[0].id, "b");
  assert.equal(sections[0].items[0].href, "/invoices/b");
});

test("an outstanding invoice with a deposit counts only the balance still owed", () => {
  const pending = invoice({
    id: "a",
    status: "Pending",
    total: 1900,
    amountPaid: 1500,
    amountDue: 400,
  });

  const sections = buildBillingLedger([pending], "/invoices");
  assert.equal(sections[0].key, "outstanding");
  assert.equal(sections[0].total, 400);

  const dueChip = buildPortalHeaderChips({
    ...portalData(),
    invoices: [pending],
  }).find((chip) => chip.label.endsWith(" due"));
  assert.ok(dueChip);
  assert.match(dueChip.label, /400/);
  assert.doesNotMatch(dueChip.label, /1,900/);
});

test("omits a ledger section that has no invoices", () => {
  const sections = buildBillingLedger(
    [invoice({ status: "Paid", paidDate: "2026-03-05" })],
    "/invoices",
  );

  assert.deepEqual(
    sections.map((section) => section.key),
    ["settled"],
  );
  assert.deepEqual(buildBillingLedger([], "/invoices"), []);
});

/* ── Sparkline geometry ─────────────────────────────────────────────────── */

test("spreads sparkline points across the full width", () => {
  const points = buildSparklinePoints([10, 20, 30], 100, 28, 3);

  assert.deepEqual(points.split(" "), ["0,25", "50,14", "100,3"]);
});

test("draws a flat series on the midline instead of the baseline", () => {
  const points = buildSparklinePoints([50, 50, 50], 100, 28, 3);

  assert.deepEqual(points.split(" "), ["0,14", "50,14", "100,14"]);
});

test("skips a sparkline that has fewer than two points", () => {
  assert.equal(buildSparklinePoints([]), "");
  assert.equal(buildSparklinePoints([42]), "");
});

// QA 110: the note written on one booking stayed in view while booking another,
// because this line runs across every portal page, the booking wizard included.
test("the journey names the next appointment without repeating its note", () => {
  const journey = buildHealthJourney(
    portalData({
      appointments: [
        appointment({ date: "2026-03-15", notes: "Itchy rash on both arms" }),
      ],
    }),
    new Date(2026, 2, 9, 12),
  );

  const next = journey.find((entry) => entry.isOpen);
  assert.ok(next);
  assert.doesNotMatch(next.body, /Itchy rash/);
});
