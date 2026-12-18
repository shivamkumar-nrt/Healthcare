import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { normalizeAssetUrl } from "./asset-url.ts";

describe("normalizeAssetUrl", () => {
  test("normalizes backend asset URLs back to the public uploads path", () => {
    assert.equal(
      normalizeAssetUrl("/api/v1/assets/uploads/folder/file.png"),
      "/public/uploads/folder/file.png",
    );
    assert.equal(
      normalizeAssetUrl("https://tenant.example.com/public/uploads/doc.pdf"),
      "/public/uploads/doc.pdf",
    );
  });

  test("preserves already-public or non-upload URLs", () => {
    assert.equal(
      normalizeAssetUrl("/public/uploads/already-normalized.png"),
      "/public/uploads/already-normalized.png",
    );
    assert.equal(
      normalizeAssetUrl("https://example.com/logo.svg"),
      "https://example.com/logo.svg",
    );
  });
});
