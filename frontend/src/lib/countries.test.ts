import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  COUNTRY_NAMES,
  DEFAULT_COUNTRY,
  countryOptionsWith,
  filterCountries,
} from "./countries";

describe("countries", () => {
  test("includes the default and has no duplicates", () => {
    assert.ok(COUNTRY_NAMES.includes(DEFAULT_COUNTRY));
    assert.equal(new Set(COUNTRY_NAMES).size, COUNTRY_NAMES.length);
  });

  test("keeps a saved value that is not in the list", () => {
    const options = countryOptionsWith("INDIA ");
    assert.equal(options[0], "INDIA");
    assert.equal(options.length, COUNTRY_NAMES.length + 1);
  });

  test("does not duplicate a saved value already in the list", () => {
    assert.equal(countryOptionsWith("India").length, COUNTRY_NAMES.length);
    assert.equal(countryOptionsWith("").length, COUNTRY_NAMES.length);
  });

  test("filters case-insensitively", () => {
    assert.deepEqual(filterCountries(COUNTRY_NAMES, "  indi"), ["India"]);
    assert.equal(filterCountries(COUNTRY_NAMES, "").length, COUNTRY_NAMES.length);
  });
});
