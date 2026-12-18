import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(
  new URL("./TenantFrontendLayout.tsx", import.meta.url),
  "utf8",
);

test("the public header keeps the menu button until the full nav fits", () => {
  // From 768px the full nav and all three buttons came on, but they only fit
  // from about 1000px: the logo text ran into Home and Book Appointment went
  // off the screen.
  assert.equal((source.match(/hidden lg:flex items-center gap-1"/g) ?? []).length, 1);
  assert.equal((source.match(/hidden lg:flex items-center gap-2"/g) ?? []).length, 1);
  assert.match(source, /className="lg:hidden p-2 text-gray-700/);
  assert.match(source, /<div className="lg:hidden border-t border-gray-200/);
  assert.doesNotMatch(source, /md:hidden/);
});
