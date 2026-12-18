import assert from "node:assert/strict";
import test from "node:test";

import { buildPrepareForm, ewayBillNoProblem, normalizeVehicleNo } from "./ewayBills";

const form = {
  transportMode: "Road" as const,
  distanceKm: "12",
  vehicleNo: "ka 01 ab 1234",
  transporterName: "",
  transporterId: "",
};

test("the transport details go out cleaned, as the portal reads them", () => {
  assert.equal(normalizeVehicleNo("ka-01 ab 1234"), "KA01AB1234");
  assert.deepEqual(buildPrepareForm(form), {
    ok: true,
    payload: { transportMode: "Road", distanceKm: 12, vehicleNo: "KA01AB1234" },
  });
});

test("a bad distance, plate or transporter ID is pinned to its field", () => {
  assert.equal((buildPrepareForm({ ...form, distanceKm: "0" }) as { field: string }).field, "distanceKm");
  assert.equal((buildPrepareForm({ ...form, distanceKm: "12.5" }) as { field: string }).field, "distanceKm");
  assert.equal((buildPrepareForm({ ...form, vehicleNo: "1234" }) as { field: string }).field, "vehicleNo");
  assert.equal(
    (buildPrepareForm({ ...form, vehicleNo: "", transporterId: "ABC" }) as { field: string }).field,
    "transporterId",
  );
  // By road, one of the two is needed.
  assert.equal((buildPrepareForm({ ...form, vehicleNo: "" }) as { field: string }).field, "vehicleNo");
  // A transporter ID alone is enough.
  assert.equal(buildPrepareForm({ ...form, vehicleNo: "", transporterId: "29AAACT1234A1Z1" }).ok, true);
});

test("an e-way bill number is twelve digits", () => {
  assert.equal(ewayBillNoProblem("3110 1234 5678"), null);
  assert.equal(ewayBillNoProblem("31101234567"), "An e-way bill number is 12 digits.");
});
