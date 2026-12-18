import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildProcedureCatalogListQuery,
  buildProcedureEquipmentSuggestionsQuery,
  buildProcedureMaterialSuggestionsQuery,
  calculateProcedureGstAmount,
  calculateProcedureTotalCost,
  computeSessionProgress,
  createEmptyEquipmentRow,
  createEmptyMaterialRow,
  createEmptySessionRow,
  emptyProcedureCatalogFormValues,
  mapProcedureCatalogSortingToApi,
  procedureCatalogFormSchema,
  toProcedureCatalogPayload,
  toProcedureSessionsPayload,
} from "./procedure-catalog.helpers.ts";

test("buildProcedureCatalogListQuery serializes procedure list filters", () => {
  assert.equal(
    buildProcedureCatalogListQuery(
      {
        search: "angioplasty",
        category: "Surgical",
        departmentId: "dept-1",
        status: "Active",
        anesthesiaType: "Local",
      },
      { page: 2, pageSize: 25 },
      { field: "baseCost", direction: "DESC" },
    ),
    "?search=angioplasty&filter.category=%24eq%3ASurgical&filter.departmentId=%24eq%3Adept-1&filter.anesthesiaType=%24eq%3ALocal&filter.isActive=%24eq%3Atrue&page=2&limit=25&sortBy=baseCost%3ADESC",
  );
});

test("buildProcedureCatalogListQuery defaults latest procedures first", () => {
  assert.equal(
    buildProcedureCatalogListQuery({}, { page: 1, pageSize: 10 }),
    "?page=1&limit=10&sortBy=createdAt%3ADESC",
  );
});

test("buildProcedureEquipmentSuggestionsQuery serializes lookup params", () => {
  assert.equal(
    buildProcedureEquipmentSuggestionsQuery({ search: "arm", limit: 8 }),
    "?search=arm&limit=8",
  );
});

test("buildProcedureMaterialSuggestionsQuery serializes lookup params", () => {
  assert.equal(
    buildProcedureMaterialSuggestionsQuery({ search: "gauze", limit: 5 }),
    "?search=gauze&limit=5",
  );
});

test("mapProcedureCatalogSortingToApi maps department column sorting", () => {
  assert.deepEqual(
    mapProcedureCatalogSortingToApi([{ id: "department", desc: true }]),
    {
      field: "department.name",
      direction: "DESC",
    },
  );
});

test("toProcedureCatalogPayload emits structured equipment and consumable lines", () => {
  assert.deepEqual(
    toProcedureCatalogPayload({
      code: " proc-1 ",
      name: " Test Procedure ",
      category: "Minor",
      departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
      description: " demo ",
      estimatedDurationMinutes: "30",
      baseCost: "1500",
      gstPercent: "18",
      taxRateId: "tax-18",
      anesthesiaRequired: false,
      anesthesiaType: "Local",
      consentRequired: true,
      isActive: true,
      equipmentRequired: [
        {
          equipmentId: "equip-1",
          label: " Portable C-Arm ",
          quantity: "2",
          notes: " shared ",
        },
        createEmptyEquipmentRow(),
      ],
      materialsRequired: [
        {
          consumableId: "cons-1",
          name: " Gauze ",
          category: "Consumable",
          quantity: "2",
          unit: "pcs",
          unitCost: "8",
          notes: "  sterile  ",
        },
        createEmptyMaterialRow(),
      ],
      preOpChecklist: [" Consent ", ""],
      postOpInstructions: [" Rest ", ""],
      sessions: [],
    }),
    {
      code: "PROC-1",
      name: "Test Procedure",
      category: "Minor",
      departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
      description: "demo",
      estimatedDurationMinutes: 30,
      baseCost: 1500,
      gstPercent: 18,
      taxRateId: "tax-18",
      anesthesiaRequired: false,
      anesthesiaType: "None",
      consentRequired: true,
      isActive: true,
      equipmentRequired: [
        {
          equipmentId: "equip-1",
          label: "Portable C-Arm",
          quantity: 2,
          notes: "shared",
        },
      ],
      materialsRequired: [
        {
          consumableId: "cons-1",
          name: "Gauze",
          category: "Consumable",
          quantity: 2,
          unit: "pcs",
          unitCost: 8,
          notes: "sterile",
        },
      ],
      preOpChecklist: ["Consent"],
      postOpInstructions: ["Rest"],
      sessions: [],
    },
  );
});

test("toProcedureSessionsPayload structures sessions and drops unnamed rows", () => {
  assert.deepEqual(
    toProcedureSessionsPayload([
      {
        id: "sess-1",
        name: " Assessment ",
        description: " First visit ",
        estimatedDurationMinutes: "45",
        recommendedGapDays: "7",
        status: "Completed",
      },
      createEmptySessionRow(),
    ]),
    [
      {
        id: "sess-1",
        name: "Assessment",
        description: "First visit",
        estimatedDurationMinutes: 45,
        recommendedGapDays: 7,
        status: "Completed",
      },
    ],
  );
});

test("computeSessionProgress reports completion and the active session", () => {
  assert.deepEqual(
    computeSessionProgress([
      { status: "Completed" },
      { status: "In Progress" },
      { status: "Planned" },
      { status: "Planned" },
    ]),
    {
      total: 4,
      completed: 1,
      planned: 2,
      inProgressIndex: 1,
      nextPlannedIndex: 2,
      percentComplete: 25,
    },
  );
});

test("procedure catalog form rejects a session with content but no name", () => {
  const result = procedureCatalogFormSchema.safeParse({
    code: "PROC-1",
    name: "Test Procedure",
    category: "Minor",
    departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
    description: "",
    estimatedDurationMinutes: "30",
    baseCost: "1500",
    gstPercent: "0",
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: true,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
    sessions: [
      {
        id: "",
        name: "",
        description: "some notes",
        estimatedDurationMinutes: "",
        recommendedGapDays: "",
        status: "Planned",
      },
    ],
  });

  assert.equal(result.success, false);
});

test("procedure catalog form treats a blank added session row as droppable", () => {
  // A freshly added but abandoned (all-blank) session row must not block the
  // save; it validates and is dropped by the payload mapper.
  const values = {
    code: "PROC-1",
    name: "Test Procedure",
    category: "Minor",
    departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
    description: "",
    estimatedDurationMinutes: "30",
    baseCost: "1500",
    gstPercent: "0",
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: true,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
    sessions: [createEmptySessionRow()],
  };

  assert.equal(procedureCatalogFormSchema.safeParse(values).success, true);
  assert.deepEqual(toProcedureSessionsPayload(values.sessions), []);
});

test("procedure catalog form rejects out-of-range session duration and gap", () => {
  const base = {
    code: "PROC-1",
    name: "Test Procedure",
    category: "Minor",
    departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
    description: "",
    estimatedDurationMinutes: "30",
    baseCost: "1500",
    gstPercent: "0",
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: true,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
  } as const;

  const overDuration = procedureCatalogFormSchema.safeParse({
    ...base,
    sessions: [
      { id: "", name: "S1", description: "", estimatedDurationMinutes: "2000", recommendedGapDays: "", status: "Planned" },
    ],
  });
  assert.equal(overDuration.success, false);

  const fractionalDuration = procedureCatalogFormSchema.safeParse({
    ...base,
    sessions: [
      { id: "", name: "S1", description: "", estimatedDurationMinutes: "45.5", recommendedGapDays: "", status: "Planned" },
    ],
  });
  assert.equal(fractionalDuration.success, false);

  const overGap = procedureCatalogFormSchema.safeParse({
    ...base,
    sessions: [
      { id: "", name: "S1", description: "", estimatedDurationMinutes: "", recommendedGapDays: "400", status: "Planned" },
    ],
  });
  assert.equal(overGap.success, false);
});

test("procedure catalog form accepts a fully specified session", () => {
  const result = procedureCatalogFormSchema.safeParse({
    code: "PROC-1",
    name: "Test Procedure",
    category: "Minor",
    departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
    description: "",
    estimatedDurationMinutes: "30",
    baseCost: "1500",
    gstPercent: "0",
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: true,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
    sessions: [
      {
        id: "",
        name: "Assessment",
        description: "",
        estimatedDurationMinutes: "45",
        recommendedGapDays: "7",
        status: "Planned",
      },
    ],
  });

  assert.equal(result.success, true);
});

test("procedure catalog form rejects unselected equipment and consumable text", () => {
  const result = procedureCatalogFormSchema.safeParse({
    code: "PROC-1",
    name: "Test Procedure",
    category: "Minor",
    departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
    description: "",
    estimatedDurationMinutes: "30",
    baseCost: "1500",
    gstPercent: "0",
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: true,
    isActive: true,
    equipmentRequired: [
      { equipmentId: "", label: "Unknown C-Arm", quantity: "1", notes: "" },
    ],
    materialsRequired: [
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
    preOpChecklist: [],
    postOpInstructions: [],
    sessions: [],
  });

  assert.equal(result.success, false);
});

test("procedure catalog form accepts GST percent and calculates GST totals", () => {
  const result = procedureCatalogFormSchema.safeParse({
    code: "PROC-1",
    name: "Test Procedure",
    category: "Minor",
    departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
    description: "",
    estimatedDurationMinutes: "30",
    baseCost: "1500",
    gstPercent: "18",
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: true,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
    sessions: [],
  });

  assert.equal(result.success, true);
  assert.equal(
    calculateProcedureGstAmount({ baseCost: "1500", gstPercent: "18" }),
    270,
  );
  assert.equal(
    calculateProcedureTotalCost({ baseCost: "1500", gstPercent: "18" }),
    1770,
  );
});

test("procedure catalog form rejects invalid GST percent", () => {
  const result = procedureCatalogFormSchema.safeParse({
    code: "PROC-1",
    name: "Test Procedure",
    category: "Minor",
    departmentId: "4b1e0a68-4a5d-4c85-b1d7-9e91b2b7f0da",
    description: "",
    estimatedDurationMinutes: "30",
    baseCost: "1500",
    gstPercent: "101",
    anesthesiaRequired: false,
    anesthesiaType: "None",
    consentRequired: true,
    isActive: true,
    equipmentRequired: [],
    materialsRequired: [],
    preOpChecklist: [],
    postOpInstructions: [],
    sessions: [],
  });

  assert.equal(result.success, false);
});

// GST & Taxes (04-11-2026): no tax picked is sent as null, so the server
// links the procedure to the tax matching its rate.
test("toProcedureCatalogPayload sends no tax as null", () => {
  const payload = toProcedureCatalogPayload({
    ...emptyProcedureCatalogFormValues,
    taxRateId: "",
  });
  assert.equal(payload.taxRateId, null);
});
