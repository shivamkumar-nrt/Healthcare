import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * Refreshing a Lab page (or any module's) sent users without Dashboard access
 * to OPD: the "module not allowed" redirect judged the placeholder module the
 * shell starts on, before the URL had been read and before access resolved.
 */
const source = fs.readFileSync(
  path.join(import.meta.dirname, "TenantDashboardLayout.tsx"),
  "utf8",
);

test("the module state starts from the URL, not the manifest's first module", () => {
  assert.match(source, /useState<string \| null>\(\s*\(\) => moduleIdOfPath\(pathname\) \|\| null,?\s*\)/);
});

test("the not-allowed redirect judges the URL's module, once access has resolved", () => {
  const start = source.indexOf("Redirect to the first permitted module");
  assert.ok(start > 0);
  const effect = source.slice(start, start + 2200);
  assert.match(effect, /isAccessContextResolving \|\|/);
  assert.match(effect, /const urlModuleId =/);
  assert.match(effect, /\(m\) => m\.id === urlModuleId/);
  assert.doesNotMatch(effect, /m\.id === activeModule\.id/);
});
