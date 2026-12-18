/**
 * Sorting a module's tabs into the two-row strip (§ pharmacy redesign).
 *
 * The pharmacy module reached twenty-seven tabs, and a single `whitespace-nowrap`
 * row stopped being navigation somewhere around fifteen — it became a thing you
 * scroll while looking for a word you already know.
 *
 * The group is a **tag on the tab**, not a nested array, and that is the whole
 * design. Everything in the layout works on a flat `module.tabs`: permission
 * filtering, branch hiding, multi-pharmacy hiding, `tabs[0]` as the landing
 * tab, `find(tab => tab.id === …)` for the active one. Nesting would have meant
 * rewriting all of it and re-testing eleven modules to change the look of one.
 * Tagging leaves every one of those untouched, so grouping is something the
 * header does at render time over whatever tabs survived the filters.
 */

export type GroupedTab = {
  id: string;
  label: string;
  group?: string;
};

export type NavGroupDef = {
  id: string;
  label: string;
};

/**
 * The groups worth showing, in the order the module declared them.
 *
 * Built from the tabs that survived filtering rather than from the module
 * definition, so a group whose every tab was withheld by permissions
 * disappears instead of opening onto an empty row.
 *
 * Order comes from the declaration, never from the data: pharmacy reads
 * buy → stock → sell → books, and sorting by anything the tabs know about
 * would scatter that.
 */
export function visibleNavGroups(
  tabs: readonly GroupedTab[],
  declared: readonly NavGroupDef[] | undefined,
): NavGroupDef[] {
  if (!declared?.length) {
    return [];
  }
  const present = new Set(
    tabs.map((tab) => tab.group).filter((group): group is string => !!group),
  );
  return declared.filter((group) => present.has(group.id));
}

/**
 * Which group is open, given the tab that is.
 *
 * Derived from the active tab rather than held as its own state. A deep link
 * straight to `/pharmacy/suppliers` has to land with Purchase already open,
 * and a second source of truth would eventually disagree with the page on
 * screen.
 *
 * Falls back to the first group when the active tab carries no group — which
 * happens for a tab somebody added and forgot to tag. Showing the first group
 * is wrong in a small way; showing an empty strip is wrong in a way that
 * strands the user.
 */
export function resolveActiveGroupId(
  groups: readonly NavGroupDef[],
  activeTab: GroupedTab | undefined,
): string | null {
  if (groups.length === 0) {
    return null;
  }
  const matched = groups.find((group) => group.id === activeTab?.group);
  return matched?.id ?? groups[0].id;
}

/**
 * The second row: the open group's tabs.
 *
 * A module with no groups returns everything, which is exactly the single row
 * the strip rendered before any of this existed.
 */
export function tabsForGroup<T extends GroupedTab>(
  tabs: readonly T[],
  activeGroupId: string | null,
): T[] {
  if (activeGroupId === null) {
    return [...tabs];
  }
  return tabs.filter((tab) => tab.group === activeGroupId);
}

/**
 * Where opening a group should take you.
 *
 * Its first surviving tab. Switching group without navigating would leave the
 * strip showing one group and the page belonging to another — the state that
 * makes a user distrust the whole header.
 */
export function firstTabOfGroup<T extends GroupedTab>(
  tabs: readonly T[],
  groupId: string,
): T | undefined {
  return tabs.find((tab) => tab.group === groupId);
}
