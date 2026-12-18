import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  STORAGE_LIMIT_REQUIRED_MESSAGE,
  resolveStorageLimit,
  toStorageLimitFormState,
} from "./plan-storage-limit";

describe("resolveStorageLimit", () => {
  test("unlimited sends -1 whatever the number field holds", () => {
    assert.deepEqual(resolveStorageLimit(true, ""), { ok: true, value: -1 });
    assert.deepEqual(resolveStorageLimit(true, "50"), { ok: true, value: -1 });
  });

  test("an empty field is an error, not silently unlimited", () => {
    assert.deepEqual(resolveStorageLimit(false, ""), {
      ok: false,
      error: STORAGE_LIMIT_REQUIRED_MESSAGE,
    });
    assert.equal(resolveStorageLimit(false, "   ").ok, false);
  });

  test("rejects zero, negatives and fractions", () => {
    for (const bad of ["0", "-1", "2.5", "abc"]) {
      assert.equal(resolveStorageLimit(false, bad).ok, false, bad);
    }
  });

  test("accepts a positive whole number of GB", () => {
    assert.deepEqual(resolveStorageLimit(false, " 25 "), { ok: true, value: 25 });
  });
});

describe("toStorageLimitFormState", () => {
  test("-1 opens with Unlimited ticked", () => {
    assert.deepEqual(toStorageLimitFormState(-1), {
      storageUnlimited: true,
      storageLimitGb: "",
    });
  });

  test("a saved limit fills the number", () => {
    assert.deepEqual(toStorageLimitFormState(10), {
      storageUnlimited: false,
      storageLimitGb: "10",
    });
  });

  test("missing value requires a choice", () => {
    assert.deepEqual(toStorageLimitFormState(undefined), {
      storageUnlimited: false,
      storageLimitGb: "",
    });
  });
});
