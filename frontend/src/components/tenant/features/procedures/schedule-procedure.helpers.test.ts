import test from "node:test";
import assert from "node:assert/strict";
import {
  applyProcedureDefaults,
  buildCustomProcedureCatalogPayload,
  customPackageFormSchema,
  scheduleProcedureFormSchema,
  synthPackageCode,
  synthProcedureCode,
  toScheduleProcedurePayload,
} from "./schedule-procedure.helpers.ts";

test("applyProcedureDefaults maps anesthesia and planned materials from procedure detail", () => {
  const result = applyProcedureDefaults({
    anesthesiaType: "General",
    materialsRequired: [
      {
        consumableId: "cons-1",
        name: "Surgical Gloves",
        category: "Consumable",
        quantity: 2,
        unit: "pairs",
        unitCost: 150,
        notes: "Sterile",
      },
    ],
  });

  assert.deepEqual(result, {
    anesthesiaType: "General",
    materials: [
      {
        consumableId: "cons-1",
        name: "Surgical Gloves",
        category: "Consumable",
        quantity: "2",
        unit: "pairs",
        unitCost: "150",
        notes: "Sterile",
      },
    ],
  });
});

test("toScheduleProcedurePayload emits room, equipment, and consumable planning", () => {
  const payload = toScheduleProcedurePayload(
    {
      patientId: "patient-1",
      procedureId: "proc-1",
      doctorId: "doctor-1",
      branchId: "branch-1",
      roomId: "room-1",
      scheduledDate: "2026-04-24",
      scheduledTime: "10:30",
      anesthesiaType: "Spinal",
      anesthesiologist: "Dr. Anand",
      specialInstructions: "NPO after midnight",
      consentStatus: "Signed",
      materials: [
        {
          consumableId: "cons-1",
          name: "Surgical Gloves",
          category: "Consumable",
          quantity: "2",
          unit: "pairs",
          unitCost: "150",
          notes: "Sterile",
        },
      ],
    },
    {
      selectedRoom: { id: "room-1", name: "OT-2" },
      procedureDetail: {
        equipmentRequired: [
          {
            equipmentId: "eq-1",
            label: "Arthroscope",
            quantity: 1,
            notes: "Check optics",
          },
        ],
      },
    },
  );

  assert.deepEqual(payload, {
    patientId: "patient-1",
    procedureId: "proc-1",
    doctorId: "doctor-1",
    branchId: "branch-1",
    roomId: "room-1",
    roomLabel: "OT-2",
    scheduledDate: "2026-04-24",
    scheduledTime: "10:30",
    consentStatus: "Signed",
    anesthesiaType: "Spinal",
    anesthesiologist: "Dr. Anand",
    specialInstructions: "NPO after midnight",
    plannedEquipment: [
      {
        equipmentId: "eq-1",
        label: "Arthroscope",
        quantity: 1,
        notes: "Check optics",
      },
    ],
    plannedConsumables: [
      {
        consumableId: "cons-1",
        name: "Surgical Gloves",
        category: "Consumable",
        quantity: 2,
        unit: "pairs",
        unitCost: 150,
        notes: "Sterile",
      },
    ],
  });
});

test("schedule procedure form rejects unselected consumable text", () => {
  const result = scheduleProcedureFormSchema.safeParse({
    patientId: "patient-1",
    procedureId: "procedure-1",
    doctorId: "doctor-1",
    branchId: "branch-1",
    roomId: "",
    scheduledDate: "2026-05-08",
    scheduledTime: "10:00",
    anesthesiaType: "",
    anesthesiologist: "",
    specialInstructions: "",
    consentStatus: "Pending",
    materials: [
      {
        consumableId: "",
        name: "Unknown Gauze",
        category: "Consumable",
        quantity: "1",
        unit: "pcs",
        unitCost: "10",
        notes: "",
      },
    ],
  });

  assert.equal(result.success, false);
});

test("buildCustomProcedureCatalogPayload builds a minimal name+price catalog payload", () => {
  const payload = buildCustomProcedureCatalogPayload({
    name: "  Custom Dressing  ",
    price: "800",
    departmentId: "dept-1",
    code: "CPK-ABC-0",
  });

  assert.deepEqual(payload, {
    code: "CPK-ABC-0",
    name: "Custom Dressing",
    category: "Minor",
    departmentId: "dept-1",
    estimatedDurationMinutes: 30,
    baseCost: 800,
    gstPercent: 0,
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: false,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
    // A custom procedure starts with no session plan; the catalog payload
    // carries the field so a multi-session procedure can be built up later.
    sessions: [],
  });
});

test("customPackageFormSchema accepts existing and new lines with valid pricing", () => {
  const result = customPackageFormSchema.safeParse({
    name: "Knee bundle",
    departmentId: "dept-1",
    roomCharges: "0",
    validity: "30",
    lines: [
      { mode: "existing", procedureId: "proc-1", name: "", price: "" },
      { mode: "new", procedureId: "", name: "Custom dressing", price: "800" },
    ],
  });

  assert.equal(result.success, true);
});

test("customPackageFormSchema rejects an existing line without a selected procedure", () => {
  const result = customPackageFormSchema.safeParse({
    name: "Knee bundle",
    departmentId: "dept-1",
    packagePrice: "4999",
    roomCharges: "0",
    validity: "30",
    lines: [{ mode: "existing", procedureId: "", name: "", price: "" }],
  });

  assert.equal(result.success, false);
});

test("customPackageFormSchema rejects a new line missing name or price", () => {
  const result = customPackageFormSchema.safeParse({
    name: "Knee bundle",
    departmentId: "dept-1",
    packagePrice: "4999",
    roomCharges: "0",
    validity: "30",
    lines: [{ mode: "new", procedureId: "", name: "", price: "" }],
  });

  assert.equal(result.success, false);
});

test("customPackageFormSchema requires a name and department", () => {
  const result = customPackageFormSchema.safeParse({
    name: "",
    departmentId: "",
    roomCharges: "0",
    validity: "30",
    lines: [{ mode: "existing", procedureId: "proc-1", name: "", price: "" }],
  });

  assert.equal(result.success, false);
});

test("synthesized procedure/package codes are uppercase, distinct, and within 40 chars", () => {
  const first = synthProcedureCode(0);
  const second = synthProcedureCode(1);
  const packageCode = synthPackageCode();

  assert.equal(first, first.toUpperCase());
  assert.equal(packageCode, packageCode.toUpperCase());
  assert.notEqual(first, second);
  assert.ok(first.length <= 40);
  assert.ok(packageCode.length <= 40);
  assert.match(first, /^CPK-/);
  assert.match(packageCode, /^CPKG-/);
});
