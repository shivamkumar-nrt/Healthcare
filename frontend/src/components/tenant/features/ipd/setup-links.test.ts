import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { forBranch, IPD_SETUP_LINKS, setupFallbackText } from "./setup-links.ts";

const TENANT_PAGES = path.join(process.cwd(), "src", "app", "(tenant)", "tenant", "(dashboard)");

test("every IPD setup link opens a page that exists", () => {
  for (const [key, link] of Object.entries(IPD_SETUP_LINKS)) {
    const page = path.join(TENANT_PAGES, ...link.path.split("/").filter(Boolean), "page.tsx");
    assert.ok(fs.existsSync(page), `${key}: no page at ${link.path}`);
  }
});

test("someone who cannot open the setup screen is told where it is", () => {
  assert.equal(
    setupFallbackText(IPD_SETUP_LINKS.pharmacies),
    "Ask an administrator to add it under Pharmacy → Pharmacies.",
  );
});

test("the notice names the selected branch when there is one", () => {
  assert.equal(forBranch("Chirayu-1"), "for Chirayu-1");
  assert.equal(forBranch("  "), "for this branch");
  assert.equal(forBranch(null), "for this branch");
});
