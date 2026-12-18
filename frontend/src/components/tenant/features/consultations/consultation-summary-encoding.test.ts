import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The consultation summary prints what a patient is handed, so its characters
 * have to survive the trip to the browser.
 *
 * Reported from the deployed site: the time range read `11:40 AM â€" 11:45 AM`
 * and the fee `â‚¹0`. That pattern — `â` followed by punctuation — is UTF-8
 * bytes being read back as Windows-1252, and it is always the same two things
 * underneath: a multi-byte character written into the source as a raw byte, and
 * something between the repository and the browser that did not keep it.
 *
 * The source is not where it broke. The same page, the same consultation and
 * the same database render correctly from a local build, and the deployed
 * server sends `charset=utf-8` on both the document and its scripts. So the
 * corruption is in the artifact that was built and shipped, which this file
 * cannot reach.
 *
 * What it can do is remove the thing that has to survive. A character written
 * as `\u2014` is six ASCII bytes that mean the same in every encoding
 * anything in the chain might guess, and money is formatted by
 * `Intl.NumberFormat`, which builds the symbol in the browser rather than
 * carrying it from here. Neither can arrive as `â€"`, whatever the pipeline
 * does.
 *
 * This checks the page's own source, not the build, because the build is not
 * the thing being defended — the property is "this file ships no raw non-ASCII
 * for anyone to mangle".
 */

const dir = import.meta.dirname;
const SOURCE = fs.readFileSync(
  path.join(dir, "ConsultationSummaryPage.tsx"),
  "utf8",
);

/**
 * Comment lines are excluded, and only comment lines.
 *
 * They are stripped before anything is bundled, so the box-drawing rules that
 * separate this file's sections cannot reach a browser and are not worth
 * making unreadable. Everything else counts, including JSX text, because that
 * is rendered verbatim.
 */
function codeLines(source: string): { line: number; text: string }[] {
  return source
    .split("\n")
    .map((text, index) => ({ line: index + 1, text }))
    .filter(({ text }) => {
      const trimmed = text.trim();
      return (
        !trimmed.startsWith("*") &&
        !trimmed.startsWith("//") &&
        !trimmed.startsWith("/*") &&
        !trimmed.startsWith("{/*")
      );
    });
}

describe("the consultation summary ships no character that can be mangled", () => {
  test("every non-ASCII character in code is written as an escape", () => {
    const offenders = codeLines(SOURCE)
      .flatMap(({ line, text }) =>
        [...text]
          .filter((character) => character.charCodeAt(0) > 127)
          .map(
            (character) =>
              `line ${line}: U+${character
                .charCodeAt(0)
                .toString(16)
                .padStart(4, "0")
                .toUpperCase()}`,
          ),
      );

    assert.deepEqual(
      offenders,
      [],
      `write these as \\uXXXX escapes so no encoding step can change them:\n${offenders.join("\n")}`,
    );
  });

  test("the fee is formatted, not written with a currency sign", () => {
    /*
     * The rupee was typed into the markup beside `toLocaleString("en-IN")`,
     * which was wrong twice: a clinic billing in dollars saw its fee under a
     * rupee sign, and the sign itself was a raw byte in the bundle. The shared
     * formatter fixes both — `Intl` knows the symbol for the currency it is
     * given, and produces it in the browser.
     */
    assert.match(SOURCE, /formatCurrencyAmount\(consultation\.fee, currency\)/);
    assert.doesNotMatch(SOURCE, /consultation\.fee\.toLocaleString/);
  });

  test("the escapes that replaced the reported characters are still there", () => {
    /*
     * The two the report actually circled, named so a rewrite of this page
     * cannot quietly drop them back to raw bytes. Checked against code lines
     * only: the box-drawing rules that head this file's sections are comments,
     * they never reach a browser, and making them unreadable buys nothing.
     */
    const code = codeLines(SOURCE)
      .map(({ text }) => text)
      .join("\\n");

    assert.ok(
      code.includes(String.raw`\u2014`),
      "the em dash in the time range should be written as an escape",
    );
    assert.equal(
      code.includes("\u2014"),
      false,
      "an em dash is still in the code as a raw character",
    );
    assert.equal(
      code.includes("\u20b9"),
      false,
      "a rupee sign is still in the code as a raw character",
    );
  });
});
