import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  COMPLICATION_ITEM,
  INJECTABLE_CATEGORIES,
  MULTI_SEPARATOR,
  PROCEDURE_TEMPLATES,
  doctorReviewMandatoryReason,
  normaliseFlagLabels,
  splitMulti,
  toggleMulti,
} from "./procedure-record-templates";

describe("procedure record templates", () => {
  test("every category except Other opens a template", () => {
    for (const category of [
      "MediFacial / Cleanup",
      "Chemical Peel",
      "Laser Hair Reduction",
      "Q-Switched / Pico Laser",
      "IPL",
      "MNRF / Microneedling",
      "Skin Booster / Mesotherapy",
      "PRP / GFC / Hair Treatment",
      "RF Cautery / Wart / Skin Tag Removal",
      "Intralesional Injection",
      "Nail Procedure",
    ]) {
      assert.ok(PROCEDURE_TEMPLATES[category], category);
    }
    assert.equal(PROCEDURE_TEMPLATES.Other, undefined);
    assert.equal(
      PROCEDURE_TEMPLATES.IPL,
      PROCEDURE_TEMPLATES["Q-Switched / Pico Laser"],
    );
  });

  test("keys are unique within a template and options never contain the separator", () => {
    for (const [category, template] of Object.entries(PROCEDURE_TEMPLATES)) {
      const keys = template.groups.flatMap((g) => g.fields.map((f) => f.key));
      assert.equal(new Set(keys).size, keys.length, category);
      for (const field of template.groups.flatMap((g) => g.fields)) {
        for (const option of field.options ?? []) {
          assert.ok(
            !option.includes(MULTI_SEPARATOR),
            `${category}: ${option}`,
          );
        }
      }
    }
  });

  test("templates do not repeat the single-sourced common fields", () => {
    const banned = /^(area|session|anaesthesia|pain|batch|expiry)/i;
    for (const template of Object.values(PROCEDURE_TEMPLATES)) {
      for (const field of template.groups.flatMap((g) => g.fields)) {
        assert.ok(!banned.test(field.label), field.label);
      }
    }
  });

  test("a lone field is never a bare, vaguer copy of its group heading", () => {
    // Field labels equal to the heading are hidden by the page; one that is
    // a shortened copy ("End point" under "Peel end point") would show twice.
    for (const template of Object.values(PROCEDURE_TEMPLATES)) {
      for (const group of template.groups) {
        for (const field of group.fields) {
          const label = field.label.toLowerCase();
          const title = group.title.toLowerCase();
          assert.ok(
            label === title || !title.endsWith(label),
            `${group.title} / ${field.label}`,
          );
        }
      }
    }
  });

  test("multi-select values round-trip through a flat string", () => {
    let value = toggleMulti("", "Crown");
    value = toggleMulti(value, "Frontal");
    assert.deepEqual(splitMulti(value), ["Crown", "Frontal"]);
    assert.deepEqual(splitMulti(toggleMulti(value, "Crown")), ["Frontal"]);
    assert.deepEqual(splitMulti(undefined), []);
  });

  test("doctor review is mandatory for a complication or an injectable", () => {
    assert.equal(doctorReviewMandatoryReason("Chemical Peel", {}), null);
    assert.equal(
      doctorReviewMandatoryReason("Chemical Peel", {
        [COMPLICATION_ITEM]: false,
      }),
      null,
    );
    assert.ok(
      doctorReviewMandatoryReason("Chemical Peel", {
        [COMPLICATION_ITEM]: true,
      }),
    );
    for (const category of INJECTABLE_CATEGORIES) {
      assert.ok(doctorReviewMandatoryReason(category, {}), category);
    }
  });

  test("old note-chip labels read back under the new wording", () => {
    assert.deepEqual(
      normaliseFlagLabels(["Patient tolerated well", "Medicines prescribed"]),
      ["Patient tolerated procedure well", "Medicines prescribed"],
    );
  });
});
