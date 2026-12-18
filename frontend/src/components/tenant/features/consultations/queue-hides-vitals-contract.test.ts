import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const page = fs.readFileSync(
  path.join(import.meta.dirname, "ConsultationQueuePage.tsx"),
  "utf8",
);

// User decision 04-12-2026: Queue & Tokens shows no vitals - no "Vitals OK"
// badge and no Vitals / Edit Vitals button on any view.
test("Queue & Tokens hides vitals", () => {
  assert.match(page, /const QUEUE_SHOWS_VITALS = false;/);
  assert.match(page, /const canRecordVitals =\s*QUEUE_SHOWS_VITALS &&/);
  assert.match(
    page,
    /\{QUEUE_SHOWS_VITALS \? \(\s*<VitalsSummaryBadge vitals=\{c\.vitals\} compact \/>\s*\) : null\}/,
  );
  assert.equal((page.match(/<VitalsSummaryBadge/g) ?? []).length, 1);
});
