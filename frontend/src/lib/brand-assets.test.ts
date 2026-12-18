import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_FAVICON_URL,
  brandInitials,
  DEFAULT_LOGO_URL,
  isCustomBrandLogo,
  resolveBrandFavicon,
  resolveBrandLogo,
} from "./brand-assets.ts";

describe("brand assets", () => {
  test("a clinic's uploaded logo is used as it is", () => {
    assert.equal(
      resolveBrandLogo("/public/uploads/tenant-1/logo-hm.png"),
      "/public/uploads/tenant-1/logo-hm.png",
    );
    assert.equal(
      isCustomBrandLogo("/public/uploads/tenant-1/logo-hm.png"),
      true,
    );
  });

  test("a clinic without a logo falls back to the product mark", () => {
    for (const value of [null, undefined, "", "   "]) {
      assert.equal(resolveBrandLogo(value), DEFAULT_LOGO_URL);
      assert.equal(isCustomBrandLogo(value), false);
    }
  });

  test("the old /assets/logo.png default reads as no logo, not as a broken one", () => {
    // Nothing is shipped at that path, so anything still carrying it would
    // render an empty box on every screen that paints the brand.
    assert.equal(resolveBrandLogo("/assets/logo.png"), DEFAULT_LOGO_URL);
    assert.equal(isCustomBrandLogo("/assets/logo.png"), false);
    // The product mark itself is not "a clinic's own logo" either.
    assert.equal(isCustomBrandLogo(DEFAULT_LOGO_URL), false);
  });

  test("the favicon falls back only when the clinic has not set one", () => {
    assert.equal(
      resolveBrandFavicon("/public/uploads/tenant-1/icon.png"),
      "/public/uploads/tenant-1/icon.png",
    );
    assert.equal(resolveBrandFavicon(""), DEFAULT_FAVICON_URL);
    assert.equal(resolveBrandFavicon(null), DEFAULT_FAVICON_URL);
  });
});

describe("brandInitials", () => {
  test("takes the first two letters of a single word", () => {
    assert.equal(brandInitials("hims"), "HI");
  });

  test("takes the first letter of the first two words", () => {
    assert.equal(brandInitials("  HIMS   Care Hospital "), "HC");
  });

  test("returns nothing for an empty name", () => {
    assert.equal(brandInitials(""), "");
    assert.equal(brandInitials(undefined), "");
  });
});

test("default favicon is a public file, not an app-router icon that shadows the branded one", () => {
  const frontendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
  assert.equal(existsSync(path.join(frontendRoot, "src/app/favicon.ico")), false);
  assert.equal(existsSync(path.join(frontendRoot, "public", DEFAULT_FAVICON_URL)), true);
});
