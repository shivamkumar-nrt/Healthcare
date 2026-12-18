import { strict as assert } from "node:assert";
import test from "node:test";
import {
  buildConsultationLabOrderPayload,
  createEmptyConsultationLabOrderDraft,
  mapLabOrderToConsultationDraft,
  mapSelectedLabTestsToDraftTests,
  buildPreviousLabTests,
  splitConsultationLabOrders,
} from "./consultation-lab-orders.helpers.ts";

test("buildConsultationLabOrderPayload creates one order with multiple tests", () => {
  const payload = buildConsultationLabOrderPayload(
    {
      draftId: "draft-1",
      priority: "Urgent",
      tests: [
        { testId: "TEST-CBC", testName: "CBC", price: 300 },
        { testId: "TEST-LIPID", testName: "Lipid Profile", price: 600 },
      ],
      discount: 50,
      notes: "  fasting preferred  ",
      clinicalNotes: "  chest pain workup  ",
    },
    {
      patientId: "patient-1",
      doctorId: "doctor-1",
      consultationId: "appointment-1",
      orderDate: "2026-05-09",
    },
  );

  assert.deepEqual(payload, {
    patientId: "patient-1",
    doctorId: "doctor-1",
    consultationId: "appointment-1",
    orderDate: "2026-05-09",
    priority: "Urgent",
    tests: [{ testId: "TEST-CBC" }, { testId: "TEST-LIPID" }],
    discount: 50,
    notes: "fasting preferred",
    clinicalNotes: "chest pain workup",
  });
});

test("buildConsultationLabOrderPayload skips empty drafts", () => {
  const draft = createEmptyConsultationLabOrderDraft();

  assert.equal(
    buildConsultationLabOrderPayload(draft, {
      patientId: "patient-1",
      doctorId: "doctor-1",
      consultationId: "appointment-1",
      orderDate: "2026-05-09",
    }),
    null,
  );
});

test("mapLabOrderToConsultationDraft preserves persisted id for updates", () => {
  const draft = mapLabOrderToConsultationDraft({
    id: "LAB-001",
    patientId: "patient-1",
    patientName: "Ravi",
    patientAge: 30,
    patientGender: "Male",
    doctorId: "doctor-1",
    doctorName: "Dr Test",
    consultationId: "appointment-1",
    orderDate: "2026-05-09",
    sampleCollectedDate: null,
    completedDate: null,
    deliveredDate: null,
    status: "Pending",
    priority: "Routine",
    tests: [
      {
        testId: "TEST-CBC",
        testName: "CBC",
        shortName: "CBC",
        price: 300,
        status: "Pending",
      },
    ],
    sampleId: null,
    collectedBy: null,
    subtotal: 300,
    discount: 0,
    totalAmount: 300,
    paymentStatus: "Pending",
    notes: "Collect before noon",
    clinicalNotes: "Routine review",
  });

  assert.equal(draft.labOrderId, "LAB-001");
  assert.equal(draft.tests[0].testName, "CBC");
  assert.equal(draft.notes, "Collect before noon");
});

test("mapSelectedLabTestsToDraftTests deduplicates selected tests", () => {
  const tests = mapSelectedLabTestsToDraftTests(
    {
      priority: "Routine",
      discount: 0,
      notes: "",
      clinicalNotes: "",
      tests: [{ testId: "TEST-CBC" }, { testId: "TEST-CBC" }],
    },
    [
      {
        id: "TEST-CBC",
        name: "Complete Blood Count",
        shortName: "CBC",
        category: "Hematology",
        department: "Lab",
        sampleType: "Blood",
        sampleVolume: "2 ml",
        containerType: "EDTA",
        price: 300,
        cost: 100,
        tatHours: 6,
        parameters: [],
        instructions: "",
        isActive: true,
        isPanel: false,
        panelTests: [],
        createdDate: "2026-05-09",
        homeCollection: false,
        fastingRequired: false,
        reportFormat: "Numeric",
      },
    ],
  );

  assert.deepEqual(tests, [
    {
      testId: "TEST-CBC",
      testName: "Complete Blood Count",
      shortName: "CBC",
      price: 300,
      sampleType: "Blood",
      fastingRequired: false,
    },
  ]);
});

// Retest (user request, 26-10-2026): a reported order is not edited; a test
// done before is ordered again on a new order, with its last result beside it.
const order = (over: Record<string, unknown>) =>
  ({
    id: "LAB-1",
    orderDate: "2026-10-26",
    status: "Report Sent",
    tests: [],
    ...over,
  }) as never;

test("a reported order stays as it was; only an open one is edited", () => {
  const { open, reported } = splitConsultationLabOrders([
    order({ id: "LAB-2", status: "Pending" }),
    order({ id: "LAB-1", status: "Report Sent" }),
    order({ id: "LAB-0", status: "Cancelled" }),
  ]);
  assert.equal((open as { id: string } | null)?.id, "LAB-2");
  assert.deepEqual(
    reported.map((item: { id: string }) => item.id),
    ["LAB-1"],
  );
  assert.equal(splitConsultationLabOrders([order({})]).open, null);
});

test("a test done before shows its last run for a retest", () => {
  const previous = buildPreviousLabTests([
    order({
      id: "LAB-OLD",
      orderDate: "2026-09-01",
      tests: [{ testId: "LIPID", testName: "Lipid", status: "Completed", verifiedAt: "x", results: [{ paramName: "Total Cholesterol", value: "250", unit: "mg/dL" }] }],
    }),
    order({
      id: "LAB-NEW",
      orderDate: "2026-10-26",
      tests: [
        { testId: "LIPID", testName: "Lipid", status: "Completed", verifiedAt: "x", source: "EXTERNAL", externalLabName: "Labmart", results: [] },
        { testId: "TSH", testName: "TSH", status: "Completed", verifiedAt: "x", results: [{ paramName: "TSH", value: "10", unit: "uIU/mL" }] },
      ],
    }),
    order({ id: "LAB-X", status: "Cancelled", orderDate: "2026-10-27", tests: [{ testId: "TSH", testName: "TSH", status: "Pending", results: [] }] }),
  ]);
  assert.deepEqual(previous.get("LIPID"), {
    orderId: "LAB-NEW",
    orderDate: "2026-10-26",
    status: "Report Sent",
    summary: "Outside lab report · Labmart",
  });
  assert.equal(previous.get("TSH")?.summary, "TSH 10 uIU/mL");
  // The order being edited is not its own history.
  assert.equal(buildPreviousLabTests([order({ id: "LAB-NEW", tests: [{ testId: "TSH", testName: "TSH", status: "Pending", results: [] }] })], "LAB-NEW").size, 0);
});
