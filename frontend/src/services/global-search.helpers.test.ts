import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  GLOBAL_SEARCH_SOURCES,
  formatSearchCurrency,
  formatSearchDate,
  getPermittedGlobalSearchSources,
  isSearchableGlobalQuery,
  joinHitParts,
  searchHitImageUrl,
} from "./global-search.helpers.ts";
import { TEST_ACCESS } from "../lib/__fixtures__/test-manifest.ts";

describe("isSearchableGlobalQuery", () => {
  test("rejects blank and single-character queries", () => {
    assert.equal(isSearchableGlobalQuery(""), false);
    assert.equal(isSearchableGlobalQuery("   "), false);
    assert.equal(isSearchableGlobalQuery(" a "), false);
  });

  test("accepts a two-character query", () => {
    assert.equal(isSearchableGlobalQuery(" ra "), true);
  });
});

describe("getPermittedGlobalSearchSources", () => {
  test("returns nothing when the user has no tenant permissions", () => {
    assert.deepEqual(getPermittedGlobalSearchSources(TEST_ACCESS, new Set()), []);
  });

  test("returns only the modules the user can open", () => {
    const permitted = getPermittedGlobalSearchSources(
      TEST_ACCESS,
      new Set(["tenant:patient.registration:search"]),
    );

    assert.deepEqual(
      permitted.map((source) => source.key),
      ["patients"],
    );
  });

  test("keeps the declared display order for a multi-module user", () => {
    // `/opd/appointments` is gated on the nav permission, not on
    // `opd.appointment:booking` — being allowed to book is not the same as
    // being allowed to open the page, and search must not offer a module the
    // user cannot reach. This assertion is about ordering; it was previously
    // passing the booking permission, which no longer opens that route.
    const permitted = getPermittedGlobalSearchSources(
      TEST_ACCESS,
      new Set([
        "tenant:patient.registration:search",
        "tenant:nav.opd.appointments:read",
      ]),
    );

    assert.deepEqual(
      permitted.map((source) => source.key),
      ["patients", "appointments"],
    );
  });

  test("every declared source resolves to a permission-gated route", () => {
    for (const source of GLOBAL_SEARCH_SOURCES) {
      assert.equal(
        getPermittedGlobalSearchSources(TEST_ACCESS, new Set()).includes(source),
        false,
        `${source.key} must not be searchable without permissions`,
      );
    }
  });
});

describe("hit formatting", () => {
  test("joinHitParts drops empty parts", () => {
    assert.equal(
      joinHitParts(["001003", null, "", "  ", "+919876543210"]),
      "001003 · +919876543210",
    );
  });

  test("formatSearchDate ignores unparseable values", () => {
    assert.equal(formatSearchDate(null), "");
    assert.equal(formatSearchDate("not-a-date"), "");
    assert.equal(formatSearchDate("2026-07-31"), "31 Jul 2026");
  });

  test("formatSearchCurrency ignores non-finite values", () => {
    assert.equal(formatSearchCurrency(null), "");
    assert.equal(formatSearchCurrency(Number.NaN), "");
    assert.equal(formatSearchCurrency(1500), "₹1,500");
  });

  // 30-11-2026: Quick Search showed an icon even for people with a photo.
  test("searchHitImageUrl serves a stored photo from /public/uploads", () => {
    assert.equal(
      searchHitImageUrl("/public/uploads/profiles/vivek.png"),
      "/public/uploads/profiles/vivek.png",
    );
    assert.equal(
      searchHitImageUrl("http://localhost:3010/api/v1/assets/uploads/a.png"),
      "/public/uploads/a.png",
    );
  });

  test("searchHitImageUrl leaves a hit without a photo on its icon", () => {
    assert.equal(searchHitImageUrl(null), undefined);
    assert.equal(searchHitImageUrl(undefined), undefined);
    assert.equal(searchHitImageUrl("   "), undefined);
  });
});
