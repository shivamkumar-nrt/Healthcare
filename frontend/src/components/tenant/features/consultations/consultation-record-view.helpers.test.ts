import assert from "node:assert/strict";
import test from "node:test";

import {
  buildRecordDiagnoses,
  buildRecordDispensing,
  buildRecordDocuments,
  buildRecordSymptoms,
  buildRecordVitals,
  formatRecordClock,
  formatRecordDate,
  formatRecordStamp,
  getBookingActor,
  getRecordVisitFlow,
  isGeneratedBookingReason,
} from "./consultation-record-view.helpers.ts";

test("diagnoses split name and code, first is primary, gradings attach by name", () => {
  const diagnoses = buildRecordDiagnoses(
    ["Psoriasis vulgaris (L40.0)", "Pruritus"],
    [
      {
        id: "g1",
        diagnosisDescription: "Psoriasis vulgaris",
        diagnosisCode: "L40.0",
        category: "Papulosquamous",
        scores: [
          { kind: "lesion", field: "Plaques", value: 6 },
          { kind: "location", field: "Elbows", value: 0 },
        ],
        generatedText: "Psoriasis vulgaris with moderate plaques.",
        severeByDefinition: false,
        assessedAt: "2026-10-15T07:00:00.000Z",
      },
    ],
  );

  assert.deepEqual(
    diagnoses.map((item) => [item.description, item.code, item.role]),
    [
      ["Psoriasis vulgaris", "L40.0", "Primary"],
      ["Pruritus", null, "Secondary"],
    ],
  );
  assert.equal(
    diagnoses[0]?.grading?.text,
    "Psoriasis vulgaris with moderate plaques.",
  );
  assert.deepEqual(diagnoses[0]?.grading?.findings, ["Plaques 6"]);
  assert.equal(diagnoses[1]?.grading, null);
});

test("symptoms keep their location and duration", () => {
  assert.deepEqual(
    buildRecordSymptoms([
      "Itching (Location: Forearms; Duration: 2 weeks)",
      "Scaling",
      "  ",
    ]),
    [
      { name: "Itching", location: "Forearms", duration: "2 weeks" },
      { name: "Scaling", location: "", duration: "" },
    ],
  );
});

test("vitals leave out readings that were not taken and flag abnormal ones", () => {
  const readings = buildRecordVitals({
    bp: "150/95",
    pulse: 72,
    temp: 0,
    spo2: 93,
    weight: 70,
    height: 0,
    respiratoryRate: 0,
    painScore: 0,
    notes: null,
    recordedBy: "Pooja",
    recordedAt: "2026-10-15T06:00:00.000Z",
  });

  assert.deepEqual(
    readings.map((item) => [item.key, item.value, item.unit, item.status]),
    [
      ["bp", "150/95", "mmHg", "critical"],
      ["pulse", "72", "bpm", "normal"],
      ["spo2", "93", "%", "warning"],
      ["weight", "70", "kg", "none"],
    ],
  );
  assert.deepEqual(buildRecordVitals(null), []);
});

test("vitals add BMI only when both weight and height were taken", () => {
  const readings = buildRecordVitals({ weight: 81, height: 180 });
  const bmi = readings.find((item) => item.key === "bmi");
  assert.equal(bmi?.value, "25.0");
  assert.equal(bmi?.unit, "Overweight");
});

test("the portal's generated booking text is not taken for a complaint", () => {
  assert.equal(isGeneratedBookingReason("General Consultation booking"), true);
  assert.equal(isGeneratedBookingReason("Consultation booking"), true);
  assert.equal(isGeneratedBookingReason("Itching on both arms"), false);
  assert.equal(
    isGeneratedBookingReason("Rash after booking, spreading fast."),
    false,
  );
  assert.equal(isGeneratedBookingReason(null), false);
});

test("visit flow reads check-in, start, completion and the wait from the change log", () => {
  const flow = getRecordVisitFlow([
    {
      at: "2026-10-15T04:00:00.000Z",
      kind: "booked",
      status: "scheduled",
      previousStatus: null,
      actorName: "Pooja",
      actorNamespace: "tenant",
      cancellationReason: null,
      appointmentDate: null,
      startTime: null,
    },
    {
      at: "2026-10-15T05:00:00.000Z",
      kind: "status",
      status: "checked_in",
      previousStatus: "scheduled",
      actorName: "Pooja",
      actorNamespace: "tenant",
      cancellationReason: null,
      appointmentDate: null,
      startTime: null,
    },
    {
      at: "2026-10-15T05:25:00.000Z",
      kind: "status",
      status: "in_consultation",
      previousStatus: "checked_in",
      actorName: "Tapesh",
      actorNamespace: "tenant",
      cancellationReason: null,
      appointmentDate: null,
      startTime: null,
    },
    {
      at: "2026-10-15T05:40:00.000Z",
      kind: "status",
      status: "completed",
      previousStatus: "in_consultation",
      actorName: "Tapesh",
      actorNamespace: "tenant",
      cancellationReason: null,
      appointmentDate: null,
      startTime: null,
    },
  ]);

  assert.deepEqual(flow, {
    checkedInAt: "2026-10-15T05:00:00.000Z",
    checkedInBy: "Pooja",
    startedAt: "2026-10-15T05:25:00.000Z",
    completedAt: "2026-10-15T05:40:00.000Z",
    completedBy: "Tapesh",
    waitMinutes: 25,
  });
  assert.deepEqual(getRecordVisitFlow(null), {
    checkedInAt: null,
    checkedInBy: null,
    startedAt: null,
    completedAt: null,
    completedBy: null,
    waitMinutes: null,
  });
});

test("booking channel comes from who created the booking", () => {
  assert.deepEqual(
    getBookingActor([
      {
        at: "2026-10-15T04:00:00.000Z",
        kind: "booked",
        status: "scheduled",
        previousStatus: null,
        actorName: null,
        actorNamespace: "patient",
        cancellationReason: null,
        appointmentDate: null,
        startTime: null,
      },
    ]),
    { bookedBy: null, channel: "Patient portal (online)" },
  );
  assert.deepEqual(getBookingActor([]), { bookedBy: null, channel: null });
});

test("dispensing is reported only when the prescription reached the pharmacy", () => {
  assert.equal(buildRecordDispensing(null), null);
  const dispensing = buildRecordDispensing({
    prescriptionId: "rx-1",
    consultationId: "appt-1",
    patientId: "p-1",
    status: "Partially Dispensed",
    openReorderRequestedAt: null,
    lines: [{ dispensedQty: 10 } as never, { dispensedQty: 0 } as never],
    sales: [
      {
        saleId: "s1",
        code: "SAL-1",
        invoiceNumber: "PH-1",
        date: "2026-10-15",
        items: [],
      },
    ],
  });
  assert.deepEqual(dispensing, {
    status: "Partially Dispensed",
    dispensedLines: 1,
    totalLines: 2,
    bills: [{ code: "SAL-1", invoiceNumber: "PH-1", date: "2026-10-15" }],
  });
});

test("documents are this visit's files plus its lab reports", () => {
  const documents = buildRecordDocuments({
    appointmentId: "appt-1",
    documents: [
      {
        id: "d1",
        patientId: "p",
        appointmentId: "appt-1",
        documentType: "education",
        title: "Skin diagram",
        fileUrl: "/f/1.png",
        mimeType: "image/png",
        fileSize: 1,
        source: "canvas",
        canvasDataAvailable: true,
        createdAt: "2026-10-15T05:30:00.000Z",
      },
      {
        id: "d2",
        patientId: "p",
        appointmentId: "appt-9",
        documentType: "report",
        title: "Other visit",
        fileUrl: "/f/2.pdf",
        mimeType: "application/pdf",
        fileSize: 1,
        source: "upload",
        canvasDataAvailable: false,
        createdAt: "2026-10-01T05:30:00.000Z",
      },
    ],
    labOrders: [
      {
        id: "lo1",
        reportFileUrl: "/f/cbc.pdf",
        reportFileName: "CBC.pdf",
        reportUploadedAt: "2026-10-15T09:00:00.000Z",
      } as never,
      { id: "lo2", reportFileUrl: null } as never,
    ],
  });
  assert.deepEqual(
    documents.map((item) => [item.id, item.title, item.source]),
    [
      ["d1", "Skin diagram", "document"],
      ["lab-lo1", "CBC.pdf", "lab-report"],
    ],
  );
});

test("clock times read as 12-hour", () => {
  assert.equal(formatRecordClock("14:30"), "02:30 PM");
  assert.equal(formatRecordClock("00:05"), "12:05 AM");
  assert.equal(formatRecordClock(null), null);
});

test("a date-only value is never given a time", () => {
  assert.equal(formatRecordStamp("2026-10-10"), formatRecordDate("2026-10-10"));
  assert.doesNotMatch(formatRecordStamp("2026-10-10") ?? "", /AM|PM/);
  assert.match(formatRecordStamp("2026-10-15T11:03:00.000Z") ?? "", /AM|PM/);
});
