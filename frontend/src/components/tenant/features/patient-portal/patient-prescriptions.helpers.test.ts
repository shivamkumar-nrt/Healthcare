import assert from "node:assert/strict";
import test from "node:test";
import {
  describeLatestRefill,
  prescriptionSearchTerms,
  searchPrescriptions,
} from "./patient-prescriptions.helpers.ts";

const refill = (overrides: Record<string, unknown> = {}) => ({
  status: "Pending" as const,
  fulfilmentMode: "pickup" as const,
  handledAt: null,
  delivery: null,
  ...overrides,
});

test("a refill reads as requested, then as its parcel's progress", () => {
  assert.equal(describeLatestRefill(null), null);
  assert.match(describeLatestRefill(refill())!.text, /Collect it from the pharmacy/);
  assert.match(
    describeLatestRefill(refill({ fulfilmentMode: "delivery" }))!.text,
    /home delivery/,
  );
  const parcel = (status: string, extra: Record<string, unknown> = {}) =>
    describeLatestRefill(
      refill({
        status: "Dispensed",
        fulfilmentMode: "delivery",
        delivery: {
          code: "DLV-1",
          status,
          dispatchedAt: null,
          deliveredAt: null,
          failureReason: null,
          ...extra,
        },
      }) as never,
    )!;
  assert.match(parcel("Pending").text, /packed/);
  assert.match(parcel("Dispatched").text, /on the way/);
  assert.equal(parcel("Delivered").tone, "success");
  assert.match(parcel("Failed", { failureReason: "Door locked" }).text, /Door locked/);
  assert.equal(describeLatestRefill(refill({ status: "Cancelled" }))!.tone, "danger");
});

const medicine = (name: string) => ({
  name,
  type: null,
  dosage: "1 tablet",
  frequency: null,
  route: null,
  duration: "14 Days",
  instructions: "",
  quantity: null,
  refills: null,
});

const bronchitis = {
  id: "rx-1",
  doctorName: "Mohan Ji",
  diagnosis: "Acute bronchitis, unspecified (J20.9)",
  medicines: [
    medicine("Clopidogrel"),
    medicine("Nitroglycerin (Sorbitrate)"),
    medicine("Aspirin"),
    medicine("Atorvastatin"),
  ],
};
const acne = {
  id: "rx-2",
  doctorName: "Dr. Vishwas Rao",
  diagnosis: "Acne vulgaris",
  medicines: [medicine("Adapalene gel"), medicine("Drotaverine")],
};

test("a doctor's title is not part of the search", () => {
  assert.deepEqual(prescriptionSearchTerms("Dr Mohan"), ["mohan"]);
  assert.deepEqual(prescriptionSearchTerms(" Dr.Mohan  Ji "), ["mohan", "ji"]);
  // A medicine that starts with "dr" stays searchable.
  assert.deepEqual(prescriptionSearchTerms("Drotaverine"), ["drotaverine"]);
});

test("an empty search lists every prescription with all its medicines", () => {
  const results = searchPrescriptions([bronchitis, acne], "  ");
  assert.deepEqual(
    results.map((result) => [result.prescription.id, result.medicines.length]),
    [
      ["rx-1", 4],
      ["rx-2", 2],
    ],
  );
});

test("a medicine search finds its prescription and shows the medicine (A203)", () => {
  const results = searchPrescriptions([bronchitis, acne], "atorvastatin");
  assert.equal(results.length, 1);
  assert.equal(results[0].prescription.id, "rx-1");
  assert.deepEqual(
    results[0].medicines.map((item) => item.name),
    ["Atorvastatin"],
  );
  // Brand names in brackets are part of the name.
  assert.deepEqual(
    searchPrescriptions([bronchitis], "sorbitrate")[0].medicines.map(
      (item) => item.name,
    ),
    ["Nitroglycerin (Sorbitrate)"],
  );
});

test("a doctor search finds that doctor's prescriptions, with all medicines (A203)", () => {
  for (const query of ["mohan", "Dr Mohan", "MOHAN JI", "Dr. Mohan"]) {
    const results = searchPrescriptions([bronchitis, acne], query);
    assert.deepEqual(
      results.map((result) => result.prescription.id),
      ["rx-1"],
      query,
    );
    assert.equal(results[0].medicines.length, 4, query);
  }
  assert.deepEqual(
    searchPrescriptions([bronchitis, acne], "vishwas").map(
      (result) => result.prescription.id,
    ),
    ["rx-2"],
  );
});

test("doctor and medicine together narrow to both; a miss finds nothing", () => {
  assert.deepEqual(
    searchPrescriptions([bronchitis, acne], "mohan aspirin").map((result) => [
      result.prescription.id,
      result.medicines.map((item) => item.name),
    ]),
    [["rx-1", ["Aspirin"]]],
  );
  assert.deepEqual(searchPrescriptions([bronchitis, acne], "mohan adapalene"), []);
  assert.deepEqual(searchPrescriptions([bronchitis, acne], "metformin"), []);
});
