import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

const SRC_DIR = path.resolve(import.meta.dirname, "..", "..");

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".tsx") && !entry.name.includes(".test.")
      ? [full]
      : [];
  });
}

/**
 * A centered modal built by hand (its own `fixed inset-0` overlay instead of
 * the Dialog component) must still wear the Appointment Booking header band,
 * like every Dialog and AlertDialog does through their headers.
 */
test("every hand-built centered modal uses the booking header band", () => {
  const handBuiltModal =
    /fixed inset-0[^"`]*\bjustify-center\b|fixed inset-0[^"`]*\bbg-black\/\d+[^"`]*\bitems-center\b/;
  const offenders = sourceFiles(SRC_DIR)
    .map((file) => path.relative(SRC_DIR, file).split(path.sep).join("/"))
    .filter((rel) => !rel.startsWith("components/ui/"))
    .filter((rel) => {
      const source = fs.readFileSync(path.join(SRC_DIR, rel), "utf8");
      return handBuiltModal.test(source) && !source.includes("MODAL_HEADER_BAND_CLASS");
    });

  assert.deepEqual(offenders, []);
});
