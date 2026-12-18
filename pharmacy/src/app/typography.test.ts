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
  test("the same font stack, with Inter in front (pharmacy client spec)", () => {
    assert.equal(
      customProperty(pharmacyCss, "--app-font-family"),
      `var(--font-app-inter), ${customProperty(frontendCss, "--app-font-family")}`,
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

  test("the same heading rules, with no letter-spacing of their own", () => {
    for (const heading of ["h1", "h2", "h3", "h4"]) {
      assert.deepEqual(ruleBody(pharmacyCss, heading), ruleBody(frontendCss, heading), heading);
    }
    // The one exception is the shared table-header rule, which resets spacing.
    assert.doesNotMatch(pharmacyCss.replace(TABLE_HEADER_RULE, ""), /letter-spacing\s*:/);
  });

  test("the same table-header rule", () => {
    const body = (css: string) => css.match(TABLE_HEADER_RULE)?.[1];
    assert.ok(body(pharmacyCss), "pharmacy table-header rule");
    assert.equal(body(pharmacyCss), body(frontendCss));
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
