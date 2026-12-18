import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = readFileSync(
  new URL("./BookAppointmentPage.tsx", import.meta.url),
  "utf8",
);

test("Book Another clears the note left for the doctor", () => {
  const resetAll = source.slice(
    source.indexOf("const resetAll = () => {"),
    source.indexOf("const handleDownloadInvoice"),
  );
  assert.match(resetAll, /setNotes\(""\)/);
});

test("a finished booking is not saved as a draft for the next one", () => {
  assert.match(
    source,
    /if \(step >= 9\) \{\s*sessionStorage\.removeItem\(PUBLIC_BOOKING_DRAFT_KEY\);\s*return;\s*\}\s*sessionStorage\.setItem\(/,
  );
});
