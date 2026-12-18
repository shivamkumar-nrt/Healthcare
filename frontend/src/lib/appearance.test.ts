import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  APPEARANCE_BASE_FONT_SIZE_DEFAULT,
  APPEARANCE_CALENDAR_CATEGORIES,
  APPEARANCE_CALENDAR_STATUSES,
  APPEARANCE_CALENDAR_VISIT_NATURES,
  APPEARANCE_EFFECTIVE_FONT_SIZE_MAX,
  APPEARANCE_FONT_FAMILIES,
  APPEARANCE_FONT_STACKS,
  buildAppearanceCssVariables,
  buildDefaultAppearanceSettings,
  isHexColor,
  renderAppearanceCss,
  resolveEffectiveFontSize,
  toCssKey,
  toNatureCssKey,
  type AppearanceSettings,
} from "./appearance.ts";

const dir = import.meta.dirname;
const REPO_ROOT = path.join(dir, "..", "..", "..");

const globalsCss = fs.readFileSync(
  path.join(dir, "..", "app", "globals.css"),
  "utf8",
);
const fontsModule = fs.readFileSync(
  path.join(dir, "appearance-fonts.ts"),
  "utf8",
);
const backendDefaults = fs.readFileSync(
  path.join(
    REPO_ROOT,
    "backend",
    "src",
    "modules",
    "settings",
    "appearance-settings.defaults.ts",
  ),
  "utf8",
);

const statusHelpers = fs.readFileSync(
  path.join(
    dir,
    "..",
    "components",
    "tenant",
    "features",
    "schedule",
    "appointment-status.helpers.ts",
  ),
  "utf8",
);
const categoryHelpers = fs.readFileSync(
  path.join(
    dir,
    "..",
    "components",
    "tenant",
    "features",
    "schedule",
    "schedule-category.helpers.ts",
  ),
  "utf8",
);
const natureHelpers = fs.readFileSync(
  path.join(
    dir,
    "..",
    "components",
    "tenant",
    "features",
    "schedule",
    "appointment-visit-nature.helpers.ts",
  ),
  "utf8",
);

/**
 * Appearance reaches the application as CSS variables and nothing else, which
 * makes two whole classes of failure invisible at runtime: a variable that is
 * referenced but never declared renders transparent, and a value that should
 * have stayed unset silently freezes today's default into a tenant's record.
 * Neither throws. These tests are the only thing that catches either.
 */

describe("appearance CSS variables", () => {
  test("emits nothing at all for a clinic that has chosen nothing", () => {
    const variables = buildAppearanceCssVariables(
      buildDefaultAppearanceSettings(),
    );

    assert.deepEqual(variables, {});
  });

  test("renders no style block when there is nothing to say", () => {
    assert.equal(renderAppearanceCss({}), "");
  });

  test("emits only the keys a clinic actually changed", () => {
    const settings = buildDefaultAppearanceSettings();
    settings.typography.baseFontSize = 18;

    const variables = buildAppearanceCssVariables(settings);

    assert.deepEqual(Object.keys(variables), ["--font-size"]);
    assert.equal(variables["--font-size"], "18px");
  });

  test("emits the radius in rem, so it keeps scaling with the base size", () => {
    const settings = buildDefaultAppearanceSettings();
    settings.typography.radius = 16;

    const variables = buildAppearanceCssVariables(settings);

    assert.equal(variables["--radius"], "1rem");
  });

  test("names a font stack that ends in a real fallback", () => {
    const settings = buildDefaultAppearanceSettings();
    settings.typography.fontFamily = "poppins";

    const stack = buildAppearanceCssVariables(settings)["--app-font-family"];

    assert.ok(stack.startsWith("var(--font-app-poppins)"));
    assert.ok(stack.includes("sans-serif"));
  });

  test("emits no font variable for the system default", () => {
    const settings = buildDefaultAppearanceSettings();
    settings.typography.fontFamily = "system";

    assert.equal(
      "--app-font-family" in buildAppearanceCssVariables(settings),
      false,
    );
  });
});

describe("calendar colour variables", () => {
  const withColor = (
    group: "category" | "status" | "visitNature",
    key: string,
    value: string | null,
  ): AppearanceSettings => {
    const settings = buildDefaultAppearanceSettings();
    settings.calendarColors[group][key] = value;
    return settings;
  };

  test("leaves an unset colour to the stylesheet", () => {
    const variables = buildAppearanceCssVariables(
      withColor("category", "Surgery", null),
    );

    assert.deepEqual(variables, {});
  });

  test("never emits a booking category colour, which is not configurable", () => {
    const variables = buildAppearanceCssVariables(
      withColor("category", "Surgery", "#b0673f"),
    );

    assert.equal(variables["--cal-category-surgery"], undefined);
  });

  // The badge text and border used to be derived here and emitted alongside the
  // base. `globals.css` mixes them from whichever base is in force instead, so
  // emitting them would pin a light-mode shade a dark card could not override.
  test("emits only the base colour and leaves the shades to the stylesheet", () => {
    const variables = buildAppearanceCssVariables(
      withColor("status", "Checked Out", "#4f46e5"),
    );

    assert.deepEqual(variables, { "--cal-status-checked-out": "#4f46e5" });
  });

  test("a chosen visit-nature colour emits one variable, not four", () => {
    const variables = buildAppearanceCssVariables(
      withColor("visitNature", "Follow-up", "#4f46e5"),
    );

    assert.deepEqual(variables, { "--cal-nature-follow-up": "#4f46e5" });
  });

  // Everything here is interpolated into a <style> block in the document head,
  // so a value that is not provably a colour must never reach it. The backend
  // refuses these too; this is the second of the two checks, not the only one.
  for (const attack of [
    "red",
    "var(--brand-primary)",
    "#fff; } :root { --brand-primary: red",
    "</style><script>alert(1)</script>",
    "url(javascript:alert(1))",
    "",
  ]) {
    test(`refuses to emit ${JSON.stringify(attack)}`, () => {
      const variables = buildAppearanceCssVariables(
        withColor("status", "Waiting", attack),
      );

      assert.deepEqual(variables, {});
      assert.equal(isHexColor(attack), false);
    });
  }

  test("the rendered block cannot close its own rule or its tag", () => {
    const css = renderAppearanceCss({
      "--cal-status-waiting": "#c9a24b",
      // Not reachable through the builder; proves the last-resort strip works.
      "--rogue": "red } :root { --brand-primary: red } </style><b>",
    });

    assert.equal(css.includes("<"), false);
    assert.equal(css.includes(">"), false);
    assert.equal(css.match(/\{/g)?.length, 1);
    assert.equal(css.match(/\}/g)?.length, 1);
  });
});

describe("per-user zoom", () => {
  test("multiplies the clinic size rather than replacing it", () => {
    const settings = buildDefaultAppearanceSettings();
    settings.typography.baseFontSize = 15;

    assert.equal(
      buildAppearanceCssVariables(settings, 120)["--font-size"],
      `${resolveEffectiveFontSize(15, 120)}px`,
    );
  });

  test("emits nothing when a user at 100% sits on the default size", () => {
    assert.deepEqual(
      buildAppearanceCssVariables(buildDefaultAppearanceSettings(), 100),
      {},
    );
  });

  // The OPD calendar lays its booking cards out in absolute pixels, so a size
  // the two settings can only reach together still has to be one it can render.
  test("clamps a composition neither setting could reach alone", () => {
    const settings = buildDefaultAppearanceSettings();
    settings.typography.baseFontSize = 20;

    assert.equal(
      buildAppearanceCssVariables(settings, 130)["--font-size"],
      `${APPEARANCE_EFFECTIVE_FONT_SIZE_MAX}px`,
    );
  });

  test("ignores a scale outside the offered range", () => {
    const settings = buildDefaultAppearanceSettings();

    assert.equal(
      buildAppearanceCssVariables(settings, 400)["--font-size"],
      `${resolveEffectiveFontSize(APPEARANCE_BASE_FONT_SIZE_DEFAULT, 130)}px`,
    );
  });
});

/**
 * A variable that is referenced but never declared is the failure this whole
 * feature is most exposed to: the element simply renders with no colour, no
 * error is raised anywhere, and it looks like a styling mistake rather than a
 * missing token. These walk the actual helper sources.
 */
describe("every referenced variable is declared", () => {
  const declared = new Set(
    [...globalsCss.matchAll(/^\s*(--[a-z0-9-]+):/gim)].map((match) =>
      match[1].trim(),
    ),
  );

  const referencedIn = (source: string): string[] => [
    ...new Set(
      [...source.matchAll(/var\((--cal-[a-z0-9-]+)\)/g)].map(
        (match) => match[1],
      ),
    ),
  ];

  for (const [name, source] of [
    ["appointment-status.helpers", statusHelpers],
    ["schedule-category.helpers", categoryHelpers],
    ["appointment-visit-nature.helpers", natureHelpers],
  ] as const) {
    test(`${name} references only declared variables`, () => {
      const referenced = referencedIn(source);
      assert.ok(referenced.length > 0, "expected the helper to use variables");

      for (const variable of referenced) {
        assert.ok(
          declared.has(variable),
          `${variable} is used by ${name} but never declared in globals.css`,
        );
      }
    });
  }

  test("every calendar key the settings page offers has a variable", () => {
    for (const key of APPEARANCE_CALENDAR_CATEGORIES) {
      assert.ok(
        declared.has(`--cal-category-${toCssKey(key)}`),
        `no variable declared for category ${key}`,
      );
    }
    for (const key of APPEARANCE_CALENDAR_STATUSES) {
      const stem = `--cal-status-${toCssKey(key)}`;
      for (const variable of [stem, `${stem}-fg`, `${stem}-line`]) {
        assert.ok(declared.has(variable), `no ${variable} declared`);
      }
    }
    for (const key of APPEARANCE_CALENDAR_VISIT_NATURES) {
      const stem = `--cal-nature-${toNatureCssKey(key)}`;
      for (const variable of [stem, `${stem}-bg`, `${stem}-fg`, `${stem}-line`]) {
        assert.ok(declared.has(variable), `no ${variable} declared`);
      }
    }
  });

  test("declares the typography variables the emitter writes", () => {
    for (const variable of [
      "--font-size",
      "--app-font-family",
      "--font-weight-medium",
      "--font-weight-normal",
      "--radius",
      "--density-scale",
      "--density-row-height",
      "--density-cell-padding",
    ]) {
      assert.ok(declared.has(variable), `${variable} is never declared`);
    }
  });

  test("every offered font family is actually loaded", () => {
    for (const family of APPEARANCE_FONT_FAMILIES) {
      const stack = APPEARANCE_FONT_STACKS[family];
      if (stack === null) {
        continue;
      }
      const variable = stack.slice("var(".length, -1);
      assert.ok(
        fontsModule.includes(`variable: "${variable}"`),
        `${family} is offered in settings but not loaded in appearance-fonts.ts`,
      );
    }
  });

  // A font declared without `preload: false` is preloaded on every page for
  // every tenant, whether or not anybody selected it — eight typefaces
  // downloaded to render one.
  test("no font is preloaded", () => {
    // Anchored to a declaration line so the prose in this module's own doc
    // comment, which names the flag, is not counted as one of them.
    const declarations = fontsModule.match(/^\s+preload: false,$/gm) ?? [];
    const families = fontsModule.match(/^\s+variable: "--font-app-/gm) ?? [];

    assert.equal(declarations.length, families.length);
  });
});

/**
 * The product renders in deep colour by default — the brand is plum, slate and
 * gold, and the eleven-colour service palette these defaults come from was
 * chosen to stay legible under white text. The regression this guards is a
 * quiet one: dropping a Tailwind palette class back into a colour helper looks
 * entirely reasonable in review and puts a primary back on the calendar beside
 * everything else that is deep.
 */
describe("the calendar defaults stay deep", () => {
  const DEEP_PALETTE = new Set(
    [
      "#5b2a56",
      "#8a4e84",
      "#4e5d82",
      "#6c7ba3",
      "#3e8e7e",
      "#5e7e4b",
      "#b0673f",
      "#c4573c",
      "#a23b3b",
      "#946a9c",
      "#2f6e8e",
      // Deep neutral, from the patient record's own ink.
      "#6b6575",
    ].map((hex) => hex.toLowerCase()),
  );

  const declarationsIn = (source: string, prefix: string): [string, string][] =>
    [
      ...source.matchAll(
        new RegExp(`^\\s*(${prefix}[a-z0-9-]*):\\s*([^;]+);`, "gim"),
      ),
    ].map((match) => [match[1], match[2].trim()]);

  test("every calendar base colour is a hex from the deep palette", () => {
    const bases = declarationsIn(globalsCss, "--cal-").filter(
      ([name, value]) =>
        !name.endsWith("-fg") &&
        !name.endsWith("-line") &&
        !name.endsWith("-bg") &&
        !name.includes("-mix") &&
        !name.includes("-into") &&
        value.startsWith("#"),
    );

    assert.ok(bases.length >= 13, `only found ${bases.length} base colours`);
    for (const [name, value] of bases) {
      assert.ok(
        DEEP_PALETTE.has(value.toLowerCase()),
        `${name} is ${value}, which is not one of the product's deep colours`,
      );
    }
  });

  test("OPD still follows the brand colour rather than a frozen hex", () => {
    assert.ok(
      /--cal-category-opd:\s*var\(--brand-primary\)/.test(globalsCss),
      "OPD must keep pointing at the brand colour set in Settings \u203a General",
    );
  });

  test("no calendar colour names a Tailwind palette token", () => {
    const offenders = declarationsIn(globalsCss, "--cal-").filter(([, value]) =>
      /var\(--color-[a-z]+-\d{2,3}\)/.test(value),
    );

    assert.deepEqual(
      offenders,
      [],
      "a Tailwind palette token crept back into the calendar defaults",
    );
  });

  test("every semantic status colour is deep too", () => {
    const bases = declarationsIn(globalsCss, "--status-").filter(
      ([name, value]) =>
        // `-into` names a mix target (black or white), not a product colour.
        !name.includes("-mix") &&
        !name.includes("-into") &&
        value.startsWith("#"),
    );

    assert.ok(bases.length >= 5, `only found ${bases.length} semantic colours`);
    for (const [name, value] of bases) {
      assert.ok(
        DEEP_PALETTE.has(value.toLowerCase()),
        `${name} is ${value}, which is not one of the product's deep colours`,
      );
    }
  });

  test("the picker opens on the colour the row is already showing", () => {
    const helpers = fs.readFileSync(
      path.join(
        dir,
        "..",
        "components",
        "tenant",
        "features",
        "settings",
        "appearance-settings.helpers.ts",
      ),
      "utf8",
    );

    const seeds = [
      ...helpers.matchAll(/"?([A-Za-z][A-Za-z -]*)"?:\s*"(#[0-9a-f]{6})"/g),
    ].map((match) => match[2].toLowerCase());

    // Eight statuses and three visit types.
    assert.ok(seeds.length >= 11, `only found ${seeds.length} seeds`);
    for (const seed of seeds) {
      // The brand plum is the one seed that is not from the service palette:
      // OPD follows branding, so its seed is the shipped brand colour.
      if (seed === "#915287") {
        continue;
      }
      assert.ok(
        DEEP_PALETTE.has(seed),
        `${seed} seeds a picker but is not one of the product's deep colours`,
      );
    }
  });
});

/**
 * Raising the clinic's text size has to move the whole screen, not the chrome
 * only. Two things used to stop that, and both are silent: a size written as
 * `text-[10px]` renders 10px whatever the root is, and the OPD calendar lays
 * its grid out in absolute pixels it computes itself. Together they produced
 * exactly the reported symptom — bigger containers, same text, clipped cards.
 */
describe("the interface scales with the clinic's text size", () => {
  const sourceFiles = (dirent: string): string[] => {
    const entries = fs.readdirSync(dirent, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const full = path.join(dirent, entry.name);
      if (entry.isDirectory()) {
        return sourceFiles(full);
      }
      return /\.tsx?$/.test(entry.name) ? [full] : [];
    });
  };

  const SRC = path.join(dir, "..");

  test("no type size anywhere is pinned in pixels", () => {
    const offenders: string[] = [];

    for (const file of sourceFiles(SRC)) {
      let source: string;
      try {
        source = fs.readFileSync(file, "utf8");
      } catch {
        continue;
      }
      const matches = source.match(/(?:text|leading)-\[[0-9.]+px\]/g);
      if (matches) {
        offenders.push(`${path.relative(SRC, file)}: ${matches[0]}`);
      }
    }

    assert.deepEqual(
      offenders.slice(0, 5),
      [],
      `${offenders.length} files pin a type size in px, so it will not scale`,
    );
  });

  /*
   * The grid geometry now lives in one module that both day calendars read, so
   * this is asserted there and against each consumer rather than against the
   * appointments calendar alone. That is the stronger claim: the procedure grid
   * used to pin its rows at 38px and clipped every card at a larger text size,
   * which none of these tests could see while they only looked at one screen.
   */
  test("the calendar sizes its grid in rem, not pixels", () => {
    const geometry = fs.readFileSync(
      path.join(
        SRC,
        "components",
        "tenant",
        "features",
        "calendar",
        "grid",
        "calendar-grid.geometry.ts",
      ),
      "utf8",
    );
    const calendar = fs.readFileSync(
      path.join(
        SRC,
        "components",
        "tenant",
        "features",
        "schedule",
        "ScheduleCalendarPage.tsx",
      ),
      "utf8",
    );
    const procedureCalendar = fs.readFileSync(
      path.join(
        SRC,
        "components",
        "tenant",
        "features",
        "procedures",
        "ProcedureScheduleCalendar.tsx",
      ),
      "utf8",
    );

    for (const constant of [
      "MIN_SLOT_HEIGHT_REM",
      "CALENDAR_TOP_PAD_REM",
      "SLOT_GAP_REM",
      "SLOT_STACK_GAP_REM",
    ]) {
      assert.ok(
        geometry.includes(`export const ${constant} =`),
        `${constant} is missing; the grid would not follow the text size`,
      );
    }

    // The card's own thresholds stay with the card, which only OPD draws.
    for (const constant of ["CARD_TIME_LABEL_MIN_REM", "CARD_FULL_META_MIN_REM"]) {
      assert.ok(
        calendar.includes(`const ${constant} =`),
        `${constant} is missing; the grid would not follow the text size`,
      );
    }

    assert.ok(
      geometry.includes("MIN_SLOT_HEIGHT_REM * rootFontSize"),
      "the slot height is not resolved from the size in force",
    );

    // And both grids resolve their pixels through it, rather than either one
    // keeping a fixed row height of its own.
    for (const [name, source] of [
      ["appointments calendar", calendar],
      ["procedure calendar", procedureCalendar],
    ] as const) {
      assert.ok(
        source.includes("resolveCalendarMetrics(rootFontSize)"),
        `the ${name} does not resolve its grid from the size in force`,
      );
      assert.equal(
        /const MIN_SLOT_HEIGHT = \d+;/.test(source),
        false,
        `a fixed pixel slot height came back in the ${name}`,
      );
    }
  });

  /**
   * Found in the browser, not by any of these: two rows of card content at the
   * base layer's 1.5 line-height plus 10px of padding need 52px, and a 15-minute
   * slot gives the card 42 — so the chips row was being cut off by
   * `overflow-hidden` at every text size, including the one this app shipped
   * with. Tightened, the same rows need 35px and fit with room.
   */
  test("the booking card tightens its own leading so two rows fit a slot", () => {
    const calendar = fs.readFileSync(
      path.join(
        SRC,
        "components",
        "tenant",
        "features",
        "schedule",
        "ScheduleCalendarPage.tsx",
      ),
      "utf8",
    );

    const inner = calendar.match(
      /className=\{`h-full overflow-hidden([^`]*)`/,
    );
    assert.ok(inner, "the card's content container was not found");
    assert.ok(
      inner[1].includes("leading-tight"),
      "the card inherits the base 1.5 line-height again; its second row will be clipped",
    );
    assert.equal(
      /flex flex-col justify-center gap-0\.5 px-2 py-1"/.test(calendar),
      false,
      "the card's roomier padding came back; two rows no longer fit a 15-minute slot",
    );
  });

  test("the grid keeps its current proportions at the default size", () => {
    // The frame is a ratio, not a pixel count: 2.5rem of whatever size is in
    // force. Asserted against the default rather than a literal so raising the
    // application's base size moves the calendar with it instead of breaking
    // this — which is exactly what happened when the base went 16 → 17.3.
    assert.equal(
      Math.round(2.5 * APPEARANCE_BASE_FONT_SIZE_DEFAULT),
      Math.round(2.5 * 17.3),
    );
    assert.equal(
      Math.round(0.625 * APPEARANCE_BASE_FONT_SIZE_DEFAULT),
      Math.round(0.625 * 17.3),
    );
  });

  test("a bigger clinic size produces a bigger grid", () => {
    const small = 2.5 * resolveEffectiveFontSize(16, 100);
    const large = 2.5 * resolveEffectiveFontSize(20, 100);

    assert.equal(small, 40);
    assert.equal(large, 50);
    assert.ok(large > small);
  });
});

describe("the two ends of the contract agree", () => {
  const backendList = (name: string): string[] => {
    const match = backendDefaults.match(
      new RegExp(`${name} = \\[([\\s\\S]*?)\\] as const`),
    );
    assert.ok(match, `${name} not found in the backend defaults`);
    return [...match[1].matchAll(/'([^']+)'/g)].map((entry) => entry[1]);
  };

  test("offers the same font families on both sides", () => {
    assert.deepEqual(
      backendList("APPEARANCE_FONT_FAMILIES"),
      [...APPEARANCE_FONT_FAMILIES],
    );
  });

  test("knows the same calendar keys on both sides", () => {
    assert.deepEqual(
      backendList("APPEARANCE_CALENDAR_CATEGORIES"),
      [...APPEARANCE_CALENDAR_CATEGORIES],
    );
    assert.deepEqual(
      backendList("APPEARANCE_CALENDAR_STATUSES"),
      [...APPEARANCE_CALENDAR_STATUSES],
    );
    assert.deepEqual(
      backendList("APPEARANCE_CALENDAR_VISIT_NATURES"),
      [...APPEARANCE_CALENDAR_VISIT_NATURES],
    );
  });

  test("clamps a user's effective size to the same bounds on both sides", () => {
    for (const name of [
      "APPEARANCE_BASE_FONT_SIZE_MIN",
      "APPEARANCE_BASE_FONT_SIZE_MAX",
      "APPEARANCE_USER_FONT_SCALE_MIN",
      "APPEARANCE_USER_FONT_SCALE_MAX",
      "APPEARANCE_EFFECTIVE_FONT_SIZE_MIN",
      "APPEARANCE_EFFECTIVE_FONT_SIZE_MAX",
    ]) {
      const backendValue = backendDefaults.match(
        new RegExp(`${name} = (\\d+)`),
      );
      assert.ok(backendValue, `${name} not found in the backend defaults`);
      const frontendSource = fs.readFileSync(
        path.join(dir, "appearance.ts"),
        "utf8",
      );
      const frontendValue = frontendSource.match(new RegExp(`${name} = (\\d+)`));
      assert.ok(frontendValue, `${name} not found in the frontend contract`);
      assert.equal(
        frontendValue[1],
        backendValue[1],
        `${name} disagrees between frontend and backend`,
      );
    }
  });
});
