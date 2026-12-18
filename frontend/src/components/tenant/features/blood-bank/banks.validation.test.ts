import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  BANKS_TAB_PATH,
  bankFormSchema,
  bankPath,
  bankToFormValues,
  buildStorageTree,
  emptyBankFormValues,
  requiredParentLevel,
  storageFormSchema,
  toBankPayload,
  type StorageTreeInput,
} from "./banks.validation.ts";

const validBank = {
  ...emptyBankFormValues,
  name: "Central Blood Bank",
};

describe("bank form", () => {
  test("requires a name and never asks for a code", () => {
    const result = bankFormSchema.safeParse(emptyBankFormValues);
    assert.equal(result.success, false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path[0]);
      assert.ok(paths.includes("name"));
      assert.equal(paths.includes("code"), false);
    }
    assert.equal("code" in emptyBankFormValues, false);
  });

  test("accepts a minimal bank", () => {
    assert.equal(bankFormSchema.safeParse(validBank).success, true);
  });

  test("validates email only when present", () => {
    assert.equal(
      bankFormSchema.safeParse({ ...validBank, email: "nope" }).success,
      false,
    );
    assert.equal(
      bankFormSchema.safeParse({ ...validBank, email: "bb@x.org" }).success,
      true,
    );
    assert.equal(
      bankFormSchema.safeParse({ ...validBank, email: "" }).success,
      true,
    );
  });

  test("enforces backend length limits", () => {
    assert.equal(
      bankFormSchema.safeParse({ ...validBank, licenseNumber: "x".repeat(121) })
        .success,
      false,
    );
    assert.equal(
      bankFormSchema.safeParse({ ...validBank, address: "x".repeat(1001) })
        .success,
      false,
    );
    assert.equal(
      bankFormSchema.safeParse({ ...validBank, contactNumber: "1".repeat(31) })
        .success,
      false,
    );
  });

  test("payload sends null for blanks so edits can clear fields", () => {
    const payload = toBankPayload({ ...validBank, city: "  ", branchId: "" });
    assert.equal(payload.city, null);
    assert.equal(payload.branchId, null);
    assert.equal("code" in payload, false);
  });

  test("round-trips a bank into form values", () => {
    const values = bankToFormValues({ ...toBankPayload(validBank), city: "Pune" });
    assert.equal(values.city, "Pune");
    assert.equal(values.email, "");
  });
});

describe("storage form", () => {
  const base = {
    level: "AREA" as const,
    parentId: "",
    name: "Cold room",
  };

  test("an area needs no parent and rejects one", () => {
    assert.equal(storageFormSchema.safeParse(base).success, true);
    assert.equal(
      storageFormSchema.safeParse({ ...base, parentId: "x" }).success,
      false,
    );
  });

  test("unit and shelf require a parent", () => {
    assert.equal(
      storageFormSchema.safeParse({ ...base, level: "UNIT" }).success,
      false,
    );
    assert.equal(
      storageFormSchema.safeParse({ ...base, level: "SHELF", parentId: "u1" })
        .success,
      true,
    );
  });

  test("parent level rules", () => {
    assert.equal(requiredParentLevel("AREA"), null);
    assert.equal(requiredParentLevel("UNIT"), "AREA");
    assert.equal(requiredParentLevel("SHELF"), "UNIT");
  });

  test("never asks for a code", () => {
    const result = storageFormSchema.safeParse({ ...base, name: "" });
    assert.equal(result.success, false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path[0]);
      assert.equal(paths.includes("code"), false);
    }
  });
});

describe("bank routes", () => {
  test("blood bank pages live under Settings", () => {
    assert.equal(bankPath("add"), "/blood-bank/settings/banks/add");
    assert.equal(bankPath("b-1"), "/blood-bank/settings/banks/b-1");
    assert.equal(bankPath("b-1", "edit"), "/blood-bank/settings/banks/b-1/edit");
    assert.equal(BANKS_TAB_PATH, "/blood-bank/settings?tab=banks");
  });
});

describe("storage tree", () => {
  const rows: StorageTreeInput[] = [
    { id: "s1", parentId: "u1", level: "SHELF", code: "S1", name: "Shelf", status: "ACTIVE" },
    { id: "u1", parentId: "a1", level: "UNIT", code: "U1", name: "Fridge", status: "ACTIVE" },
    { id: "a2", parentId: null, level: "AREA", code: "B", name: "B", status: "ACTIVE" },
    { id: "a1", parentId: null, level: "AREA", code: "A", name: "A", status: "ACTIVE" },
  ];

  test("nests shelf under unit under area, sorted by code", () => {
    const tree = buildStorageTree(rows);
    assert.deepEqual(
      tree.map((node) => node.code),
      ["A", "B"],
    );
    assert.equal(tree[0].children[0].code, "U1");
    assert.equal(tree[0].children[0].children[0].code, "S1");
  });

  test("an orphan surfaces at the root instead of vanishing", () => {
    assert.equal(buildStorageTree([rows[0]]).length, 1);
  });
});
