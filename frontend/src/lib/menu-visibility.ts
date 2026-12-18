/**
 * Per-role menu visibility (Settings › General › Menu Visibility, 13-11-2026).
 *
 * A clinic can hide top-bar modules and tabs from the users of a role. An
 * entry is a module id (`opd`) for a whole module or `module/tab`
 * (`opd/referrals`) for one tab. Hiding is display only: the role's
 * permissions still decide what can be opened, so the shell keeps routing on
 * the permitted lists and only *draws* the visible ones.
 */

/** Never hideable: Settings › General is where hiding is undone. */
export const LOCKED_MENU_ITEMS: ReadonlySet<string> = new Set([
  "administration",
  "administration/general",
]);

/** Fired after a save so an open shell re-reads its own role's menus. */
export const MENU_VISIBILITY_CHANGED_EVENT = "klinivate:menu-visibility-changed";

export function menuTabKey(moduleId: string, tabId: string): string {
  return `${moduleId}/${tabId}`;
}

/**
 * The modules to draw. A hidden module is never drawn, not even while it is
 * open (19-11-2026): keeping the open one made a hidden OPD show on its own
 * page and vanish on moving to Patients. Its pages still open by URL; the bar
 * just has nothing lit there.
 */
export function visibleMenuModules<T extends { id: string }>(
  modules: T[],
  hidden: ReadonlySet<string>,
): T[] {
  if (hidden.size === 0) return modules;
  return modules.filter((module) => !hidden.has(module.id));
}

/** The tabs to draw for one module; the open tab always stays. */
export function visibleMenuTabs<T extends { id: string }>(
  moduleId: string,
  tabs: T[],
  hidden: ReadonlySet<string>,
  activeTabId: string | null,
): T[] {
  if (hidden.size === 0) return tabs;
  return tabs.filter(
    (tab) =>
      !hidden.has(menuTabKey(moduleId, tab.id)) || tab.id === activeTabId,
  );
}

/**
 * The role the editor opens on: the signed-in user's own when it is listed,
 * so a change shows on their own top bar at once; otherwise the first role.
 */
export function pickInitialMenuRole(
  roleIds: readonly string[],
  currentRoleId: string | null,
): string {
  if (currentRoleId && roleIds.includes(currentRoleId)) return currentRoleId;
  return roleIds[0] ?? "";
}

/** Shows or hides one entry, keeping the list free of duplicates. */
export function setMenuItemVisible(
  hiddenItems: readonly string[],
  item: string,
  visible: boolean,
): string[] {
  if (LOCKED_MENU_ITEMS.has(item)) {
    return hiddenItems.filter((entry) => entry !== item);
  }
  const without = hiddenItems.filter((entry) => entry !== item);
  return visible ? without : [...without, item];
}
