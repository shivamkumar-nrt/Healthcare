import assert from "node:assert/strict";
import test, { describe } from "node:test";

import {
  CANVAS,
  bestForeground,
  brandCssVariables,
  contrastRatio,
  hoverShade,
  readableOn,
} from "./brandTheme";

/**
 * The colour maths the counter's legibility rests on.
 *
 * A brand colour is arbitrary tenant input, so none of this can be checked by
 * eye against one palette. The clinic this was built against picked `#2596be`,
 * which fails WCAG AA twice over — as text on white and as white-on-fill — and
 * is used below as the case that must not regress.
 */

const AA = 4.5;
const TENANT_BLUE = "#2596be";
const DEFAULT_PLUM = "#915287";

describe("contrast ratio", () => {
  test("agrees with the WCAG reference values", () => {
    // Both extremes are fixed points of the formula, so a broken luminance
    // curve shows up here before it shows up anywhere subtle.
    assert.equal(Number(contrastRatio("#000000", "#ffffff").toFixed(2)), 21);
    assert.equal(contrastRatio("#ffffff", "#ffffff"), 1);
  });

  test("is symmetric", () => {
    assert.equal(
      contrastRatio(TENANT_BLUE, "#ffffff"),
      contrastRatio("#ffffff", TENANT_BLUE),
    );
  });

  test("reads a malformed colour as no contrast rather than throwing", () => {
    // Branding is server data; a bad value must not take the terminal down.
    assert.equal(contrastRatio("not-a-colour", "#ffffff"), 1);
  });
});

describe("making a brand colour readable", () => {
  test("leaves a colour that already passes exactly as the clinic chose it", () => {
    assert.equal(readableOn(DEFAULT_PLUM, CANVAS.light), DEFAULT_PLUM);
  });

  test("darkens a light brand colour until it passes on white", () => {
    assert.ok(contrastRatio(TENANT_BLUE, CANVAS.light) < AA);
    const fixed = readableOn(TENANT_BLUE, CANVAS.light);
    assert.notEqual(fixed, TENANT_BLUE);
    assert.ok(
      contrastRatio(fixed, CANVAS.light) >= AA,
      `${fixed} still reads ${contrastRatio(fixed, CANVAS.light).toFixed(2)}:1`,
    );
  });

  test("lightens a dark brand colour until it passes on the dark canvas", () => {
    const deep = "#2b1d2a";
    assert.ok(contrastRatio(deep, CANVAS.dark) < AA);
    const fixed = readableOn(deep, CANVAS.dark);
    assert.ok(contrastRatio(fixed, CANVAS.dark) >= AA);
  });

  // The point is a readable version of *their* colour, not a black label.
  test("moves as little as it can get away with", () => {
    const fixed = readableOn(TENANT_BLUE, CANVAS.light);
    const ratio = contrastRatio(fixed, CANVAS.light);
    assert.ok(ratio >= AA);
    assert.ok(ratio < 8, `overshot to ${ratio.toFixed(2)}:1 — hue is lost`);
  });

  test("gives up on a colour it cannot parse instead of inventing one", () => {
    assert.equal(readableOn("rgb(1,2,3)", CANVAS.light), "rgb(1,2,3)");
  });
});

describe("the label on a filled button", () => {
  // The frontend hardcodes white here, which is right for its own plum and
  // wrong for a lighter brand — this clinic's blue reads 3.40:1 under white.
  test("picks black where white would fail", () => {
    assert.ok(contrastRatio("#ffffff", TENANT_BLUE) < AA);
    const fg = bestForeground(TENANT_BLUE);
    assert.ok(
      contrastRatio(fg, TENANT_BLUE) > contrastRatio("#ffffff", TENANT_BLUE),
    );
  });

  test("keeps white on a dark brand colour", () => {
    assert.equal(bestForeground(DEFAULT_PLUM), "#ffffff");
  });
});

describe("the hover shade", () => {
  // Matching the frontend matters more than improving on it: the same brand
  // colour must darken the same way in both apps.
  test("shifts every channel by the frontend's flat amount", () => {
    assert.equal(hoverShade("#915287"), "#7d3e73");
  });

  test("clamps instead of wrapping at the bottom of the range", () => {
    assert.equal(hoverShade("#050505"), "#000000");
  });
});

describe("the variables written onto the document", () => {
  const vars = brandCssVariables(
    {
      primaryColor: TENANT_BLUE,
      secondaryColor: "#57668d",
      accentColor: "#c9a24b",
    },
    "light",
  );

  test("carries the clinic's colour through untouched as the fill", () => {
    assert.equal(vars["--brand-primary"], TENANT_BLUE);
  });

  test("derives a readable text shade for words on a tint", () => {
    assert.ok(contrastRatio(vars["--primary-emphasis"]!, CANVAS.light) >= AA);
  });

  /**
   * The label on a solid brand fill is deliberately left to the stylesheet.
   *
   * This used to be computed, and for this clinic's teal it resolved to
   * near-black, because white on `#2596be` measures 3.40:1. The tenant frontend
   * pins white and ships that; the counter is required to look the same, so it
   * stops deciding and inherits `#ffffff` from `globals.css`.
   *
   * Asserted as an absence so the trade-off cannot be undone by accident: if a
   * later change starts computing this again the two products diverge on every
   * solid brand control, which is exactly what this was changed to prevent.
   */
  test("leaves the label on a solid fill to the stylesheet, as the frontend does", () => {
    assert.equal(vars["--primary-foreground"], undefined);
    assert.equal(
      brandCssVariables({ primaryColor: TENANT_BLUE }, "dark")["--primary-foreground"],
      undefined,
    );
  });

  test("answers differently for the two themes", () => {
    const dark = brandCssVariables({ primaryColor: TENANT_BLUE }, "dark");
    assert.notEqual(vars["--primary-emphasis"], dark["--primary-emphasis"]);
    assert.ok(contrastRatio(dark["--primary-emphasis"]!, CANVAS.dark) >= AA);
  });

  // Writing nothing leaves the stylesheet's own defaults in force, which is the
  // only safe answer when the clinic has not chosen.
  test("writes nothing at all when there is no usable brand colour", () => {
    assert.deepEqual(brandCssVariables(null, "light"), {});
    assert.deepEqual(brandCssVariables({ primaryColor: "" }, "light"), {});
    assert.deepEqual(brandCssVariables({ primaryColor: "teal" }, "light"), {});
  });

  test("keeps the secondary colour optional", () => {
    const only = brandCssVariables({ primaryColor: DEFAULT_PLUM }, "light");
    assert.ok(only["--brand-primary"]);
    assert.equal(only["--brand-secondary"], undefined);
  });
});
