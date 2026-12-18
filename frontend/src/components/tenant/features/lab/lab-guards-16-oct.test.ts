import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

/** QA fixes on the lab and patient screens (16-10-2026). */
const read = (file: string) => readFileSync(file, "utf8");

test("cancelling a lab order asks first, from the list and from the order", () => {
  const list = read("src/components/tenant/features/lab/LabOrdersPage.tsx");
  const view = read("src/components/tenant/features/lab/ViewLabOrderPage.tsx");
  assert.match(list, /setCancelTarget\(\{ id: o\.id, patientName: o\.patientName \}\)/);
  assert.doesNotMatch(list, /onClick=\{async \(\) => \{\s*const updated = await mutateOrderStatus\(o\.id, "Cancelled"\)/);
  assert.match(view, /label: "Cancel", icon: Ban, onClick: \(\) => setIsCancelConfirmOpen\(true\)/);
  assert.match(
    read("src/components/tenant/features/lab/CancelLabOrderDialog.tsx"),
    /Yes, cancel order/,
  );
});

test("results cannot be entered before the sample is collected", () => {
  const page = read("src/components/tenant/features/lab/ResultEntryPage.tsx");
  assert.match(page, /disabled=\{o\.status === "Pending" \|\| o\.status === "Cancelled"\}/);
});

test("Add Patient is offered only with the create permission", () => {
  const page = read("src/components/tenant/features/patients/PatientsListPage.tsx");
  assert.match(page, /"tenant:patient\.registration:create"/);
  assert.match(page, /actions=\{\s*canCreatePatient/);
  assert.match(page, /\{canCreatePatient &&\s*!listDenied/);
});

test("procedure equipment and consumables offer Export only with its permission", () => {
  for (const [file, kind] of [
    ["src/components/tenant/features/procedures/ProcedureEquipmentPage.tsx", "equipment"],
    ["src/components/tenant/features/procedures/ProcedureConsumablesPage.tsx", "consumables"],
  ]) {
    const page = read(file);
    assert.match(page, new RegExp(`"tenant:procedure\.${kind}:export"`));
    assert.match(page, /\.\.\.\(canExport\s*\?/);
  }
});
