import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

import {
  STATUS_TONES,
  resolveStatusTone,
  statusToneBadge,
  statusToneDot,
  statusToneGround,
  statusToneSolid,
  statusToneText,
  statusToneVar,
  type StatusTone,
} from "./status-tone.ts";

const dir = import.meta.dirname;
const globalsCss = fs.readFileSync(
  path.join(dir, "..", "app", "globals.css"),
  "utf8",
);
const toneModule = fs.readFileSync(path.join(dir, "status-tone.ts"), "utf8");

const declared = new Set(
  [...globalsCss.matchAll(/^\s*(--[a-z0-9-]+):/gim)].map((match) =>
    match[1].trim(),
  ),
);

/**
 * A tone that names a variable nothing declares renders as no colour at all —
 * no error, no warning, just an untinted chip that looks like a styling slip.
 * That is the failure these guard, and the reason every accessor is walked
 * rather than spot-checked.
 */
describe("every tone resolves", () => {
  const accessors: [string, (tone: StatusTone) => string][] = [
    ["badge", statusToneBadge],
    ["ground", statusToneGround],
    ["solid", statusToneSolid],
    ["dot", statusToneDot],
    ["text", statusToneText],
    ["var", statusToneVar],
  ];

  for (const [name, accessor] of accessors) {
    test(`${name} answers for every tone`, () => {
      for (const tone of STATUS_TONES) {
        const value = accessor(tone);
        assert.ok(
          typeof value === "string" && value.length > 0,
          `${name} produced nothing for ${tone}`,
        );
      }
    });
  }

  test("every variable a tone names is declared in globals.css", () => {
    const referenced = new Set(
      [...toneModule.matchAll(/var\((--[a-z0-9-]+)\)/g)].map(
        (match) => match[1],
      ),
    );

    assert.ok(referenced.size > 0, "expected the tones to use variables");
    for (const variable of referenced) {
      assert.ok(
        declared.has(variable),
        `${variable} is used by a tone but never declared in globals.css`,
      );
    }
  });

  // Tailwind generates classes by scanning source text, so a class name built
  // from a variable is one it never emits. Every tone class must be a literal.
  test("no tone class is assembled at runtime", () => {
    assert.equal(
      /`[^`]*\$\{[^}]*\}[^`]*`/.test(toneModule),
      false,
      "a tone class is built with interpolation; Tailwind will not emit it",
    );
  });

  test("no tone falls back to a Tailwind palette class", () => {
    for (const tone of STATUS_TONES) {
      for (const [, accessor] of accessors) {
        assert.equal(
          /\b(bg|text|border)-(red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|gray|slate|zinc)-\d{2,3}\b/.test(
            accessor(tone),
          ),
          false,
          `${tone} still names a Tailwind palette colour`,
        );
      }
    }
  });
});

describe("resolving a tone from a screen's own vocabulary", () => {
  const tones: Record<string, StatusTone> = {
    Paid: "success",
    Overdue: "danger",
  };

  test("maps a known value", () => {
    assert.equal(resolveStatusTone("Paid", tones), "success");
  });

  // A value the screen has never seen — one the API started sending since —
  // should render as an unremarkable grey chip, not as an unstyled one, which
  // is what an unmatched key in an inline class map used to give.
  test("falls back to neutral rather than to nothing", () => {
    assert.equal(resolveStatusTone("Written Off", tones), "neutral");
    assert.equal(resolveStatusTone(null, tones), "neutral");
    assert.equal(resolveStatusTone(undefined, tones), "neutral");
    assert.equal(resolveStatusTone("", tones), "neutral");
  });

  test("ignores incidental whitespace", () => {
    assert.equal(resolveStatusTone("  Overdue  ", tones), "danger");
  });
});

/**
 * The screens migrated onto tones must not quietly grow a palette class back.
 * Each of these had its own copy of the same badge triple before, and two of
 * them had drifted into showing the same thing in different colours.
 */
describe("the migrated screens stay on the tone vocabulary", () => {
  const MIGRATED = [
    "components/tenant/features/patients/PatientAppointmentsPage.tsx",
    "components/tenant/features/opd/ReferralsPage.tsx",
    "components/tenant/features/consultations/ConsultationsListPage.tsx",
    "components/tenant/features/billing/components/QuickViewInvoice.tsx",
    "components/admin/pages/support/TicketsPage.tsx",
    "components/admin/pages/communications/QuickViewAnnouncement.tsx",
  ];

  for (const relative of MIGRATED) {
    test(`${relative.split("/").pop()} declares no palette colour map`, () => {
      const source = fs.readFileSync(
        path.join(dir, "..", relative),
        "utf8",
      );
      const maps = source.match(
        /Record<[^>]*>\s*=\s*\{[^}]*\b(bg|text)-(red|amber|yellow|green|blue|purple|violet|teal|sky|gray|zinc)-\d{2,3}/,
      );

      assert.equal(
        maps,
        null,
        `a Tailwind palette colour map came back: ${maps?.[0]?.slice(0, 80)}`,
      );
    });
  }

  test("the patient appointment list no longer keeps its own category colours", () => {
    const source = fs.readFileSync(
      path.join(
        dir,
        "..",
        "components/tenant/features/patients/PatientAppointmentsPage.tsx",
      ),
      "utf8",
    );

    // It carried a fourth copy of the booking-category colours, drifted — a
    // Procedure showed teal here and amber on the calendar. It calls the one
    // shared helper now, so the two cannot disagree again.
    assert.equal(source.includes("visitTypeConfig"), false);
    assert.ok(source.includes("getScheduleCategoryBadgeClass"));
  });
});
