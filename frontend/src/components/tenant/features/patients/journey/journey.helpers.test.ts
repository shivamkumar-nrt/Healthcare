import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import type { JourneyRecord } from "@/services/patient-journey.service";

import {
  consultNoteSections,
  journeyLabReportUrl,
  journeyLastContact,
  CATEGORY_LABELS,
  describeDispensedMedication,
  filterRecords,
  formatGradeDelta,
  formatRecordDate,
  gradeDeltaTone,
  groupRecordsByYear,
  humanise,
  initialExpandedYears,
  packageProgressPercent,
  parseStatusMarker,
  paymentStateOf,
  PAYMENT_STATE_LABELS,
  REGISTER_FILTERS,
  statusMarkerTone,
} from "./journey.helpers.ts";

function record(overrides: Partial<JourneyRecord> = {}): JourneyRecord {
  return {
    id: "r1",
    category: "CONSULT",
    date: "2026-03-10",
    title: "Follow-up",
    statusMarker: null,
    detail: null,
    ...overrides,
  };
}

describe("parseStatusMarker", () => {
  test("reads a grade delta off the marker", () => {
    assert.deepEqual(parseStatusMarker("GRADE:-1"), { kind: "grade", delta: -1 });
    assert.deepEqual(parseStatusMarker("GRADE:+2"), { kind: "grade", delta: 2 });
  });

  test("reads an amount off the marker", () => {
    assert.deepEqual(parseStatusMarker("AMOUNT:800"), {
      kind: "amount",
      amount: 800,
    });
  });

  test("recognises the read receipt and the escalation flag", () => {
    assert.deepEqual(parseStatusMarker("READ"), { kind: "read" });
    assert.deepEqual(parseStatusMarker("ESCALATED"), { kind: "escalated" });
  });

  test("falls back to readable text for a plain status", () => {
    assert.deepEqual(parseStatusMarker("SAMPLE_COLLECTED"), {
      kind: "text",
      text: "Sample Collected",
    });
  });

  test("returns nothing for an absent or unparseable marker", () => {
    assert.equal(parseStatusMarker(null), null);
    assert.equal(parseStatusMarker("GRADE:abc"), null);
  });
});

describe("groupRecordsByYear", () => {
  test("buckets records under years, newest first", () => {
    const groups = groupRecordsByYear([
      record({ id: "a", date: "2024-05-01" }),
      record({ id: "b", date: "2026-03-10" }),
      record({ id: "c", date: "2026-01-02" }),
    ]);

    assert.deepEqual(
      groups.map((group) => group.year),
      ["2026", "2024"],
    );
    assert.deepEqual(
      groups[0].records.map((item) => item.id),
      ["b", "c"],
    );
  });

  test("keeps undated records in their own bucket at the end", () => {
    const groups = groupRecordsByYear([
      record({ id: "a", date: "" }),
      record({ id: "b", date: "2026-03-10" }),
    ]);

    assert.deepEqual(
      groups.map((group) => group.year),
      ["2026", "Undated"],
    );
  });

  test("returns nothing for an empty register", () => {
    assert.deepEqual(groupRecordsByYear([]), []);
  });
});

describe("initialExpandedYears", () => {
  test("opens only the newest year so old history stays collapsed", () => {
    const groups = groupRecordsByYear([
      record({ id: "a", date: "2024-05-01" }),
      record({ id: "b", date: "2026-03-10" }),
    ]);

    assert.deepEqual([...initialExpandedYears(groups)], ["2026"]);
  });

  test("opens nothing when there are no records", () => {
    assert.equal(initialExpandedYears([]).size, 0);
  });
});

describe("filterRecords", () => {
  const records = [
    record({ id: "a", category: "CONSULT" }),
    record({ id: "b", category: "PAYMENT" }),
    record({ id: "c", category: "CONSULT" }),
    record({ id: "d", category: "PRESCRIPTION" }),
  ];

  test("returns everything for the All chip", () => {
    assert.equal(filterRecords(records, "ALL").length, 4);
  });

  test("narrows to one category", () => {
    assert.deepEqual(
      filterRecords(records, "CONSULT").map((item) => item.id),
      ["a", "c"],
    );
  });

  test("narrows to the patient's prescriptions", () => {
    assert.deepEqual(
      filterRecords(records, "PRESCRIPTION").map((item) => item.id),
      ["d"],
    );
  });
});

describe("register chips", () => {
  test("Prescriptions sits next to Consultations and reads its own count", () => {
    const chip = REGISTER_FILTERS.find((entry) => entry.key === "PRESCRIPTION");

    assert.ok(chip, "expected a Prescriptions chip");
    assert.equal(chip.label, "Prescriptions");
    assert.equal(chip.countKey, "prescriptions");
    // The prescription belongs with the visit that wrote it, so the chip is
    // ordered right after Consultations rather than at the end.
    assert.deepEqual(
      REGISTER_FILTERS.map((entry) => entry.key),
      ["ALL", "CONSULT", "PRESCRIPTION", "PROCEDURE", "COMMUNICATION", "LAB", "PAYMENT"],
    );
  });

  test("every chip category has a row label", () => {
    for (const chip of REGISTER_FILTERS) {
      if (chip.key === "ALL") continue;
      assert.ok(CATEGORY_LABELS[chip.key], `missing label for ${chip.key}`);
    }
  });
});

describe("grade delta presentation", () => {
  test("labels the direction of movement", () => {
    assert.equal(formatGradeDelta(-1), "-1");
    assert.equal(formatGradeDelta(2), "+2");
    assert.equal(formatGradeDelta(0), "No change");
  });

  test("treats a falling grade as improvement", () => {
    assert.equal(gradeDeltaTone(-1), "good");
    assert.equal(gradeDeltaTone(1), "bad");
    assert.equal(gradeDeltaTone(0), "neutral");
  });
});

describe("formatRecordDate", () => {
  test("formats a date-only string without shifting the day", () => {
    assert.equal(formatRecordDate("2026-03-01"), "01 Mar");
  });

  test("passes through anything that is not a plain date", () => {
    assert.equal(formatRecordDate(""), "—");
    assert.equal(formatRecordDate("not-a-date"), "not-a-date");
  });
});

describe("packageProgressPercent", () => {
  test("reports progress through the purchased sittings", () => {
    assert.equal(packageProgressPercent(2, 6), 33);
    assert.equal(packageProgressPercent(6, 6), 100);
  });

  test("never exceeds 100 or divides by zero", () => {
    assert.equal(packageProgressPercent(8, 6), 100);
    assert.equal(packageProgressPercent(1, 0), 0);
  });
});

describe("paymentStateOf", () => {
  test("reads the state the server put on a payment row", () => {
    for (const state of ["received", "pending", "failed", "overdue"] as const) {
      assert.equal(
        paymentStateOf(
          record({ category: "PAYMENT", detail: { paymentState: state } }),
        ),
        state,
      );
    }
  });

  test("falls back to the payment's own status for an older response", () => {
    assert.equal(
      paymentStateOf(record({ category: "PAYMENT", detail: { status: "success" } })),
      "received",
    );
    assert.equal(
      paymentStateOf(record({ category: "PAYMENT", detail: { status: "failed" } })),
      "failed",
    );
  });

  test("gives other categories and unknown states no payment state", () => {
    assert.equal(
      paymentStateOf(record({ category: "LAB", detail: { paymentState: "pending" } })),
      null,
    );
    assert.equal(
      paymentStateOf(record({ category: "PAYMENT", detail: { paymentState: "odd" } })),
      null,
    );
    assert.equal(paymentStateOf(record({ category: "PAYMENT" })), null);
  });

  test("labels each state for the row's pill", () => {
    assert.deepEqual(PAYMENT_STATE_LABELS, {
      received: "Received",
      pending: "Pending",
      failed: "Failed",
      overdue: "Overdue",
    });
  });
});

describe("statusMarkerTone", () => {
  test("reads a falling grade as good and a rising one as a warning", () => {
    assert.equal(statusMarkerTone({ kind: "grade", delta: -5 }), "good");
    assert.equal(statusMarkerTone({ kind: "grade", delta: 5 }), "warn");
    assert.equal(statusMarkerTone({ kind: "grade", delta: 0 }), "muted");
  });

  test("colours amounts gold and read receipts good", () => {
    assert.equal(statusMarkerTone({ kind: "amount", amount: 800 }), "gold");
    assert.equal(statusMarkerTone({ kind: "read" }), "good");
  });

  test("flags an escalation as a warning", () => {
    assert.equal(statusMarkerTone({ kind: "escalated" }), "warn");
  });

  test("classifies status words that mean the record went well or wrong", () => {
    assert.equal(statusMarkerTone({ kind: "text", text: "Normal" }), "good");
    assert.equal(statusMarkerTone({ kind: "text", text: "Completed" }), "good");
    assert.equal(statusMarkerTone({ kind: "text", text: "No Show" }), "warn");
    assert.equal(statusMarkerTone({ kind: "text", text: "Cancelled" }), "warn");
  });

  test("leaves an unremarkable status muted so colour keeps its meaning", () => {
    assert.equal(statusMarkerTone({ kind: "text", text: "Scheduled" }), "muted");
    assert.equal(statusMarkerTone(null), "muted");
  });
});

describe("humanise", () => {
  test("turns backend enum casing into readable text", () => {
    assert.equal(humanise("IN_CONSULTATION"), "In Consultation");
    assert.equal(humanise("WHATSAPP"), "Whatsapp");
  });
});

describe("dispensed by pharmacy", () => {
  const row = {
    saleId: "sale-1",
    saleCode: "S-1",
    date: "2026-03-20T10:15:00.000Z",
    medicineName: "Isotroin",
    strength: "20mg",
    qty: 30,
    returnedQty: 0,
    substitutedForName: null,
    consultationId: "appt-1",
    prescriptionId: "rx-1",
    doctorName: "Dr Ravi",
  };

  test("shows the day, the medicine with its strength and the quantity", () => {
    assert.deepEqual(describeDispensedMedication(row, 0), {
      key: "sale-1-0",
      date: "20 Mar",
      medicine: "Isotroin 20mg",
      qty: "30",
      note: null,
    });
  });

  test("does not repeat a strength the name already carries", () => {
    const described = describeDispensedMedication(
      { ...row, medicineName: "Sotret 20mg Capsule" },
      0,
    );
    assert.equal(described.medicine, "Sotret 20mg Capsule");
  });

  test("counts what the patient kept after returns", () => {
    assert.equal(describeDispensedMedication({ ...row, returnedQty: 10 }, 0).qty, "20 (10 returned)");
    assert.equal(describeDispensedMedication({ ...row, returnedQty: 30 }, 0).qty, "0 (30 returned)");
  });

  test("names what a substitute was given for", () => {
    assert.equal(
      describeDispensedMedication({ ...row, substitutedForName: "Sotret 20mg Capsule" }, 1).note,
      "Given for Sotret 20mg Capsule",
    );
  });
});

describe("consultation notes and lab reports in the register", () => {
  test("splits the saved notes into labelled sections, without markers", () => {
    const sections = consultNoteSections(
      "Consult type: General Consultation\n[START_CONSULTATION_SYMPTOMS]\nAcne marks (Location: Abdomen)\n[START_CONSULTATION_ALLERGIES]\nLatex\nPeanuts\n[START_CONSULTATION_EXAMINATION]\nAcne conglobata with severe cysts",
    );

    assert.deepEqual(sections, [
      { label: "Consult type", text: "General Consultation" },
      { label: "Symptoms", text: "Acne marks (Location: Abdomen)" },
      { label: "Allergies", text: "Latex, Peanuts" },
      { label: "Examination", text: "Acne conglobata with severe cysts" },
    ]);
  });

  test("opens the uploaded report, else the generated one once ready", () => {
    assert.equal(
      journeyLabReportUrl({
        id: "LAB-1",
        detail: { status: "Processing", reportFileUrl: "/uploads/r.pdf" },
      }),
      "/uploads/r.pdf",
    );
    assert.equal(
      journeyLabReportUrl({ id: "LAB-1", detail: { status: "Delivered" } }),
      "/api/v1/lab/orders/LAB-1/report/pdf",
    );
    assert.equal(
      journeyLabReportUrl({ id: "LAB-1", detail: { status: "Processing" } }),
      null,
    );
    // A script URL never becomes the link.
    assert.equal(
      journeyLabReportUrl({
        id: "LAB-1",
        detail: { status: "Processing", reportFileUrl: "javascript:alert(1)" },
      }),
      null,
    );
  });
});

// A208: the staff record's "Last contact" counts chat with the clinic, by the
// rule the patient portal uses; the server works it out.
describe("journeyLastContact", () => {
  const communication = record({ category: "COMMUNICATION", date: "2026-11-01" });

  test("shows the server's last contact, chat included", () => {
    assert.equal(
      journeyLastContact({ lastContactDate: "2026-11-15", records: [communication] }),
      "2026-11-15",
    );
  });

  test("is empty when there has been no contact", () => {
    assert.equal(journeyLastContact({ lastContactDate: null, records: [] }), null);
  });

  test("is what the staff record's sidebar shows", () => {
    const page = readFileSync(
      new URL("./PatientJourneyPage.tsx", import.meta.url),
      "utf8",
    );
    assert.match(page, /const lastContact = journeyLastContact\(journey\);/);
  });

  test("falls back to the newest logged call or message without the field", () => {
    assert.equal(
      journeyLastContact({ records: [record(), communication] }),
      "2026-11-01",
    );
  });
});
