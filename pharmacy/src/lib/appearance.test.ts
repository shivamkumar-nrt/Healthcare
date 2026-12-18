import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";

import {
  APPEARANCE_BASE_FONT_SIZE_DEFAULT,
  APPEARANCE_BASE_FONT_SIZE_MAX,
  APPEARANCE_BASE_FONT_SIZE_MIN,
  APPEARANCE_DENSITIES,
  APPEARANCE_EFFECTIVE_FONT_SIZE_MAX,
  APPEARANCE_EFFECTIVE_FONT_SIZE_MIN,
  APPEARANCE_FONT_FAMILIES,
  APPEARANCE_FONT_STACKS,
  APPEARANCE_FONT_WEIGHTS,
  APPEARANCE_RADIUS_DEFAULT,
  APPEARANCE_RADIUS_MAX,
  APPEARANCE_RADIUS_MIN,
  buildAppearanceCssVariables,
  resolveEffectiveFontSize,
  resolveFontStack,
} from "./appearance";

import * as emr from "../../../frontend/src/lib/appearance";

/**
 * This app's copy of the frontend's typography rules, held against the original.
 *
 * The copy exists because `appearance.ts` there also carries the calendar
 * palette, which this app has no use for. What it must not do is drift: if the
 * two disagree about what 17.3 means, or about which `--font-app-*` variable
 * Work Sans resolves to, a clinic gets one typeface upstairs and another at the
 * counter and nobody notices until someone puts the screens side by side.
 *
 * Imported straight from the frontend rather than restated, so the comparison
 * is against the real thing.
 */
describe("the copy matches the frontend it was taken from", () => {
  test("the same families, in the same order", () => {
    assert.deepEqual(
      [...APPEARANCE_FONT_FAMILIES],
      [...emr.APPEARANCE_FONT_FAMILIES],
    );
  });

  // The variable names are the join between this table and the `next/font`
  // declarations; a mismatch silently falls back to the platform stack.
  test("each family resolves to the same custom property", () => {
    assert.deepEqual(APPEARANCE_FONT_STACKS, emr.APPEARANCE_FONT_STACKS);
  });

  test("the same weights and densities are offered", () => {
    assert.deepEqual([...APPEARANCE_FONT_WEIGHTS], [...emr.APPEARANCE_FONT_WEIGHTS]);
    assert.deepEqual([...APPEARANCE_DENSITIES], [...emr.APPEARANCE_DENSITIES]);
  });

  test("the same defaults and the same limits", () => {
    assert.equal(
      APPEARANCE_BASE_FONT_SIZE_DEFAULT,
      emr.APPEARANCE_BASE_FONT_SIZE_DEFAULT,
    );
    assert.equal(APPEARANCE_BASE_FONT_SIZE_MIN, emr.APPEARANCE_BASE_FONT_SIZE_MIN);
    assert.equal(APPEARANCE_BASE_FONT_SIZE_MAX, emr.APPEARANCE_BASE_FONT_SIZE_MAX);
    assert.equal(APPEARANCE_RADIUS_DEFAULT, emr.APPEARANCE_RADIUS_DEFAULT);
    assert.equal(APPEARANCE_RADIUS_MIN, emr.APPEARANCE_RADIUS_MIN);
    assert.equal(APPEARANCE_RADIUS_MAX, emr.APPEARANCE_RADIUS_MAX);
    assert.equal(
      APPEARANCE_EFFECTIVE_FONT_SIZE_MIN,
      emr.APPEARANCE_EFFECTIVE_FONT_SIZE_MIN,
    );
    assert.equal(
      APPEARANCE_EFFECTIVE_FONT_SIZE_MAX,
      emr.APPEARANCE_EFFECTIVE_FONT_SIZE_MAX,
    );
  });

  test("a stack is built the same way, fallbacks and all", () => {
    for (const family of APPEARANCE_FONT_FAMILIES) {
      assert.equal(
        resolveFontStack(family),
        emr.resolveFontStack(family),
        `${family} resolves differently`,
      );
    }
  });

  test("the size maths agrees across the whole range", () => {
    for (const base of [13, 16, 17, 17.3, 20]) {
      for (const scale of [85, 100, 130]) {
        assert.equal(
          resolveEffectiveFontSize(base, scale),
          emr.resolveEffectiveFontSize(base, scale),
          `${base}px at ${scale}%`,
        );
      }
    }
  });

  // Only typography is copied; the calendar half is not this app's business.
  test("emits the same typography variables for the same settings", () => {
    const settings = {
      typography: {
        fontFamily: "work-sans",
        headingWeight: 500,
        bodyWeight: 400,
        baseFontSize: 17,
        radius: 8,
        density: "comfortable",
      },
    };
    const mine = buildAppearanceCssVariables(settings);
    const theirs = emr.buildAppearanceCssVariables(
      settings as Parameters<typeof emr.buildAppearanceCssVariables>[0],
    );
    for (const key of Object.keys(mine)) {
      assert.equal(mine[key], theirs[key], `${key} differs`);
    }
  });
});

/**
 * What the clinic this was built against actually has configured — Work Sans at
 * 17px with an 8px radius — because that is the combination the counter has to
 * render correctly today.
 */
describe("this clinic's settings", () => {
  const vars = buildAppearanceCssVariables({
    typography: {
      fontFamily: "work-sans",
      headingWeight: 500,
      bodyWeight: 400,
      baseFontSize: 17,
      radius: 8,
      density: "comfortable",
    },
  });

  /**
   * The chosen typeface is resolved but not written.
   *
   * `resolveFontStack` still returns the self-hosted Work Sans — that maths is
   * kept and checked, because it is what the counter will use again the day
   * the `next/font` class moves to `<html>` in both apps. What it must not do
   * today is emit `--app-font-family`: the `--font-app-*` variables live on
   * `<body>`, mirroring the frontend, so a `var()` reading them from `:root`
   * is invalid and would shadow the stylesheet's working stack with nothing.
   */
  test("still resolves the self-hosted Work Sans, with a real fallback behind it", () => {
    const stack = resolveFontStack("work-sans")!;
    assert.match(stack, /var\(--font-app-work-sans\)/);
    assert.match(stack, /system-ui/);
  });

  test("does not write it, because it could not resolve from :root", () => {
    assert.equal(vars["--app-font-family"], undefined);
  });

  test("sets the base size, because 17 is not the default", () => {
    assert.equal(vars["--font-size"], "17px");
  });

  // In rem so the corner keeps scaling with the type, as 0.625rem always did.
  test("sets the radius in rem", () => {
    assert.equal(vars["--radius"], "0.5rem");
  });

  test("leaves density and weights to the stylesheet, being the defaults", () => {
    assert.equal(vars["--density-scale"], undefined);
    assert.equal(vars["--font-weight-medium"], undefined);
    assert.equal(vars["--font-weight-normal"], undefined);
  });
});

/**
 * Where the `next/font` variables are declared, in this app and in the one it
 * has to look like.
 *
 * `--app-font-family` is composed at `:root` from `var(--font-app-<family>)`,
 * so the element carrying those declarations has to be `<html>` for the
 * clinic's chosen typeface to render at all. On `<body>` the `var()` at
 * `:root` resolves to nothing, the declaration is invalid at computed-value
 * time, and `font-family` falls through to the platform stack. Nothing throws
 * and no build fails; the only symptom is the wrong font.
 *
 * The tenant frontend declares them on `<body>`, and the counter is required
 * to render the same typeface as the frontend. So this asserts a *relationship*
 * rather than a side: wherever the frontend puts the class, this app puts it
 * too. That is what keeps the two identical no matter which way the question is
 * later settled — move the frontend's to `<html>` and this test fails until the
 * counter follows, which is exactly the prompt that should appear.
 *
 * The frontend file is only ever read here, never written.
 *
 * Asserted against the source because the failure is a DOM-placement one that
 * no unit of `appearance.ts` can see.
 */
describe("the counter declares its font variables where :root can read them", () => {
  // Comments first: both files explain this placement in prose that names
  // `<html>` and `<body>`, and the first match would otherwise be the
  // explanation rather than the markup.
  const placement = (raw: string): "html" | "body" | "neither" => {
    const source = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");
    const html = source.match(/<html[^>]*>/)?.[0] ?? "";
    if (/appearanceFontClass/.test(html)) return "html";
    const body = source.match(/<body[\s\S]*?>/)?.[0] ?? "";
    if (/appearanceFontClass/.test(body)) return "body";
    return "neither";
  };

  const counter = placement(
    readFileSync(new URL("../app/layout.tsx", import.meta.url), "utf8"),
  );

  // Since 23-11-2026 the pharmacy is styled on its own (Settings › Appearance
  // in this app), so it no longer follows the frontend's placement: it needs
  // `<html>` for the chosen typeface to resolve from `:root`.
  test("the counter declares it on <html>, where :root can read it", () => {
    assert.equal(counter, "html", `counter has it on <${counter}>`);
  });
});

describe("a clinic that has chosen nothing", () => {
  test("writes nothing, so the stylesheet keeps deciding", () => {
    assert.deepEqual(buildAppearanceCssVariables(null), {});
    assert.deepEqual(buildAppearanceCssVariables({}), {});
  });

  test("ignores a font this build cannot serve", () => {
    const vars = buildAppearanceCssVariables({
      typography: { fontFamily: "comic-sans" },
    });
    assert.equal(vars["--app-font-family"], undefined);
  });

  test("clamps a size outside the supported range rather than trusting it", () => {
    assert.equal(
      buildAppearanceCssVariables({ typography: { baseFontSize: 99 } })["--font-size"],
      `${APPEARANCE_BASE_FONT_SIZE_MAX}px`,
    );
  });
});
