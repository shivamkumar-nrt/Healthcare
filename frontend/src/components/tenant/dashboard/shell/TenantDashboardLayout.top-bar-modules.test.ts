import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, test } from "node:test";

/**
 * The modules live in the top bar (11-11-2026).
 *
 * The left rail is gone on desktop: its module icons sit in the header, after
 * the branch switcher, and the header's "Modules" dropdown that listed the same
 * modules a second time is removed. The active module's groups and tabs moved
 * out of the header into one row beneath it, the row the docked layout used to
 * show, so the docked/default toggle and the hide-sidebar button have nothing
 * left to switch and are gone too. Phones keep the drawer and their tab row.
 *
 * 12-11-2026: the modules show their names instead of icons, always on one
 * line (`TopBarModuleNav`, fitting rules in `top-bar-module-fit.ts`).
 */

const source = fs.readFileSync(
  path.join(import.meta.dirname, "TenantDashboardLayout.tsx"),
  "utf8",
);

const navSource = fs.readFileSync(
  path.join(import.meta.dirname, "TopBarModuleNav.tsx"),
  "utf8",
);

const header = source.slice(
  source.indexOf("<header"),
  source.indexOf("</header>"),
);

describe("modules are in the top bar", () => {
  // 19-11-2026: a module hidden from the role (Menu Visibility) showed while
  // it was open and vanished on leaving it. It is now never drawn.
  test("a hidden module is left out even while it is open", () => {
    assert.match(
      source,
      /const visibleModules = visibleMenuModules\(\s*effectiveModules,\s*hiddenMenus,?\s*\);/,
    );
  });

  test("the desktop sidebar draws every permitted module (top-bar tabs hidden on lg+)", () => {
    // The sidebar replaced the top-bar module tabs on desktop.
    assert.doesNotMatch(header, /<TopBarModuleNav/);
    assert.match(
      source,
      /<TenantDesktopSidebar\s+modules=\{visibleModules\}\s+activeModuleId=\{isStandalonePage \? null : displayActiveModule\.id\}/,
    );
    assert.match(source, /onSelectModule=\{handleModuleChange\}/);
    assert.ok(navSource.includes('aria-label="Modules"'), "module nav landmark");
    assert.match(navSource, /onClick=\{\(\) => onSelect\(module\)\}/);
    assert.match(navSource, /aria-current=\{isModuleActive \? "page" : undefined\}/);
    // Names, not icons (12-11-2026).
    assert.match(navSource, />\s*\{labelOf\(module\)\}\s*<\/button>/);
    assert.doesNotMatch(navSource, /module\.icon/);
  });

  test("the module row stays on one line: no wrapping and no sideways scroll", () => {
    const navTag = navSource.slice(navSource.indexOf("<nav"));
    assert.match(navTag, /overflow-hidden/);
    assert.doesNotMatch(navSource, /overflow-x-auto|flex-wrap/);
    assert.match(navSource, /whitespace-nowrap/);
    // It measures itself and falls back to short names, then a More menu.
    assert.match(navSource, /new ResizeObserver\(/);
    assert.match(navSource, /fitTopBarModules\(/);
    assert.match(navSource, /\bMore\b/);
  });

  test("the live clock is gone from the top bar (11-11-2026)", () => {
    assert.doesNotMatch(source, /<LiveClock/);
    assert.doesNotMatch(source, /function LiveClock/);
  });

  test("the branch switcher stays, and the modules dropdown is gone", () => {
    assert.ok(header.includes("Switch Branch"));
    assert.doesNotMatch(source, /<DropdownMenuLabel[^>]*>\s*Modules\s*</);
  });
});

describe("the desktop sidebar (intentional, requested by the user)", () => {
  const sidebarSource = fs.readFileSync(
    path.join(import.meta.dirname, "TenantDesktopSidebar.tsx"),
    "utf8",
  );

  test("a desktop sidebar is drawn, collapsible and remembered", () => {
    assert.ok(source.includes("{/* Desktop Sidebar */}"));
    assert.match(source, /sidebarExpanded/);
    assert.match(source, /localStorage\.setItem\(SIDEBAR_EXPANDED_KEY/);
    assert.match(source, /useState\(true\)/);
    assert.match(sidebarSource, /hidden lg:flex/);
    assert.match(sidebarSource, /w-60/);
    assert.match(sidebarSource, /w-16/);
  });

  test("the sidebar lists modules and the open module's tabs", () => {
    assert.match(sidebarSource, /aria-current=\{isTabActive \? "page" : undefined\}/);
    assert.match(sidebarSource, /onSelectTab\(module, tab\)/);
    assert.match(sidebarSource, /onSelectModule\(module\)/);
    assert.match(source, /submenus=\{topBarSubmenus\}/);
  });

  test("the old docked layout toggle stays gone", () => {
    assert.doesNotMatch(source, /toggleLayoutMode/);
    assert.doesNotMatch(source, /isDocked/);
    assert.doesNotMatch(source, /toggleNavRail/);
  });
});

describe("the active module's tabs are not in a row under the header", () => {
  test("the header itself no longer carries the tabs", () => {
    assert.doesNotMatch(header, /groupedTabs\.map\(/);
    assert.doesNotMatch(header, /navGroups\.map\(/);
  });

  test("no desktop tab row is drawn at all (17-11-2026)", () => {
    // Modules carry their tabs in the top bar, and the dashboard's only tab
    // (Overview) is the dashboard itself.
    assert.ok(!source.includes("{/* Module Tab Row"));
    assert.doesNotMatch(source, /hidden lg:flex h-10/);
  });
});

/**
 * 18-11-2026: every module stays on the top bar on every page, as it did
 * before the 17-11-2026 "focused" bar, with the extra ones in "More". A
 * module's tabs open in a dropdown on hover; choosing one opens its page. Only
 * the open module is lit on the bar, and its open tab is lit in the dropdown.
 */
describe("module tabs open from the top bar on hover", () => {
  test("the bar no longer swaps the modules for the open module's tabs", () => {
    assert.doesNotMatch(source, /isTopBarFocused/);
    assert.doesNotMatch(header, /focus=\{/);
    assert.doesNotMatch(navSource, /fitTopBarTabs|otherModules/);
  });

  test("the layout hands every module's tabs to the sidebar", () => {
    assert.match(source, /submenus=\{topBarSubmenus\}/);
    assert.match(
      source,
      /activeTabId=\{isStandalonePage \? null : displayActiveTab\.id\}/,
    );
    assert.match(source, /onSelectTab=\{handleModuleTabSelect\}/);
    assert.match(source, /visibleModules\.map\(\(module\) => \{\s*const tabs = submenuTabsOf\(module\);/);
  });

  test("a module's menu lists its tabs by the same rules as its strip", () => {
    const fn = source.slice(
      source.indexOf("const submenuTabsOf"),
      source.indexOf("const topBarSubmenus"),
    );
    assert.match(fn, /canSeeTenantNavigationTab\(/);
    assert.match(fn, /activeClinic\.allowedTabs\?\.\[module\.id\]/);
    assert.match(fn, /!tab\.shownUnder/);
    assert.match(fn, /visibleMenuTabs\(/);
    // The open module keeps its open tab even when it is hidden from the role.
    assert.match(fn, /return visibleTabs;/);
  });

  test("choosing a tab opens that module on that tab", () => {
    const fn = source.slice(
      source.indexOf("const handleModuleTabSelect"),
      source.indexOf("const handleTabChange"),
    );
    assert.match(fn, /openExternalTab\(tab\)/);
    assert.match(fn, /setActiveModuleId\(module\.id\)/);
    assert.match(fn, /setActiveTabId\(tab\.id\)/);
    assert.match(fn, /navigate\(`\/\$\{module\.id\}\/\$\{tab\.id\}`\)/);
  });

  test("the dropdown opens on hover and lights only the open tab", () => {
    assert.match(navSource, /<HoverCard\s/);
    assert.match(navSource, /<HoverCardTrigger asChild>\{button\}<\/HoverCardTrigger>/);
    assert.match(
      navSource,
      /module\.id === activeModuleId && tab\.id === activeTabId/,
    );
    assert.match(navSource, /style=\{isActive \? SUBMENU_ACTIVE_STYLE : undefined\}/);
    // The bar lights the module, never a tab.
    assert.match(navSource, /style=\{isModuleActive \? ACTIVE_STYLE : undefined\}/);
  });

  test("modules in More carry their tabs as a submenu", () => {
    assert.match(navSource, /<DropdownMenuSub key=\{module\.id\}>/);
    assert.match(navSource, /onClick=\{\(\) => selectTab\(module, tab\)\}/);
  });

  test("the open tab is never undefined, even for a module with no tabs", () => {
    // 17-11-2026: OPD-only mode on /dashboard/overview fell back to an empty
    // OPD module and crashed reading `displayActiveTab.id`.
    assert.match(
      source,
      /activeTabMatch \?\?\s*effectiveTabs\[0\] \?\?\s*displayActiveModule\.tabs\[0\] \?\?\s*activeTab\s*\)/,
    );
  });

  test("phones show no Overview tab row on the dashboard", () => {
    assert.match(
      source,
      /\{!isStandalonePage && !isDashboardModule && \(\s*<div className="lg:hidden h-12/,
    );
  });
});

describe("phones are unchanged", () => {
  test("the drawer and the mobile tab row stay", () => {
    assert.ok(source.includes("{/* Mobile Drawer Sidebar */}"));
    assert.ok(source.includes("{/* Mobile Tabs Bar"));
  });
});
