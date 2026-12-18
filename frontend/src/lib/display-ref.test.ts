import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { displayRef, isUuid, joinRefs, stripInternalRefs } from "./display-ref";

const UUID = "01a19bd1-d73b-7054-9d8c-a61cd980cb10";

test("isUuid spots database ids in any case", () => {
  assert.equal(isUuid(UUID), true);
  assert.equal(isUuid(UUID.toUpperCase()), true);
  assert.equal(isUuid("LAB-XML-007"), false);
  assert.equal(isUuid("001033"), false);
  assert.equal(isUuid(""), false);
  assert.equal(isUuid(null), false);
});

test("displayRef keeps readable codes and hides uuids", () => {
  assert.equal(displayRef("INV-20261031-0008"), "INV-20261031-0008");
  assert.equal(displayRef(UUID), null);
  assert.equal(displayRef(undefined), null);
  assert.equal(displayRef("  "), null);
  assert.equal(displayRef(42), "42");
});

test("displayRef picks the first readable candidate", () => {
  assert.equal(displayRef(null, UUID, "P-001"), "P-001");
  assert.equal(displayRef("001033", UUID), "001033");
  assert.equal(displayRef(undefined, UUID), null);
});

test("joinRefs drops hidden ids and their separators", () => {
  assert.equal(joinRefs(["Room Type", UUID]), "Room Type");
  assert.equal(joinRefs(["PR-1", UUID]), "PR-1");
  assert.equal(joinRefs(["ADMIN", "Dermatology"]), "ADMIN · Dermatology");
  assert.equal(joinRefs([UUID, null]), "");
});

test("stripInternalRefs removes source tags and bare uuids from free text", () => {
  assert.equal(
    stripInternalRefs(`[source:procedure:${UUID}] Procedure fee`),
    "Procedure fee",
  );
  assert.equal(
    stripInternalRefs("[source:lab_order:LAB-XML-007] Lab Order"),
    "Lab Order",
  );
  assert.equal(stripInternalRefs(`Linked to ${UUID} today`), "Linked to today");
  assert.equal(stripInternalRefs(null), "");
});

/**
 * Every id printed as page text goes through displayRef / joinRefs, so a
 * database uuid can never reach the screen. Attribute values (keys, hrefs,
 * handlers) are not text and are not checked.
 */
test("no component prints a raw id field as text", () => {
  const SRC_DIR = path.resolve(import.meta.dirname, "..");
  const printedId =
    /(^|[^=\w])\{(?:[a-zA-Z_][\w.?!]*\.)?(?:id|[a-zA-Z]*Id)\}/;
  const files = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return files(full);
      return entry.name.endsWith(".tsx") && !entry.name.includes(".test.")
        ? [full]
        : [];
    });

  const offenders: string[] = [];
  for (const file of files(SRC_DIR)) {
    // chart.tsx writes CSS (`[data-chart=${id}]`), not page text.
    if (file.endsWith(path.join("ui", "chart.tsx"))) continue;
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, index) => {
      if (line.includes("`") || /\bkey=|column\.id/.test(line)) return;
      if (printedId.test(line)) {
        offenders.push(
          `${path.relative(SRC_DIR, file).split(path.sep).join("/")}:${index + 1}`,
        );
      }
    });
  }

  assert.deepEqual(offenders, []);
});
