import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const shellRoot = import.meta.dirname;
const srcRoot = path.resolve(shellRoot, "../../../../..");

const posSource = fs.readFileSync(
  path.join(shellRoot, "PharmacyPOS.tsx"),
  "utf8",
);
const pharmacyServiceSource = fs.readFileSync(
  path.join(srcRoot, "src/services/pharmacy.service.ts"),
  "utf8",
);
const portalSource = fs.readFileSync(
  path.join(
    srcRoot,
    "src/components/tenant/features/patient-portal/PatientPrescriptionsPage.tsx",
  ),
  "utf8",
);

describe("a patient's reorder reaches the pharmacy", () => {
  test("the pending-prescription payload carries the request", () => {
    assert.match(pharmacyServiceSource, /reorderRequestId\?: string \| null;/);
    assert.match(pharmacyServiceSource, /reorderRequestedAt\?: string \| null;/);
  });

  test("the POS keeps the request on the row it maps", () => {
    assert.match(posSource, /reorderRequestId: item\.reorderRequestId \?\? null/);
    assert.match(
      posSource,
      /reorderRequestedAt: item\.reorderRequestedAt \?\? null/,
    );
  });

  test("the pharmacist can see it is a patient ask, and when", () => {
    assert.match(posSource, /Patient reorder/);
    assert.match(posSource, /formatReorderRequestedAt\(rx\.reorderRequestedAt\)/);
  });

  test("it is dispensed through the same Fill flow, not a second one", () => {
    // No separate dispense path for reorders — the row goes into the cart the
    // way every other pending prescription does.
    assert.match(posSource, /fillFromPrescription\(rx\)/);
    assert.doesNotMatch(posSource, /dispenseReorderRequest/);
  });

  test("the portal is still where the patient asks from", () => {
    assert.match(portalSource, /requestPatientPrescriptionReorder/);
    assert.match(portalSource, /Reorder requested/);
  });
});
