import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("public doctor pages force dynamic rendering to avoid stale schedule data", () => {
  const doctorsPageSource = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "..",
      "app",
      "(tenant)",
      "tenant",
      "(landing)",
      "doctors",
      "page.tsx",
    ),
    "utf8",
  );
  const doctorDetailPageSource = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "..",
      "app",
      "(tenant)",
      "tenant",
      "(landing)",
      "doctors",
      "[id]",
      "page.tsx",
    ),
    "utf8",
  );

  assert.ok(doctorsPageSource.includes('export const dynamic = "force-dynamic";'));
  assert.ok(
    doctorDetailPageSource.includes('export const dynamic = "force-dynamic";'),
  );
});
