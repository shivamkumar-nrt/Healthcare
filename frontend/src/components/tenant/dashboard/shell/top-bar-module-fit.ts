/**
 * Decides how the top bar's module names fit on one line (12-11-2026).
 *
 * 1. Every full name fits -> show full names.
 * 2. Otherwise every short name fits -> show short names.
 * 3. Otherwise show as many short names as fit next to a "More" menu, which
 *    lists the rest. The open module is kept on the bar, never in "More".
 *
 * Pure so it can be tested without a browser; the component measures the
 * widths and passes them in.
 */

const SHORT_LABEL_OVERRIDES: Record<string, string> = {
  Administration: "Admin",
};

export function shortModuleLabel(label: string): string {
  const override = SHORT_LABEL_OVERRIDES[label];
  if (override) return override;
  return label.split(" & ")[0].trim();
}

export type TopBarModuleFit = {
  mode: "full" | "short";
  /** Indexes of the modules drawn on the bar, in list order. */
  visible: number[];
};

export function fitTopBarModules({
  available,
  fullWidths,
  shortWidths,
  gap,
  moreWidth,
  activeIndex,
}: {
  available: number;
  fullWidths: number[];
  shortWidths: number[];
  gap: number;
  moreWidth: number;
  activeIndex: number;
}): TopBarModuleFit {
  const all = fullWidths.map((_, index) => index);
  const rowWidth = (widths: number[]) =>
    widths.reduce((sum, width) => sum + width, 0) +
    gap * Math.max(widths.length - 1, 0);

  // Not measured yet (first paint, or the bar is hidden on phones).
  if (available <= 0) return { mode: "full", visible: all };

  if (rowWidth(fullWidths) <= available) return { mode: "full", visible: all };
  if (rowWidth(shortWidths) <= available) {
    return { mode: "short", visible: all };
  }

  // Each module on the bar costs its width plus the gap before the next item;
  // the last item is the "More" button.
  const budget = available - moreWidth;
  const chosen = new Set<number>();
  let used = 0;

  if (activeIndex >= 0 && activeIndex < shortWidths.length) {
    chosen.add(activeIndex);
    used += shortWidths[activeIndex] + gap;
  }

  for (const index of all) {
    if (chosen.has(index)) continue;
    const cost = shortWidths[index] + gap;
    if (used + cost > budget) break;
    chosen.add(index);
    used += cost;
  }

  return { mode: "short", visible: all.filter((index) => chosen.has(index)) };
}

/**
 * A module's tabs as its top-bar hover menu draws them (18-11-2026).
 *
 * Grouped modules (pharmacy) show one titled section per group, in declared
 * order; tabs a grouped module forgot to tag still appear, in an untitled
 * section at the end, so no page becomes unreachable. Ungrouped modules are
 * one untitled section. Empty sections are dropped.
 */
export type SubmenuSection<Tab> = {
  id: string;
  label: string | null;
  tabs: Tab[];
};

export function topBarSubmenuSections<
  Tab extends { id: string; group?: string },
>(
  tabs: readonly Tab[],
  groups: readonly { id: string; label: string }[],
): SubmenuSection<Tab>[] {
  if (groups.length === 0) {
    return tabs.length > 0 ? [{ id: "all", label: null, tabs: [...tabs] }] : [];
  }
  const groupIds = new Set(groups.map((group) => group.id));
  const sections: SubmenuSection<Tab>[] = groups.map((group) => ({
    id: group.id,
    label: group.label,
    tabs: tabs.filter((tab) => tab.group === group.id),
  }));
  const untagged = tabs.filter((tab) => !tab.group || !groupIds.has(tab.group));
  if (untagged.length > 0) {
    sections.push({ id: "other", label: null, tabs: untagged });
  }
  return sections.filter((section) => section.tabs.length > 0);
}

/** A hover menu is drawn only when the module offers more than one tab. */
export function hasTopBarSubmenu(tabs: readonly unknown[] | undefined): boolean {
  return (tabs?.length ?? 0) > 1;
}
