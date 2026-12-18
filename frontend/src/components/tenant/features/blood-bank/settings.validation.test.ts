import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  donationRuleFormSchema,
  masterFormSchema,
  settingsFormSchema,
  settingsToFormValues,
  toSettingsPayload,
  type SettingsFormValues,
} from "./settings.validation.ts";
import {
  buildMasterConfig,
  buildMasterOptions,
  describeDonationInterval,
  emptyMatrix,
  normalizeMatrix,
  numberToField,
  parseNullableNumber,
  parseSettingsTab,
  reasonClassesFor,
  recipientsWithoutDonors,
  toggleCode,
  toggleMatrixCell,
  withSelectedOptions,
} from "./settings.helpers.ts";

const baseSettings: SettingsFormValues = {
  nearExpiryHours: "",
  criticalStockThreshold: "",
  reservationExpiryHours: "",
  assessmentValidityHours: "",
  requiredScreeningTestTypes: [],
  requiredUnitTestTypes: [],
  compatibilityMatrix: null,
  disposalRequireDistinctApprover: false,
  disposalRequireDistinctDisposer: false,
  unitNumberPrefix: "bb",
};

describe("settings form", () => {
  test("accepts everything unset", () => {
    assert.equal(settingsFormSchema.safeParse(baseSettings).success, true);
  });

  test("rejects negative numbers", () => {
    for (const key of [
      "nearExpiryHours",
      "criticalStockThreshold",
      "reservationExpiryHours",
      "assessmentValidityHours",
    ] as const) {
      assert.equal(
        settingsFormSchema.safeParse({ ...baseSettings, [key]: "-1" }).success,
        false,
        key,
      );
    }
  });

  test("critical threshold must be a whole number, hours may be fractional", () => {
    assert.equal(
      settingsFormSchema.safeParse({ ...baseSettings, criticalStockThreshold: "2.5" })
        .success,
      false,
    );
    assert.equal(
      settingsFormSchema.safeParse({ ...baseSettings, nearExpiryHours: "36.5" })
        .success,
      true,
    );
    assert.equal(
      settingsFormSchema.safeParse({ ...baseSettings, nearExpiryHours: "abc" })
        .success,
      false,
    );
  });

  test("matrix must use real blood groups", () => {
    const ok = { ...baseSettings, compatibilityMatrix: { "A+": ["A+", "O-"] } };
    assert.equal(settingsFormSchema.safeParse(ok).success, true);
    const badRecipient = { ...baseSettings, compatibilityMatrix: { C: ["A+"] } };
    assert.equal(settingsFormSchema.safeParse(badRecipient).success, false);
    const badDonor = { ...baseSettings, compatibilityMatrix: { "A+": ["Z+"] } };
    assert.equal(settingsFormSchema.safeParse(badDonor).success, false);
  });

  test("unit number prefix is uppercased and limited to 8 alphanumerics", () => {
    const parsed = settingsFormSchema.safeParse(baseSettings);
    assert.equal(parsed.success && parsed.data.unitNumberPrefix, "BB");
    assert.equal(
      settingsFormSchema.safeParse({ ...baseSettings, unitNumberPrefix: "TOOLONG123" })
        .success,
      false,
    );
    assert.equal(
      settingsFormSchema.safeParse({ ...baseSettings, unitNumberPrefix: "B-B" })
        .success,
      false,
    );
    assert.equal(
      settingsFormSchema.safeParse({ ...baseSettings, unitNumberPrefix: "" }).success,
      false,
    );
  });

  test("blank numeric fields are sent as null so they can be cleared", () => {
    const payload = toSettingsPayload({ ...baseSettings, nearExpiryHours: "" });
    assert.equal(payload.nearExpiryHours, null);
    assert.equal(
      toSettingsPayload({ ...baseSettings, nearExpiryHours: "48" }).nearExpiryHours,
      48,
    );
    assert.equal(payload.unitNumberPrefix, "BB");
  });

  test("settings round-trip into the form", () => {
    const values = settingsToFormValues({
      ...toSettingsPayload(baseSettings),
      criticalStockThreshold: 5,
    });
    assert.equal(values.criticalStockThreshold, "5");
    assert.equal(values.nearExpiryHours, "");
  });
});

describe("settings tab", () => {
  test("honours ?tab= and falls back to general for unknown values", () => {
    assert.equal(parseSettingsTab("masters", true), "masters");
    assert.equal(parseSettingsTab("rules", false), "rules");
    assert.equal(parseSettingsTab("nope", true), "general");
    assert.equal(parseSettingsTab(null, true), "general");
    assert.equal(parseSettingsTab(undefined, false), "general");
  });

  test("the blood banks tab needs permission to read blood banks", () => {
    assert.equal(parseSettingsTab("banks", true), "banks");
    assert.equal(parseSettingsTab("banks", false), "general");
  });
});

describe("master form", () => {
  const base = {
    type: "COMPONENT" as const,
    name: "Packed red cells",
    description: "",
    sortOrder: "10",
    isActive: true,
    shelfLifeHours: "",
    reasonClass: "",
  };

  test("a name is required and no code is ever asked for", () => {
    const ok = masterFormSchema.safeParse(base);
    assert.equal(ok.success, true);
    if (ok.success) assert.equal("code" in ok.data, false);

    const missing = masterFormSchema.safeParse({ ...base, name: "  " });
    assert.equal(missing.success, false);
    if (!missing.success) {
      const paths = missing.error.issues.map((issue) => issue.path[0]);
      assert.deepEqual(paths, ["name"]);
    }
  });

  test("component shelf life must be positive when provided", () => {
    assert.equal(
      masterFormSchema.safeParse({ ...base, shelfLifeHours: "840" }).success,
      true,
    );
    assert.equal(
      masterFormSchema.safeParse({ ...base, shelfLifeHours: "0" }).success,
      false,
    );
    assert.equal(
      masterFormSchema.safeParse({ ...base, shelfLifeHours: "-5" }).success,
      false,
    );
    assert.equal(
      masterFormSchema.safeParse({ ...base, shelfLifeHours: "abc" }).success,
      false,
    );
  });

  test("shelf life is ignored for non-component types", () => {
    assert.equal(
      masterFormSchema.safeParse({ ...base, type: "TEST_TYPE", shelfLifeHours: "-1" })
        .success,
      true,
    );
  });

  test("report class must belong to the type", () => {
    assert.equal(
      masterFormSchema.safeParse({
        ...base,
        type: "DISPOSAL_REASON",
        reasonClass: "REACTIVE",
      }).success,
      true,
    );
    assert.equal(
      masterFormSchema.safeParse({
        ...base,
        type: "WASTAGE_REASON",
        reasonClass: "REACTIVE",
      }).success,
      false,
    );
    assert.equal(
      masterFormSchema.safeParse({ ...base, reasonClass: "EXPIRED" }).success,
      false,
    );
  });

  test("sort order bounds", () => {
    assert.equal(masterFormSchema.safeParse({ ...base, sortOrder: "-1" }).success, false);
    assert.equal(
      masterFormSchema.safeParse({ ...base, sortOrder: "100001" }).success,
      false,
    );
    assert.equal(masterFormSchema.safeParse({ ...base, sortOrder: "1.5" }).success, false);
  });

  test("config builder keeps unrelated keys and clears blanks", () => {
    assert.deepEqual(
      buildMasterConfig("COMPONENT", { shelfLifeHours: "840", reasonClass: "" }, { other: 1 }),
      { other: 1, shelfLifeHours: 840 },
    );
    assert.deepEqual(
      buildMasterConfig("COMPONENT", { shelfLifeHours: "", reasonClass: "" }, { shelfLifeHours: 5 }),
      {},
    );
    assert.deepEqual(
      buildMasterConfig("TEST_TYPE", { shelfLifeHours: "9", reasonClass: "X" }, { mandatory: true }),
      { mandatory: true },
    );
    assert.deepEqual(
      buildMasterConfig("DISPOSAL_REASON", { shelfLifeHours: "", reasonClass: "EXPIRED" }),
      { reasonClass: "EXPIRED" },
    );
  });

  test("reason classes per type", () => {
    assert.ok(reasonClassesFor("DISPOSAL_REASON").includes("STORAGE_FAILURE"));
    assert.ok(reasonClassesFor("WASTAGE_REASON").includes("PROCESSING"));
    assert.equal(reasonClassesFor("COMPONENT").length, 0);
  });
});

describe("donation rule form", () => {
  const base = {
    name: "Whole blood",
    bloodBankId: "",
    donationType: "",
    intervalValue: "3",
    intervalUnit: "MONTHS" as const,
    effectiveFrom: "2026-01-01",
    effectiveTo: "",
    isActive: true,
  };

  test("accepts an open-ended rule", () => {
    assert.equal(donationRuleFormSchema.safeParse(base).success, true);
  });

  test("interval must be a positive whole number", () => {
    for (const value of ["0", "-2", "1.5", "", "x"]) {
      assert.equal(
        donationRuleFormSchema.safeParse({ ...base, intervalValue: value }).success,
        false,
        value,
      );
    }
  });

  test("effectiveTo cannot precede effectiveFrom", () => {
    assert.equal(
      donationRuleFormSchema.safeParse({ ...base, effectiveTo: "2025-12-31" }).success,
      false,
    );
    assert.equal(
      donationRuleFormSchema.safeParse({ ...base, effectiveTo: "2026-01-01" }).success,
      true,
    );
  });

  test("effectiveFrom is required", () => {
    assert.equal(
      donationRuleFormSchema.safeParse({ ...base, effectiveFrom: "" }).success,
      false,
    );
  });

  test("preview sentence", () => {
    assert.equal(
      describeDonationInterval(3, "MONTHS"),
      "Donors can donate again 3 months after their last donation.",
    );
    assert.equal(
      describeDonationInterval(1, "WEEKS"),
      "Donors can donate again 1 week after their last donation.",
    );
    assert.match(describeDonationInterval(0, "DAYS"), /at least 1/);
  });
});

describe("matrix and option helpers", () => {
  test("toggling a cell adds and removes a donor group in canonical order", () => {
    let matrix = emptyMatrix();
    matrix = toggleMatrixCell(matrix, "A+", "O-");
    matrix = toggleMatrixCell(matrix, "A+", "A+");
    assert.deepEqual(matrix["A+"], ["A+", "O-"]);
    matrix = toggleMatrixCell(matrix, "A+", "O-");
    assert.deepEqual(matrix["A+"], ["A+"]);
    assert.deepEqual(matrix["B+"], []);
  });

  test("normalizeMatrix fills every recipient and drops unknown donors", () => {
    assert.equal(normalizeMatrix(null), null);
    const normalized = normalizeMatrix({ "A+": ["O-", "Q"] });
    assert.deepEqual(normalized?.["A+"], ["O-"]);
    assert.equal(Object.keys(normalized ?? {}).length, 8);
  });

  test("lists recipients that accept nobody", () => {
    const matrix = toggleMatrixCell(emptyMatrix(), "A+", "A+");
    const missing = recipientsWithoutDonors(matrix);
    assert.equal(missing.includes("A+"), false);
    assert.equal(missing.length, 7);
  });

  test("master options are active-only and ordered", () => {
    const options = buildMasterOptions([
      { code: "B", name: "Beta", isActive: true, sortOrder: 2 },
      { code: "X", name: "Off", isActive: false, sortOrder: 0 },
      { code: "A", name: "Alpha", isActive: true, sortOrder: 1 },
    ]);
    assert.deepEqual(
      options.map((option) => option.value),
      ["A", "B"],
    );
  });

  test("keeps selected-but-inactive codes visible", () => {
    const options = withSelectedOptions([{ value: "A", label: "Alpha" }], ["A", "Z"]);
    assert.equal(options.length, 2);
    assert.match(options[1].label, /inactive/);
  });

  test("toggleCode and numeric field helpers", () => {
    assert.deepEqual(toggleCode(["A"], "B"), ["A", "B"]);
    assert.deepEqual(toggleCode(["A", "B"], "A"), ["B"]);
    assert.equal(parseNullableNumber("  "), null);
    assert.equal(parseNullableNumber("0"), 0);
    assert.equal(numberToField(null), "");
    assert.equal(numberToField(0), "0");
  });
});
