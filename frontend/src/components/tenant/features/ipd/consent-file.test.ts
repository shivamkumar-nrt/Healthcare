import assert from "node:assert/strict";
import test from "node:test";

import { CONSENT_MAX_BYTES, consentFileProblem, formatFileSize } from "./consent-file";

const file = (over: Partial<{ name: string; type: string; size: number }> = {}) => ({
  name: "consent.pdf",
  type: "application/pdf",
  size: 200_000,
  ...over,
});

test("PDF, JPEG and PNG scans are accepted", () => {
  for (const type of ["application/pdf", "image/jpeg", "image/png", "IMAGE/PNG"]) {
    assert.equal(consentFileProblem(file({ type })), null, type);
  }
});

test("other types are refused with a plain message", () => {
  for (const type of ["text/html", "image/svg+xml", "application/zip", ""]) {
    assert.equal(consentFileProblem(file({ type })), "Upload a PDF, JPEG or PNG file.", type);
  }
});

test("an empty file and one over 8 MB are refused", () => {
  assert.equal(consentFileProblem(file({ size: 0 })), "This file is empty.");
  assert.match(consentFileProblem(file({ size: CONSENT_MAX_BYTES + 1 })) ?? "", /limit is 8 MB/);
  assert.equal(consentFileProblem(file({ size: CONSENT_MAX_BYTES })), null);
});

test("file sizes read naturally", () => {
  assert.equal(formatFileSize(512), "512 B");
  assert.equal(formatFileSize(204_800), "200 KB");
  assert.equal(formatFileSize(3 * 1024 * 1024), "3.0 MB");
});
