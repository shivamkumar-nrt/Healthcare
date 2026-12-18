import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";

/*
 * 19-11-2026: a doctor opening Settings > General got "Permission denied":
 * the Menu Visibility section loaded the full role list (tenant:role:read),
 * which doctors do not hold. It now has its own permission, ticked under
 * General Settings in the role editor, and is shown when the role holds both
 * General Settings read and Menu Visibility read.
 */
const read = (name: string) =>
  fs.readFileSync(path.join(import.meta.dirname, name), "utf8");
const page = read("TenantGeneralSettings.tsx");
const section = read("MenuVisibilitySettings.tsx");
const service = fs.readFileSync(
  path.join(import.meta.dirname, "../../../../services/menu-visibility.service.ts"),
  "utf8",
);

test("Menu Visibility shows only with General Settings and Menu Visibility read", () => {
  assert.match(
    page,
    /const canManageMenus =\s*can\("settings\.general", "read"\) &&\s*can\("settings\.menu-visibility", "read"\);/,
  );
  assert.match(
    page,
    /const canEditMenus = can\("settings\.menu-visibility", "update"\);/,
  );
  assert.match(
    page,
    /\{canManageMenus && \([\s\S]*?Menu Visibility[\s\S]*?<MenuVisibilitySettings canEdit=\{canEditMenus\} \/>/,
  );
});

test("the role picker no longer needs the Roles read right", () => {
  assert.doesNotMatch(section, /rolesService/);
  assert.match(section, /menuVisibilityService\.getRoles\(\)/);
  assert.match(service, /"\/settings\/menu-visibility\/roles"/);
});
