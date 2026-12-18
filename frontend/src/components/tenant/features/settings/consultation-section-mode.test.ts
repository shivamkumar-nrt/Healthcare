import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  sectionModeOf,
  sectionStateForMode,
} from "./consultation-section-mode";

/**
 * Consultation Layout (17-11-2026): "Enabled" and "Default open" are merged
 * into one Hidden / Collapsed / Open control, saved as the same two flags.
 */

describe("sectionModeOf", () => {
  test("reads the two flags as one state", () => {
    assert.equal(sectionModeOf({ enabled: true, defaultOpen: true }), "open");
    assert.equal(
      sectionModeOf({ enabled: true, defaultOpen: false }),
      "collapsed",
    );
    assert.equal(sectionModeOf({ enabled: false, defaultOpen: true }), "hidden");
    assert.equal(
      sectionModeOf({ enabled: false, defaultOpen: false }),
      "hidden",
    );
  });
});

describe("sectionStateForMode", () => {
  const previous = { enabled: true, defaultOpen: false };

  test("open and collapsed show the section", () => {
    assert.deepEqual(sectionStateForMode("open", previous), {
      enabled: true,
      defaultOpen: true,
    });
    assert.deepEqual(
      sectionStateForMode("collapsed", { enabled: false, defaultOpen: true }),
      { enabled: true, defaultOpen: false },
    );
  });

  test("hidden keeps whether it opened, for when it is shown again", () => {
    assert.deepEqual(sectionStateForMode("hidden", previous), {
      enabled: false,
      defaultOpen: false,
    });
    assert.deepEqual(
      sectionStateForMode("hidden", { enabled: true, defaultOpen: true }),
      { enabled: false, defaultOpen: true },
    );
  });
});

describe("the settings page draws one control per section", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "ConsultationLayoutSettings.tsx"),
    "utf8",
  );

  test("no Enabled / Default open switches are left", () => {
    // The only switch left is Print (17-11-2026).
    assert.equal(source.match(/<Switch/g)?.length ?? 0, 1);
    assert.match(source, /aria-label=\{`Print \$\{label\}`\}/);
    assert.doesNotMatch(source, />Default open</);
  });

  test("a radio group of Hidden / Collapsed / Open sets both flags", () => {
    assert.match(source, /role="radiogroup"/);
    assert.match(source, /CONSULTATION_SECTION_MODE_OPTIONS\.map\(/);
    assert.match(source, /sectionStateForMode\(mode,/);
  });
});

/**
 * 17-11-2026: each section says whether it prints, and each print design shows
 * a preview of a sample consultation that opens full screen.
 */
describe("the settings page sets what prints and previews each design", () => {
  const source = fs.readFileSync(
    path.join(import.meta.dirname, "ConsultationLayoutSettings.tsx"),
    "utf8",
  );

  test("the print switch saves showInPrint, only on sections that print", () => {
    assert.match(source, /showInPrint: z\.boolean\(\)/);
    assert.match(source, /showInPrint: state\?\.showInPrint \?\? true/);
    assert.match(
      source,
      /setValue\(`sections\.\$\{sectionId\}\.showInPrint`, checked/,
    );
    assert.match(source, /CONSULTATION_PRINTABLE_SECTION_IDS\.includes\(/);
    assert.match(source, /Not printed/);
  });

  test("each design card has a preview that opens full screen", () => {
    assert.match(source, /<PrintDesignThumbnail/);
    assert.match(source, /onOpen=\{\(\) => setFullPreview\(option\.value\)\}/);
    assert.match(source, /<PrintDesignFullPreview/);
    // The preview follows the print switches.
    assert.match(source, /hidden: unprinted/);
  });
});
