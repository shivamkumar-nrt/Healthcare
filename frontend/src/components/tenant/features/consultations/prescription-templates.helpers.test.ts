import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  matchingTemplates,
  mergeTemplateRows,
} from "./prescription-templates.helpers";

/**
 * Prescription templates (18-11-2026): a template linked to diagnoses is
 * suggested when the same diagnosis comes up on a consultation, and selecting
 * it never adds a medicine already on the list.
 */

const template = (
  id: string,
  diagnoses: Array<{ code: string; description: string }>,
  items: Array<{ medication: string; medicineId?: string | null }> = [
    { medication: "Dolo 650" },
  ],
  name = id,
) => ({
  id,
  name,
  doctorId: null,
  doctorName: null,
  isActive: true,
  diagnoses,
  items,
  generalInstructions: null,
  lastUsedAt: null,
  createdAt: "",
  updatedAt: "",
});

describe("matchingTemplates", () => {
  const acne = { code: "L70.0", description: "Acne vulgaris" };

  test("matches on code and description, ignoring case and spaces", () => {
    const found = matchingTemplates(
      [template("a", [acne]), template("b", [{ code: "L20", description: "Eczema" }])],
      [{ code: "l70.0", description: " acne VULGARIS " }],
    );
    assert.deepEqual(found.map((item) => item.id), ["a"]);
  });

  test("the same code with a different description is a different diagnosis", () => {
    const found = matchingTemplates(
      [template("a", [acne])],
      [{ code: "L70.0", description: "Acne, nodulocystic" }],
    );
    assert.deepEqual(found, []);
  });

  test("keeps the server's order and stops at three", () => {
    const list = ["a", "b", "c", "d"].map((id) => template(id, [acne]));
    assert.deepEqual(
      matchingTemplates(list, [acne]).map((item) => item.id),
      ["a", "b", "c"],
    );
  });

  test("no diagnosis on the consultation, no suggestion", () => {
    assert.deepEqual(matchingTemplates([template("a", [acne])], []), []);
  });
});

describe("mergeTemplateRows", () => {
  test("skips medicines already on the list, by id and else by name", () => {
    const { toAdd, skipped } = mergeTemplateRows(
      [
        { medication: "Something else", medicineId: "med-1" },
        { medication: "  cetirizine " },
      ],
      [
        { medication: "Dolo 650", medicineId: "med-1" },
        { medication: "Cetirizine" },
        { medication: "Adapalene gel" },
      ],
    );
    assert.deepEqual(toAdd, [{ medication: "Adapalene gel" }]);
    assert.equal(skipped, 2);
  });

  test("a template listing the same medicine twice adds it once", () => {
    const { toAdd, skipped } = mergeTemplateRows(
      [],
      [{ medication: "Dolo 650" }, { medication: "dolo 650" }],
    );
    assert.deepEqual(toAdd, [{ medication: "Dolo 650" }]);
    assert.equal(skipped, 1);
  });
});
