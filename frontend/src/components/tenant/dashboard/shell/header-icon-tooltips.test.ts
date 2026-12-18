import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/**
 * "Tool tip not showing" on the header icons (search, bookmarks, patients,
 * notifications, chat, …). Only the sidebar and layout toggles had one; the rest
 * were bare icons with a screen-reader name, or a native `title` that takes
 * seconds to appear. Every icon in the header now carries the same tooltip.
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "TenantDashboardLayout.tsx"),
  "utf8",
);

test("every header icon is wrapped in the header tooltip", () => {
  for (const label of [
    '"Search"',
    '"Bookmarks"',
    '"Patients"',
    '"Live chat support"',
    '"Account"',
  ]) {
    assert.ok(source.includes(`<HeaderTooltip label=${label}>`), label);
  }
  assert.match(source, /<HeaderTooltip\s+label=\{\s*unreadNotificationCount > 0/);
});

test("the slow native titles are gone, and the icons keep an accessible name", () => {
  assert.ok(!source.includes('title="Live Chat Support"'));
  assert.ok(!source.includes('title="Open Pharmacy POS"'));
  assert.ok(source.includes('aria-label="Live chat support"'));
  // The Pharmacy POS icon was taken out of the header on 16-10-2026.
  assert.ok(!source.includes('aria-label="Open Pharmacy POS"'));
  assert.ok(source.includes('aria-label="Account menu"'));
});
