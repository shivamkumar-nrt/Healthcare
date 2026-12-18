import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";

/**
 * The counter's type system, held against the frontend's stylesheet.
 *
 * The two apps share a host and a session and are walked between mid-task, so
 * a heading or a bold figure that renders differently in one reads as a
 * different product. `appearance.test.ts` guards the runtime rules; this guards
 * the stylesheet defaults those rules fall back to. Both files are read from
 * disk, so the comparison is against the frontend as it is, not as it was when
 * this was written.
 */

/** `th:not(…), th:not(…) * { … }` — the rule body is captured. */
const TABLE_HEADER_RULE = /\nth:not\([^{]*\{([^}]*)\}/;

const pharmacyCss = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const frontendCss = readFileSync(
  new URL("../../../frontend/src/app/globals.css", import.meta.url),
  "utf8",
);

/** The first declaration of a custom property, whitespace-normalised. */
function customProperty(css: string, name: string): string | null {
  const match = css.match(new RegExp(`${name}\\s*:\\s*([^;]+);`));
  return match ? match[1].replace(/\s+/g, " ").trim() : null;
}

/** The declarations of the first `selector { ... }` block, as a sorted list. */
function ruleBody(css: string, selector: string): string[] {
  const match = css.match(new RegExp(`(?:^|\\n)\\s*${selector}\\s*\\{([^}]*)\\}`));
  assert.ok(match, `no \`${selector}\` rule`);
  return match[1]
    .split(";")
    .map((line) => line.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .sort();
}

describe("the counter's typography is the frontend's", () => {
  test("the font stack leads with Inter (pharmacy client spec), then a platform stack", () => {
    assert.match(
      customProperty(pharmacyCss, "--app-font-family") ?? "",
      /^var\(--font-app-inter\), ui-sans-serif, system-ui,/,
    );
  });

  test("figures and codes are JetBrains Mono", () => {
    assert.match(customProperty(pharmacyCss, "--font-mono") ?? "", /^var\(--font-app-jetbrains-mono\),/);
  });

  test("the same base size and weights", () => {
    for (const name of [
      "--font-size",
      "--font-weight-normal",
      "--font-weight-medium",
      "--font-weight-semibold",
    ]) {
      assert.equal(customProperty(pharmacyCss, name), customProperty(frontendCss, name), name);
    }
  });

  test("the same heading sizes and weights, set in the base layer", () => {
    // The hospital frontend's heading rules have since moved on (tracking, marketing
    // variants), so the sizes are held against the scale rather than against its file.
    const sizes: Record<string, string> = { h1: "2xl", h2: "xl", h3: "lg", h4: "base" };
    for (const [heading, size] of Object.entries(sizes)) {
      const body = ruleBody(pharmacyCss, heading);
      assert.ok(body.includes(`font-size: var(--text-${size})`), `${heading} size`);
      assert.ok(body.includes("font-weight: var(--font-weight-medium)"), `${heading} weight`);
    }
  });

  test("the Render theme owns tracking: tight on headings, loose on mono labels, 0.04em on table headers", () => {
    // Intentional divergence from the hospital frontend (Render-style redesign):
    // headings -0.02em, `.uppercase` mono labels 0.04em, headers 0.04em.
    assert.match(pharmacyCss, /h1,\s*h2,\s*h3,\s*\.font-display\s*\{[^}]*letter-spacing:\s*-0\.02em/);
    assert.match(pharmacyCss, /\.uppercase\s*\{[^}]*letter-spacing:\s*0\.04em/);
  });

  test("table headers are 11px mono uppercase, one rule for the whole app", () => {
    const body = pharmacyCss.match(TABLE_HEADER_RULE)?.[1] ?? "";
    assert.match(body, /font-size:\s*11px\s*!important/);
    assert.match(body, /font-family:\s*var\(--font-mono\)[^;]*!important/);
    assert.match(body, /text-transform:\s*uppercase\s*!important/);
    assert.match(body, /letter-spacing:\s*0\.04em\s*!important/);
  });

  test("only real buttons get the near-black wipe; bg-primary chips and tabs keep the brand fill", () => {
    assert.match(pharmacyCss, /:is\(button, a\):is\(\.rd-btn, \[data-slot='button'\]\)/);
    assert.doesNotMatch(pharmacyCss, /:is\(button, a\)\[class~='bg-primary'\]:not\(\.rd-accent/);
  });

  test("the same button rule", () => {
    assert.deepEqual(ruleBody(pharmacyCss, "button"), ruleBody(frontendCss, "button"));
  });

  test("Tailwind's bold and tracking scales, as the frontend uses them", () => {
    // The frontend overrides neither, so neither may this app.
    for (const name of [
      "--font-weight-bold",
      "--tracking-wide",
      "--tracking-wider",
      "--tracking-widest",
    ]) {
      assert.equal(customProperty(frontendCss, name), null, `frontend now sets ${name}`);
      assert.equal(customProperty(pharmacyCss, name), null, name);
    }
  });

  test("font-black caps at the frontend's heaviest weight", () => {
    assert.equal(customProperty(pharmacyCss, "--font-weight-black"), "700");
  });
});
