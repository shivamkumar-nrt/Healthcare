import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

/**
 * The EMR is light only (user request, 05-11-2026): the Dark Theme toggle is
 * gone, and anyone who had chosen dark is brought back to light.
 */

const src = path.join(import.meta.dirname, "..");
const read = (...parts: string[]) =>
  fs.readFileSync(path.join(src, ...parts), "utf8");

const HEADERS = {
  tenant: read("components", "tenant", "dashboard", "shell", "TenantDashboardLayout.tsx"),
  admin: read("components", "shared", "layoutComponent.tsx"),
};
const CONTEXTS = {
  root: read("contexts", "ThemeContext.tsx"),
  tenant: read("components", "tenant", "dashboard", "contexts", "ThemeContext.tsx"),
};

test("no header offers a theme toggle", () => {
  for (const [name, source] of Object.entries(HEADERS)) {
    assert.doesNotMatch(source, /toggleTheme/, `${name} header still toggles`);
    assert.doesNotMatch(source, /Dark theme|Toggle Theme/, `${name} header`);
    assert.doesNotMatch(source, /<Moon\b/, `${name} header still shows the moon`);
  }
});

test("the theme contexts are light only and clear a saved dark choice", () => {
  for (const [name, source] of Object.entries(CONTEXTS)) {
    assert.doesNotMatch(source, /toggleTheme/, `${name} context still toggles`);
    assert.doesNotMatch(source, /getItem\("theme"\)/, `${name} reads a saved theme`);
    assert.match(source, /classList\.remove\("dark"\)/, `${name} must drop dark`);
  }
});
