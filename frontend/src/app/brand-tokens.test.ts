import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  ACCENT_COLOR_PRESETS,
  BRAND_FALLBACK,
  PRIMARY_COLOR_PRESETS,
  SECONDARY_COLOR_PRESETS,
} from "../lib/brand-colors.ts";

/** The teal primary that was the default before the Render-style iris palette. */
const PREVIOUS_DEFAULT_PRIMARY = "#2596be";

const globalsCss = fs.readFileSync(
  path.join(import.meta.dirname, "globals.css"),
  "utf8",
);

/**
 * The brand palette is chosen in Settings › Branding and reaches the app as
 * three CSS variables. These tests are the guard against it drifting back into
 * compiled-in hex — the failure mode is silent, because a hardcoded colour
 * looks right until a tenant picks a different one.
 */
describe("brand tokens stay settings-driven", () => {
  test("globals.css declares each brand colour exactly once, as a fallback", () => {
    for (const [name, value] of [
      ["--brand-primary", BRAND_FALLBACK.primary],
      ["--brand-primary-hover", BRAND_FALLBACK.primaryHover],
      ["--brand-secondary", BRAND_FALLBACK.secondary],
      ["--brand-accent", BRAND_FALLBACK.accent],
    ] as const) {
      const declarations = globalsCss.match(
        new RegExp(`${name}:\\s*${value};`, "g"),
      );
      assert.equal(
        declarations?.length,
        1,
        `${name} should be declared once with ${value}`,
      );
    }
  });

  test("no journey token restates a brand hex", () => {
    // Every `--journey-*` value must be derived — a raw brand hex there would
    // stop following the tenant's choice.
    const journeyLines = globalsCss
      .split("\n")
      .filter((line) => line.trim().startsWith("--journey-"));

    assert.ok(journeyLines.length > 0, "expected journey tokens to exist");

    for (const line of journeyLines) {
      for (const brandHex of [
        BRAND_FALLBACK.primary,
        BRAND_FALLBACK.primaryHover,
        BRAND_FALLBACK.secondary,
        BRAND_FALLBACK.accent,
      ]) {
        assert.ok(
          !line.toLowerCase().includes(brandHex.toLowerCase()),
          `journey token restates a brand hex: ${line.trim()}`,
        );
      }
    }
  });

  test("the gold accent is derived from the configurable accent colour", () => {
    assert.match(globalsCss, /--gold:\s*var\(--brand-accent\)/);
  });

  test("brand colours are exposed to Tailwind as theme colours", () => {
    for (const token of [
      "--color-brand-primary",
      "--color-brand-secondary",
      "--color-brand-accent",
    ]) {
      assert.ok(
        globalsCss.includes(token),
        `${token} should be registered in @theme inline`,
      );
    }
  });
});

describe("colour presets", () => {
  test("the previous default primary stays one tap away", () => {
    const previous = PRIMARY_COLOR_PRESETS.find(
      (preset) =>
        preset.color.toLowerCase() === PREVIOUS_DEFAULT_PRIMARY.toLowerCase(),
    );
    assert.ok(
      previous,
      "the pre-rebrand primary must remain selectable so a clinic can go back to it",
    );
    assert.match(previous.name, /previous default/i);
  });

  test("the current default leads each preset list", () => {
    assert.equal(PRIMARY_COLOR_PRESETS[0].color, BRAND_FALLBACK.primary);
    assert.equal(SECONDARY_COLOR_PRESETS[0].color, BRAND_FALLBACK.secondary);
    assert.equal(ACCENT_COLOR_PRESETS[0].color, BRAND_FALLBACK.accent);
  });

  test("no preset list repeats a colour", () => {
    for (const presets of [
      PRIMARY_COLOR_PRESETS,
      SECONDARY_COLOR_PRESETS,
      ACCENT_COLOR_PRESETS,
    ]) {
      const colours = presets.map((preset) => preset.color.toLowerCase());
      assert.equal(new Set(colours).size, colours.length);
    }
  });

  test("both branding screens read the shared preset list", () => {
    const screens = [
      path.join(
        import.meta.dirname,
        "..",
        "components",
        "tenant",
        "features",
        "settings",
        "TenantGeneralSettings.tsx",
      ),
      path.join(
        import.meta.dirname,
        "..",
        "components",
        "admin",
        "pages",
        "settings",
        "BrandingSettings.tsx",
      ),
    ];

    for (const screen of screens) {
      const source = fs.readFileSync(screen, "utf8");
      assert.ok(
        source.includes("PRIMARY_COLOR_PRESETS"),
        `${path.basename(screen)} should use the shared preset list, not its own`,
      );
      assert.ok(
        !source.includes(`"${PREVIOUS_DEFAULT_PRIMARY}"`),
        `${path.basename(screen)} should not restate the preset colours inline`,
      );
    }
  });
});

describe("no component compiles in a brand colour", () => {
  const sourceRoot = path.join(import.meta.dirname, "..", "components");

  function collect(dir: string, found: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        collect(full, found);
      } else if (/\.(ts|tsx)$/.test(entry.name) && !entry.name.includes(".test.")) {
        found.push(full);
      }
    }
    return found;
  }

  test("no Tailwind arbitrary class hardcodes a brand hex", () => {
    const offenders: string[] = [];
    const brandHexes = [
      BRAND_FALLBACK.primary,
      BRAND_FALLBACK.primaryHover,
      BRAND_FALLBACK.secondary,
    ].map((hex) => hex.toLowerCase());

    for (const file of collect(sourceRoot)) {
      const text = fs.readFileSync(file, "utf8").toLowerCase();
      for (const hex of brandHexes) {
        if (text.includes(`[${hex}]`)) {
          offenders.push(`${path.relative(sourceRoot, file)} → [${hex}]`);
        }
      }
    }

    assert.deepEqual(
      offenders,
      [],
      "use bg-[var(--brand-primary)] instead of a literal brand hex",
    );
  });
});
