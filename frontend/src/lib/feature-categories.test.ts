import test from "node:test";
import assert from "node:assert/strict";

import {
  getFeatureCategoryDisplay,
  groupFeaturesByCategory,
  UNKNOWN_FEATURE_CATEGORY_ORDER,
} from "./feature-categories.ts";

test("uses the category metadata the API sends", () => {
  const display = getFeatureCategoryDisplay({
    category: "procedures",
    categoryLabel: "Procedures",
    categoryDescription: "Procedure catalogue and packages.",
    categoryOrder: 50,
  });

  assert.deepEqual(display, {
    slug: "procedures",
    label: "Procedures",
    description: "Procedure catalogue and packages.",
    order: 50,
  });
});

test("falls back to a readable label when the API sends no metadata", () => {
  const display = getFeatureCategoryDisplay({ category: "medical-masters" });

  assert.equal(display.label, "Medical Masters");
  assert.equal(display.description, "");
  assert.equal(display.order, UNKNOWN_FEATURE_CATEGORY_ORDER);
});

test("keeps clinic acronyms uppercase in the fallback label", () => {
  assert.equal(getFeatureCategoryDisplay({ category: "opd" }).label, "OPD");
  assert.equal(getFeatureCategoryDisplay({ category: "ipd" }).label, "IPD");
});

test("treats a missing category as 'other' rather than crashing", () => {
  assert.equal(getFeatureCategoryDisplay({}).slug, "other");
  assert.equal(getFeatureCategoryDisplay({ category: "  " }).label, "Other");
});

test("groups features in module order, not alphabetically", () => {
  const features = [
    { id: "a", category: "administration", categoryOrder: 160 },
    { id: "b", category: "procedures", categoryOrder: 50 },
    { id: "c", category: "dashboard", categoryOrder: 10 },
    { id: "d", category: "procedures", categoryOrder: 50 },
  ];

  const groups = groupFeaturesByCategory(features);

  assert.deepEqual(
    groups.map((group) => group.category.slug),
    ["dashboard", "procedures", "administration"],
  );
  // Alphabetical order would have opened on Administration.
  assert.notEqual(groups[0].category.slug, "administration");
  assert.deepEqual(
    groups[1].features.map((feature) => feature.id),
    ["b", "d"],
  );
});

test("sorts unranked categories after every ranked one", () => {
  const groups = groupFeaturesByCategory([
    { id: "legacy", category: "legacy-ops" },
    { id: "known", category: "billing", categoryOrder: 120 },
  ]);

  assert.deepEqual(
    groups.map((group) => group.category.slug),
    ["billing", "legacy-ops"],
  );
});
