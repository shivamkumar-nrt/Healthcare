import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

const globalsCss = fs.readFileSync(
  path.join(import.meta.dirname, "globals.css"),
  "utf8",
);
const appearanceLib = fs.readFileSync(
  path.join(import.meta.dirname, "..", "lib", "appearance.ts"),
  "utf8",
);
const scheduleUtils = fs.readFileSync(
  path.join(
    import.meta.dirname,
    "..",
    "components",
    "tenant",
    "features",
    "schedule",
    "schedule-utils.ts",
  ),
  "utf8",
);

/**
 * The colours a clinician reads a day from have to be legible.
 *
 * Every status and category badge in this product is now a deep base colour
 * with its text and border mixed from it in `oklab`, which means the contrast
 * of a badge is a consequence of two numbers — the base and the mix ratio —
 * rather than of a hand-picked pair somebody checked once. That is a good
 * property and a fragile one: nudging a base a little darker or a ratio a
 * little gentler can drop a chip below legibility with nothing to notice it.
 *
 * So these read the real values out of `globals.css`, redo the browser's own
 * `color-mix(in oklab, ...)`, and check the result against WCAG. They are not
 * checking a copy of the palette; if the stylesheet changes, so do they.
 *
 * This is worth having because the palette these replaced was failing: the
 * amber "Waiting" and green "Engaged" badges sat at 2.95:1, under the 4.5
 * threshold for normal text and under even the 3.0 one for large text.
 */

const AA_NORMAL = 4.5;
const AA_LARGE = 3.0;

type Rgb = [number, number, number];

const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** oklch(0.145 0 0), the dark card these badges sit on. */
const DARK_CARD: Rgb = [10, 10, 10];

function parseHex(value: string): Rgb {
  const hex = value.trim().replace("#", "");
  const full =
    hex.length === 3
      ? hex
          .split("")
          .map((c) => c + c)
          .join("")
      : hex;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

const toLinear = (channel: number): number => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const toSrgb = (channel: number): number => {
  const c = Math.min(1, Math.max(0, channel));
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, Math.round(v * 255)));
};

function rgbToOklab([r, g, b]: Rgb): Rgb {
  const lr = toLinear(r);
  const lg = toLinear(g);
  const lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function oklabToRgb([L, a, b]: Rgb): Rgb {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** The browser's `color-mix(in oklab, a <pct>, b)`. */
function mixOklab(a: Rgb, b: Rgb, percentOfA: number): Rgb {
  const left = rgbToOklab(a);
  const right = rgbToOklab(b);
  return oklabToRgb([
    left[0] * percentOfA + right[0] * (1 - percentOfA),
    left[1] * percentOfA + right[1] * (1 - percentOfA),
    left[2] * percentOfA + right[2] * (1 - percentOfA),
  ]);
}

function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrast(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** A `--name: #hex;` declaration, read from the stylesheet itself. */
function readHexTokens(prefix: string): [string, Rgb][] {
  const pattern = new RegExp(`^\\s*(--${prefix}[a-z0-9-]*):\\s*(#[0-9a-fA-F]{3,6});`, "gim");
  return [...globalsCss.matchAll(pattern)]
    .filter(([, name]) => !name.includes("-into"))
    .map(([, name, value]) => [name, parseHex(value)] as [string, Rgb]);
}

/** A percentage token, so the ratios come from the stylesheet too. */
function readRatio(name: string, block: "root" | "dark"): number {
  const source =
    block === "dark" ? globalsCss.slice(globalsCss.indexOf(".dark {")) : globalsCss;
  const match = source.match(new RegExp(`--${name}:\\s*(\\d+)%`));
  assert.ok(match, `--${name} not found in the ${block} block`);
  return Number(match[1]) / 100;
}

const CALENDAR_BASES = [
  ...readHexTokens("cal-status-"),
  ...readHexTokens("cal-category-"),
  ...readHexTokens("cal-nature-"),
].filter(
  ([name]) =>
    !name.endsWith("-fg") &&
    !name.endsWith("-line") &&
    !name.endsWith("-bg") &&
    !name.includes("-mix"),
);

const SEMANTIC_BASES = readHexTokens("status-").filter(
  ([name]) => !name.includes("-mix"),
);

describe("badge contrast, light", () => {
  const fgMix = readRatio("cal-badge-fg-mix", "root");

  test("reads the palette out of the stylesheet, not a copy of it", () => {
    assert.ok(
      CALENDAR_BASES.length >= 9,
      `only found ${CALENDAR_BASES.length} calendar base colours`,
    );
    assert.ok(
      SEMANTIC_BASES.length >= 5,
      `only found ${SEMANTIC_BASES.length} semantic colours`,
    );
  });

  for (const [name, base] of [...CALENDAR_BASES, ...SEMANTIC_BASES]) {
    test(`${name} is legible on its own tinted ground`, () => {
      // The chip is the base at 10% over a white card, with text mixed toward
      // black — the two declarations that actually render.
      const text = mixOklab(base, BLACK, fgMix);
      const ground = mixOklab(base, WHITE, 0.1);
      const ratio = contrast(text, ground);

      assert.ok(
        ratio >= AA_NORMAL,
        `${name} badge text is ${ratio.toFixed(2)}:1, under AA (${AA_NORMAL}:1)`,
      );
    });
  }
});

describe("badge contrast, dark", () => {
  const fgMix = readRatio("cal-badge-fg-mix", "dark");

  for (const [name, base] of [...CALENDAR_BASES, ...SEMANTIC_BASES]) {
    test(`${name} is legible on a dark card`, () => {
      const text = mixOklab(base, WHITE, fgMix);
      const ground = mixOklab(base, DARK_CARD, 0.1);
      const ratio = contrast(text, ground);

      assert.ok(
        ratio >= AA_NORMAL,
        `${name} badge text is ${ratio.toFixed(2)}:1 in dark mode, under AA`,
      );
    });
  }
});

describe("filled chips", () => {
  // `statusToneSolid` paints white text straight onto the base. The palette's
  // own note says these colours were chosen to stay legible under white text;
  // this is the check that the claim holds.
  for (const [name, base] of SEMANTIC_BASES) {
    test(`${name} carries white text`, () => {
      const ratio = contrast(WHITE, base);
      assert.ok(
        ratio >= AA_LARGE,
        `white on ${name} is ${ratio.toFixed(2)}:1, under ${AA_LARGE}:1`,
      );
    });
  }
});

/**
 * Redoes `calendarCardBackground`: the colour's linear RGB scaled down until
 * its luminance is at most `maxLuminance`, and left alone if it already is.
 */
function cardSurface(base: Rgb, maxLuminance: number): Rgb {
  const linear = base.map(toLinear) as Rgb;
  const luminance = 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
  const scale = Math.min(1, maxLuminance / Math.max(luminance, 0.0001));
  return linear.map((channel) => toSrgb(channel * scale)) as Rgb;
}

/** Redoes `calendarChipInk`: white under the split, black over it. */
function chipInk(base: Rgb, split: number): Rgb {
  return relativeLuminance(base) < split ? WHITE : BLACK;
}

function readConstant(name: string): number {
  const match = appearanceLib.match(new RegExp(`${name} = ([0-9.]+)`));
  assert.ok(match, `${name} not found`);
  return Number(match[1]);
}

/** Every 9th step of each channel — about 24,000 colours, any a clinic could pick. */
function* sweepColours(): Generator<Rgb> {
  for (let r = 0; r < 256; r += 9) {
    for (let g = 0; g < 256; g += 9) {
      for (let b = 0; b < 256; b += 9) {
        yield [r, g, b];
      }
    }
  }
}

/**
 * A booking card is the colour a clinic chose in Settings › Appearance, shown
 * as that colour, with white text on it. Only a colour too light for white
 * text is darkened, and only as far as legibility needs.
 */
describe("booking cards carry white text", () => {
  const maxLuminance = readConstant("CALENDAR_SURFACE_MAX_LUMINANCE");

  for (const [name, base] of [...CALENDAR_BASES, ...SEMANTIC_BASES]) {
    test(`a ${name} card carries white text`, () => {
      const ratio = contrast(WHITE, cardSurface(base, maxLuminance));
      assert.ok(
        ratio >= AA_NORMAL,
        `white on a ${name} card is ${ratio.toFixed(2)}:1, under AA`,
      );
    });
  }

  test("any colour a clinic can pick makes a legible card", () => {
    const failures: string[] = [];
    for (const source of sweepColours()) {
      const ratio = contrast(WHITE, cardSurface(source, maxLuminance));
      if (ratio < AA_NORMAL) {
        failures.push(`rgb(${source.join(",")}) reads ${ratio.toFixed(2)}:1`);
      }
    }
    assert.deepEqual(failures.slice(0, 3), [], `${failures.length} counter-examples`);
  });

  test("the brand colour makes a legible card", () => {
    const brand = globalsCss.match(/--brand-primary:\s*(#[0-9a-fA-F]{6})/);
    assert.ok(brand, "--brand-primary not found");
    const ratio = contrast(WHITE, cardSurface(parseHex(brand[1]), maxLuminance));
    assert.ok(ratio >= AA_NORMAL, `the brand card is ${ratio.toFixed(2)}:1`);
  });

  test("a colour dark enough for white text is shown exactly as chosen", () => {
    // The point of the surface rule: a clinic that sets #0a4bf0 sees #0a4bf0.
    for (const hex of ["#0a4bf0", "#cf1794", "#dc0909", "#4e5d82"]) {
      const source = parseHex(hex);
      assert.deepEqual(cardSurface(source, maxLuminance), source, hex);
    }
  });
});

/**
 * The day's counters above each calendar's list — which are also the status
 * filters — are drawn in their status's exact colour, with the text flipped to
 * white or black, whichever reads on it.
 */
describe("the day's status counters are legible in any colour", () => {
  const split = readConstant("CALENDAR_INK_LUMINANCE_SPLIT");

  const procedureHelpers = fs.readFileSync(
    path.join(
      import.meta.dirname,
      "..",
      "components",
      "tenant",
      "features",
      "procedures",
      "procedure-calendar.helpers.ts",
    ),
    "utf8",
  );
  const accentBlock = procedureHelpers.slice(
    procedureHelpers.indexOf("PROCEDURE_STATUS_ACCENTS"),
  );
  /*
   * Read as the variables they name rather than as colours of their own: a
   * `var()` with a typo in it resolves to nothing and the card renders
   * transparent, so each one has to point at a token that exists.
   */
  const PROCEDURE_ACCENT_VARS = [
    ...accentBlock
      .slice(0, accentBlock.indexOf("};"))
      .matchAll(/"?([A-Za-z][A-Za-z -]*)"?:\s*"var\((--cal-status-[a-z-]+)\)"/g),
  ].map(([, name, cssVar]) => [name, cssVar] as const);

  const CALENDAR_BASE_NAMES = new Set(CALENDAR_BASES.map(([name]) => name));

  test("the procedure calendar has an accent for every status it counts", () => {
    assert.equal(
      PROCEDURE_ACCENT_VARS.length,
      6,
      `found ${PROCEDURE_ACCENT_VARS.length} procedure accents`,
    );
  });

  test("every procedure accent names a token that exists", () => {
    for (const [name, cssVar] of PROCEDURE_ACCENT_VARS) {
      assert.ok(
        CALENDAR_BASE_NAMES.has(cssVar),
        `${name} points at ${cssVar}, which is not declared in globals.css`,
      );
    }
  });

  test("the two calendars share a colour where they share a state", () => {
    const byStatus = new Map(PROCEDURE_ACCENT_VARS);
    assert.equal(byStatus.get("Scheduled"), "--cal-status-scheduled");
    assert.equal(byStatus.get("Engaged"), "--cal-status-engaged");
    assert.equal(byStatus.get("Cancelled"), "--cal-status-cancelled");
    assert.equal(byStatus.get("Not Available"), "--cal-status-not-available");
    assert.equal(byStatus.get("Checked Out"), "--cal-status-checked-out");
  });

  test("the split is where white and black read equally", () => {
    // 1.05 / (Y + 0.05) = (Y + 0.05) / 0.05  =>  Y = sqrt(0.0525) - 0.05
    assert.ok(Math.abs(split - (Math.sqrt(0.0525) - 0.05)) < 0.0005, `${split}`);
  });

  test("any colour a clinic can pick makes a legible counter", () => {
    const failures: string[] = [];
    for (const source of sweepColours()) {
      const ratio = contrast(chipInk(source, split), source);
      if (ratio < AA_NORMAL) {
        failures.push(`rgb(${source.join(",")}) reads ${ratio.toFixed(2)}:1`);
      }
    }
    assert.deepEqual(failures.slice(0, 3), [], `${failures.length} counter-examples`);
  });

  test("a yellow counter is drawn yellow, with dark text", () => {
    // The case that used to come out olive: #f9cf01 deepened 45% toward black.
    assert.deepEqual(chipInk(parseHex("#f9cf01"), split), BLACK);
    assert.deepEqual(chipInk(parseHex("#0a4bf0"), split), WHITE);
  });
});

describe("a lane colour stays legible on a card it did not choose", () => {
  /*
   * The one pairing in this design picked twice, independently: a sidebar row
   * is painted the status or visit colour, and the doctor's stethoscope on it
   * the doctor's colour from the avatar palette. Neither half knows the other,
   * so every combination is reachable — and since a card is now the clinic's
   * own colour, the ground can be anything up to the surface bound. The sweep
   * is against that worst case, not only the defaults.
   *
   * The doctor's *name* is white, unconditionally — `calendar-workspace.test.ts`
   * pins it.
   */
  const inkMix = readConstant("CALENDAR_LANE_INK_MIX");
  const maxLuminance = readConstant("CALENDAR_SURFACE_MAX_LUMINANCE");

  const LANE_COLORS = [
    ...(scheduleUtils
      .slice(scheduleUtils.indexOf("const colors = ["))
      .match(/#[0-9a-fA-F]{6}/g) ?? []),
  ];

  test("the lane palette was found, so this sweep is testing something", () => {
    assert.ok(
      LANE_COLORS.length >= 8,
      `expected the avatar palette, found ${LANE_COLORS.length} colours`,
    );
  });

  test("every lane colour reads on the lightest ground a card can have", () => {
    for (const lane of LANE_COLORS) {
      const ink = mixOklab(parseHex(lane), WHITE, inkMix);
      const ratio = (relativeLuminance(ink) + 0.05) / (maxLuminance + 0.05);
      assert.ok(
        ratio >= AA_LARGE,
        `lane ${lane} reads ${ratio.toFixed(2)}:1 on the lightest card, under ${AA_LARGE}:1`,
      );
    }
  });

  for (const [name, base] of CALENDAR_BASES) {
    test(`every lane colour reads on a ${name} card`, () => {
      const card = cardSurface(base, maxLuminance);
      for (const lane of LANE_COLORS) {
        const ink = mixOklab(parseHex(lane), WHITE, inkMix);
        const ratio = contrast(ink, card);
        assert.ok(
          ratio >= AA_LARGE,
          `lane ${lane} on a ${name} card is ${ratio.toFixed(2)}:1, under the ${AA_LARGE}:1 graphics threshold`,
        );
      }
    });
  }

  test("the raw lane colour really was failing, so the mix is load-bearing", () => {
    let worst = Number.POSITIVE_INFINITY;
    for (const [, base] of CALENDAR_BASES) {
      const card = cardSurface(base, maxLuminance);
      for (const lane of LANE_COLORS) {
        worst = Math.min(worst, contrast(parseHex(lane), card));
      }
    }
    assert.ok(
      worst < AA_LARGE,
      `an unmixed lane colour now clears ${AA_LARGE}:1 everywhere (worst ${worst.toFixed(2)}:1) — calendarLaneInk may no longer be needed`,
    );
  });
});

describe("the palette is an improvement on what it replaced", () => {
  // The bright badges these replaced. Kept as a fixture rather than a live
  // read, because the point is the comparison with what shipped before.
  const PREVIOUS = [
    { name: "Waiting", text: "#e17100", ground: "#fe9a00" },
    { name: "Engaged", text: "#00a63e", ground: "#00c951" },
  ];

  for (const previous of PREVIOUS) {
    test(`${previous.name} was failing AA before, and is not now`, () => {
      const before = contrast(
        parseHex(previous.text),
        mixOklab(parseHex(previous.ground), WHITE, 0.1),
      );
      assert.ok(
        before < AA_NORMAL,
        `the fixture no longer reproduces the old failure (${before.toFixed(2)}:1)`,
      );
    });
  }
});
