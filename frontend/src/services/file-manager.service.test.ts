import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const source = fs.readFileSync(
  path.join(import.meta.dirname, "file-manager.service.ts"),
  "utf8",
);

describe("fileManagerService.uploadFile", () => {
  test("supports an optional CMS upload purpose", () => {
    assert.match(source, /purpose\?: 'cms'/);
    assert.match(source, /formData\.append\('purpose', options\.purpose\)/);
  });

  test("keeps upload purpose optional for default media uploads", () => {
    assert.match(source, /if \(options\.purpose\) \{/);
  });

  test("maps generic server upload failures to an actionable message", () => {
    assert.match(
      source,
      /server could not save the file\. Please check storage configuration and try again/,
    );
    assert.doesNotMatch(
      source,
      /return 'Server error while uploading\. Please try again\.'/,
    );
  });
});
