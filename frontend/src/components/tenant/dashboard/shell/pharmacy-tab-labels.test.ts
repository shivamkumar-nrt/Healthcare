import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";
import { TEST_MANIFEST_SOURCE } from "../../../../lib/__fixtures__/test-manifest.ts";

/**
 * A tab must open the page it names.
 *
 * Renaming a tab is three edits, not one: the strip, the page's own
 * `<PageHeader title>`, and the route's SEO title. Doing the first alone leaves
 * a user clicking "Purchase Bills" and landing on a page headed "Payables" —
 * which reads as having navigated somewhere unintended, and is exactly what
 * shipped when Payables was relabelled and the page underneath was not.
 *
 * Nothing catches that: all three are strings, all three typecheck, and no
 * runtime path compares them. So they are compared here.
 *
 * The tab may be a **prefix** of the page title, because the strip is tight and
 * "GRN" opening "GRN Register" is a deliberate shortening rather than a
 * mismatch. What it may not be is a different word.
 */
const SHELL = import.meta.dirname;
const SRC = path.resolve(SHELL, "../../../..");

// The labels come from the navigation manifest, which is where the strip is
// declared. Parsing the layout for them stopped being possible when the tree
// moved to the API, and importing is better anyway: this now compares the exact
// string the shell renders rather than a copy of it that happened to parse.
/**
 * From the tree as written: the module is dormant, so what ships is one tab.
 * The tab-to-page agreement below is a property of the module's design and is
 * what reviving it would have to still hold.
 */
const PHARMACY_MODULE = (() => {
  const found = TEST_MANIFEST_SOURCE.modules.find(
    (entry) => entry.id === "pharmacy",
  );
  assert.ok(found, "the pharmacy module is gone from the navigation manifest");
  return found;
})();

// A tab that opens a separately deployed app names no page here, so there is
// no title to agree with. That it has no page is asserted below instead.
const EXTERNAL_TABS = PHARMACY_MODULE.tabs.filter((tab) => !!tab.externalApp);

const TABS = PHARMACY_MODULE.tabs
  .filter((tab) => !!tab.group && !tab.externalApp)
  .map((tab) => ({ id: tab.id, label: tab.label }));

const routeSource = (tabId: string) =>
  fs.readFileSync(
    path.join(SRC, "app/(tenant)/tenant/(dashboard)/pharmacy", tabId, "page.tsx"),
    "utf8",
  );

/**
 * The component a route renders, found through the route's own import.
 *
 * Resolved from the `@/...` specifier rather than by guessing
 * `features/pharmacy/<Name>.tsx`, because the accounting screens live in a
 * subfolder and a name-based guess silently reported them as missing. Reading
 * the import is also what the route actually does, so the test cannot pass
 * against a file the app does not load.
 */
const componentSource = (route: string, name: string) => {
  const specifier = new RegExp(
    `import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"(@/[^"]+)"`,
  ).exec(route)?.[1];

  const candidates = specifier
    ? [path.join(SRC, `${specifier.slice("@/".length)}.tsx`)]
    : [
        path.join(SRC, "components/tenant/features/pharmacy", `${name}.tsx`),
        path.join(
          SRC,
          "components/tenant/features/pharmacy/accounting",
          `${name}.tsx`,
        ),
      ];

  const found = candidates.find((candidate) => fs.existsSync(candidate));
  return found ? fs.readFileSync(found, "utf8") : null;
};

/**
 * Pages whose header is not a literal.
 *
 * These take their title from the tab that opened them, so they cannot
 * disagree with it — checking a string that is derived from the string it is
 * being checked against would prove nothing. Listed by name rather than
 * skipped silently, so a page that stops deriving its title gets noticed.
 */
const DERIVES_ITS_OWN_TITLE = new Set([
  "pos",
  "pos-settings",
  "warehouses",
  "pharmacies",
]);

/** The module already names itself in the strip, so the page may repeat it. */
const MODULE_PREFIX = "Pharmacy ";

const normalise = (value: string) =>
  value.startsWith(MODULE_PREFIX) ? value.slice(MODULE_PREFIX.length) : value;

describe("the pharmacy tab strip parses, so nothing below is vacuous", () => {
  test("every tab came back with a label", () => {
    assert.ok(TABS.length >= 56, `parsed only ${TABS.length} tabs`);
    assert.ok(TABS.every((tab) => tab.label.length > 0));
  });
});

describe("every pharmacy tab opens the page it names", () => {
  for (const tab of TABS) {
    test(`${tab.id} agrees with its page`, () => {
      const route = routeSource(tab.id);

      const seo = /title:\s*"([^"]+)"/.exec(route);
      assert.ok(seo, `${tab.id} has no SEO title`);
      assert.ok(
        normalise(seo[1]).startsWith(tab.label),
        `tab says "${tab.label}" but the route's SEO title says "${seo[1]}"`,
      );

      if (DERIVES_ITS_OWN_TITLE.has(tab.id)) {
        return;
      }

      const componentName = /<([A-Za-z0-9_]+) \/>/.exec(route)?.[1];
      assert.ok(componentName, `${tab.id} renders no component`);
      const source = componentSource(route, componentName);
      assert.ok(source, `${componentName} was not found`);

      const header = /<PageHeader\s+title="([^"]+)"/.exec(source);
      assert.ok(header, `${componentName} has no literal PageHeader title`);
      assert.ok(
        normalise(header[1]).startsWith(tab.label),
        `tab says "${tab.label}" but the page is headed "${header[1]}"`,
      );
    });
  }
});

describe("the pages that derive their title still derive it", () => {
  for (const tabId of DERIVES_ITS_OWN_TITLE) {
    test(`${tabId} takes its heading from the tab`, () => {
      const route = routeSource(tabId);
      const componentName = /<([A-Za-z0-9_]+) \/>/.exec(route)?.[1];
      const source = componentName ? componentSource(route, componentName) : null;
      if (!source) {
        // Some of these render a shell component from elsewhere; the SEO title
        // check above already covers them, and inventing a path here would
        // make the test lie about what it verified.
        return;
      }
      const literal = /<PageHeader\s+title="([^"]+)"/.exec(source);
      assert.equal(
        literal,
        null,
        `${componentName} now hard-codes "${literal?.[1]}" — take it off this list and let the check above compare it`,
      );
    });
  }
});

/**
 * The other half of the exemption above.
 *
 * If a page were ever added at an external tab's path, the tab would keep
 * opening the other app and the page would be unreachable from the strip -
 * live code nobody can get to, and no test failing. So the absence is asserted
 * rather than assumed.
 */
describe("a pharmacy tab that opens another app", () => {
  test("names an app and no page in this build", () => {
    for (const tab of EXTERNAL_TABS) {
      const page = path.join(
        SRC,
        "app/(tenant)/tenant/(dashboard)/pharmacy",
        tab.id,
        "page.tsx",
      );

      assert.ok(tab.externalApp?.trim(), `${tab.id} names no app`);
      assert.equal(
        fs.existsSync(page),
        false,
        `${tab.id} opens ${tab.externalApp} but a page exists at ${page}`,
      );
    }
  });
});
