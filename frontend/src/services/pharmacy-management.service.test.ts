import assert from "node:assert/strict";
import test from "node:test";

import {
  buildPharmacyManagementPayload,
  pharmacyManagementProblem,
} from "./pharmacy-management.service";

test("Same as hospital-wide is sent as null, and only External carries an operator", () => {
  const payload = buildPharmacyManagementPayload(
    { mode: "internal", operatorId: "op-stale" },
    [
      { branchId: "a", choice: "inherit", operatorId: "op-1" },
      { branchId: "b", choice: "external", operatorId: "op-1" },
      { branchId: "c", choice: "off", operatorId: "op-1" },
    ],
  );
  assert.deepEqual(payload, {
    global: { mode: "internal", operatorId: null },
    branches: [
      { branchId: "a", mode: null, operatorId: null },
      { branchId: "b", mode: "external", operatorId: "op-1" },
      { branchId: "c", mode: "off", operatorId: null },
    ],
  });
});

test("External without an operator cannot be saved, and says where", () => {
  const names = new Map([["b", "Indiranagar"]]);
  assert.match(
    pharmacyManagementProblem(
      buildPharmacyManagementPayload({ mode: "external", operatorId: null }, []),
      names,
    ) ?? "",
    /hospital-wide/,
  );
  assert.match(
    pharmacyManagementProblem(
      buildPharmacyManagementPayload({ mode: "internal", operatorId: null }, [
        { branchId: "b", choice: "external", operatorId: null },
      ]),
      names,
    ) ?? "",
    /Indiranagar/,
  );
  assert.equal(
    pharmacyManagementProblem(
      buildPharmacyManagementPayload({ mode: "off", operatorId: null }, []),
      names,
    ),
    null,
  );
});
