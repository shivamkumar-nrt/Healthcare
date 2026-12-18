import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/*
 * The upload box said "19 files in library" while the folder being uploaded
 * into (Root) held none: it counted every file in every folder without saying
 * so. It now names the folder and its count first, then the library total.
 */
for (const page of [
  "./AllMediaPage.tsx",
  "../../../admin/pages/media/AllMediaPage.tsx",
]) {
  test(`${page}: the upload count names the folder it is about`, () => {
    const source = readFileSync(new URL(page, import.meta.url), "utf8");
    assert.doesNotMatch(source, /in library`/);
    assert.match(source, /\$\{visibleFiles\.length\} file[\s\S]{0,80}in \$\{currentFolder\?\.name \?\? "Root"\}/);
    assert.match(source, /in all folders/);
  });
}
