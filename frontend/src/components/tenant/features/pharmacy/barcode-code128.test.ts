import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  CODE128_QUIET_ZONE,
  code128Checksum,
  code128Path,
  encodeCode128B,
  isEncodableCode128B,
} from "./barcode-code128";

/**
 * A wrong barcode fails silently — the bars look like bars, the label prints,
 * and nothing beeps at the shelf. So the table itself is checked against the
 * symbology's own invariants, not only the encoder against a happy path.
 */
describe("the Code 128 pattern table", () => {
  // Every symbol Code 128 B can express, so the checks below touch the whole
  // table rather than the handful of entries a shelf code happens to use.
  const everySymbol = String.fromCharCode(
    ...Array.from({ length: 95 }, (_, index) => index + 32),
  );

  it("encodes the whole printable ASCII range", () => {
    assert.equal(isEncodableCode128B(everySymbol), true);
    assert.doesNotThrow(() => encodeCode128B(everySymbol));
  });

  it("gives every symbol eleven modules, and the stop pattern thirteen", () => {
    const widths = encodeCode128B("A");
    const sum = (from: number, to?: number) =>
      widths.slice(from, to).reduce((a, b) => a + b, 0);

    assert.equal(sum(0, 6), 11); // start B
    assert.equal(sum(6, 12), 11); // the character
    assert.equal(sum(12, 18), 11); // the check symbol
    assert.equal(sum(18), 13); // stop
  });

  it("keeps the even bar parity that makes the symbology self-checking", () => {
    const widths = encodeCode128B(everySymbol);
    // Everything but the stop pattern, which is the one seven-element symbol.
    for (let offset = 0; offset + 6 <= widths.length - 7; offset += 6) {
      const bars = widths[offset] + widths[offset + 2] + widths[offset + 4];
      assert.equal(bars % 2, 0, `symbol at ${offset} has odd bar modules`);
    }
  });
});

describe("code128Checksum", () => {
  /**
   * Worked by hand: start B is 104, `A` is value 33 weighted at position one,
   * so (104 + 33) mod 103 = 34.
   */
  it("weights by position with the start symbol counted once", () => {
    assert.equal(code128Checksum([104, 33]), 34);
  });

  it("wraps at 103 rather than growing", () => {
    const checksum = code128Checksum([104, 99, 99, 99]);
    assert.equal(checksum, (104 + 99 + 198 + 297) % 103);
    assert.ok(checksum < 103);
  });
});

describe("encodeCode128B", () => {
  it("encodes a single character to the worked-out symbol sequence", () => {
    // 104 start B, 33 for `A`, 34 for the check symbol, 106 stop.
    assert.deepEqual(
      encodeCode128B("A"),
      [
        2, 1, 1, 2, 1, 4, // start B
        1, 1, 1, 3, 2, 3, // A
        1, 3, 1, 1, 2, 3, // check symbol 34
        2, 3, 3, 1, 1, 1, 2, // stop
      ],
    );
  });

  it("encodes a real shelf code", () => {
    const widths = encodeCode128B("DW1-R3-S2");
    // Start, nine characters and the check symbol at eleven modules each,
    // plus the stop's thirteen.
    assert.equal(
      widths.reduce((a, b) => a + b, 0),
      11 * 11 + 13,
    );
  });

  it("refuses a character it cannot encode rather than dropping it", () => {
    // An en dash pasted in from a document. Silently skipping it would print a
    // barcode that scans cleanly to the wrong shelf.
    assert.throws(() => encodeCode128B("DW1–R3"), /printable ASCII/);
    assert.equal(isEncodableCode128B("DW1–R3"), false);
  });

  it("refuses an empty value", () => {
    assert.equal(isEncodableCode128B(""), false);
  });
});

describe("code128Path", () => {
  it("draws only the bars, leaving the spaces empty", () => {
    const { path, moduleWidth } = code128Path("A", 40);
    // Three bars in each of the four symbols, plus the stop's fourth.
    assert.equal((path.match(/M/g) ?? []).length, 13);
    assert.equal(moduleWidth, 11 * 3 + 13);
  });

  it("advances the cursor across spaces so bars land in the right place", () => {
    const { path } = code128Path("A", 10);
    // Start B is 2,1,1,… so its second bar begins three modules in.
    assert.ok(path.includes("M3 0h1"));
  });

  it("scales height without touching the module widths", () => {
    const short = code128Path("A", 10);
    const tall = code128Path("A", 90);
    assert.equal(short.moduleWidth, tall.moduleWidth);
    assert.ok(tall.path.includes("v90"));
  });

  it("keeps a quiet zone wide enough for a scanner to find the edge", () => {
    assert.ok(CODE128_QUIET_ZONE >= 10);
  });
});
