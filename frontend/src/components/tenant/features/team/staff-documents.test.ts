import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  acceptForKind,
  checkDocumentFile,
  formatFileSize,
} from "./staff-documents.helpers.ts";

const MB = 1024 * 1024;

describe("staff document files", () => {
  test("the photograph and signature take images only", () => {
    assert.ok(!acceptForKind("profile_photograph").includes("pdf"));
    assert.ok(acceptForKind("council_certificate").includes("application/pdf"));
    assert.equal(
      checkDocumentFile("profile_photograph", {
        type: "application/pdf",
        size: 10,
      }),
      "Upload a JPG, PNG or WebP image.",
    );
  });

  test("refuses other types, empty files and oversize files", () => {
    assert.equal(
      checkDocumentFile("degree_certificate", { type: "text/plain", size: 10 }),
      "Upload a PDF, JPG, PNG or WebP file.",
    );
    assert.equal(
      checkDocumentFile("degree_certificate", {
        type: "application/pdf",
        size: 0,
      }),
      "The file is empty.",
    );
    assert.equal(
      checkDocumentFile("profile_photograph", {
        type: "image/png",
        size: 6 * MB,
      }),
      "The file is too large. The limit is 5 MB.",
    );
    assert.equal(
      checkDocumentFile("council_certificate", {
        type: "application/pdf",
        size: 6 * MB,
      }),
      null,
    );
  });

  test("formats sizes for the file list", () => {
    assert.equal(formatFileSize(512), "512 B");
    assert.equal(formatFileSize(2048), "2 KB");
    assert.equal(formatFileSize(3 * MB), "3.0 MB");
  });
});
