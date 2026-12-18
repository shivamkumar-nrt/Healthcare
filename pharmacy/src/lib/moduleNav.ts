/**
 * The shell of the 23-11-2026 pharmacy design: colour-coded module buttons
 * across the top bar, and a short list of everyday screens down the sidebar.
 *
 * Both are views of the one menu in `navMenu.ts`. A module names the menu
 * groups (or single entries) it drops down; a sidebar entry names a menu
 * entry by its address. Permissions and warehouse mode therefore stay decided
 * in one place: whatever `visibleGroups` hides, these hide too. Pure data and
 * functions, no JSX, so `node --test` can load it.
 */

import { DASHBOARD_LEAF, normalisePath, type NavGroup, type NavLeaf } from './navMenu';

export type ModuleId = 'masters' | 'transactions' | 'accounts' | 'books' | 'gst' | 'stocks' | 'reports';

/** Lucide icon names, resolved by the components. */
export type ShellIcon =
  | 'users'
  | 'arrow-left-right'
  | 'wallet'
  | 'book-open'
  | 'receipt'
  | 'boxes'
  | 'bar-chart'
  | 'layout-dashboard'
  | 'shopping-cart'
  | 'rotate-ccw'
  | 'file-text'
  | 'bell-ring'
  | 'shopping-bag'
  | 'undo'
  | 'file-minus'
  | 'sliders'
  | 'filter'
  | 'alert-circle'
  | 'arrow-down-wide'
  | 'stethoscope'
  | 'layout-grid'
  | 'truck'
  | 'bell'
  | 'settings';

/** One part of a module's drop-down: a whole menu group, or chosen entries of one. */
export interface ModuleSection {
  group: string;
  /** Heading over the part; the group's own label when absent. */
  label?: string;
  /** Only these entries of the group, by address. All of them when absent. */
  hrefs?: readonly string[];
}

export interface ShellModule {
  id: ModuleId;
  label: string;
  icon: ShellIcon;
  sections: readonly ModuleSection[];
}

const BOOK_HREFS = [
  '/accounts/cash-book',
  '/accounts/bank-book',
  '/khata',
  '/accounts/supplier-ledger',
] as const;

const ACCOUNT_HREFS = [
  '/accounts/receipts',
  '/accounts/payments',
  '/expenses',
  '/doctor-commissions',
  '/accounts/auto-posting',
] as const;

/** In the design's order. Each one's colour is the `--module-<id>` token. */
export const SHELL_MODULES: readonly ShellModule[] = [
  {
    id: 'masters',
    label: 'Masters',
    icon: 'users',
    sections: [{ group: 'master' }, { group: 'admin' }],
  },
  {
    id: 'transactions',
    label: 'Transactions',
    icon: 'arrow-left-right',
    sections: [
      { group: 'sales' },
      { group: 'purchase' },
      { group: 'customers' },
      { group: 'clinical' },
      { group: 'delivery' },
    ],
  },
  {
    id: 'accounts',
    label: 'Accounts',
    icon: 'wallet',
    sections: [{ group: 'accounts', hrefs: ACCOUNT_HREFS }],
  },
  {
    id: 'books',
    label: 'Book(s)',
    icon: 'book-open',
    sections: [{ group: 'accounts', label: 'Books', hrefs: BOOK_HREFS }],
  },
  { id: 'gst', label: 'GST', icon: 'receipt', sections: [{ group: 'gst-books' }] },
  { id: 'stocks', label: 'Stocks', icon: 'boxes', sections: [{ group: 'inventory' }] },
  {
    id: 'reports',
    label: 'Reports',
    icon: 'bar-chart',
    sections: [{ group: 'reports' }, { group: 'alerts' }, { group: 'communications' }],
  },
];

export interface ResolvedSection {
  label: string;
  items: NavLeaf[];
}

export interface ResolvedModule extends Omit<ShellModule, 'sections'> {
  sections: ResolvedSection[];
}

/**
 * The modules one role sees, built from the groups it may open (the output of
 * `visibleGroups`). Empty parts are dropped, and so is a module left with none.
 */
export function resolveModules(
  visible: readonly NavGroup[],
  modules: readonly ShellModule[] = SHELL_MODULES,
): ResolvedModule[] {
  const byId = new Map(visible.map((group) => [group.id, group]));
  return modules
    .map((module) => ({
      id: module.id,
      label: module.label,
      icon: module.icon,
      sections: module.sections
        .map((section) => {
          const group = byId.get(section.group);
          if (!group) return null;
          const items = section.hrefs
            ? section.hrefs
                .map((href) => group.items.find((leaf) => leaf.href === href))
                .filter((leaf): leaf is NavLeaf => Boolean(leaf))
            : group.items;
          return items.length > 0 ? { label: section.label ?? group.label, items } : null;
        })
        .filter((section): section is ResolvedSection => section !== null),
    }))
    .filter((module) => module.sections.length > 0);
}

/** The module holding the lit menu entry, or null (dashboard, or off the menu). */
export function moduleOfHref(
  href: string | null,
  modules: readonly ResolvedModule[],
): ModuleId | null {
  if (!href) return null;
  const found = modules.find((module) =>
    module.sections.some((section) => section.items.some((leaf) => leaf.href === href)),
  );
  return found?.id ?? null;
}

// ---------------------------------------------------------------------------
// Sidebar: the everyday screens
// ---------------------------------------------------------------------------

/** Tint of a sidebar icon, as in the design. Resolved to a class by the sidebar. */
export type ShellTint =
  | 'emerald'
  | 'amber'
  | 'violet'
  | 'teal'
  | 'blue'
  | 'rose'
  | 'cyan'
  | 'indigo'
  | 'purple'
  | 'slate';

export interface SidebarEntry {
  label: string;
  icon: ShellIcon;
  tint: ShellTint;
  /**
   * The menu entry this opens. It is shown only when that entry is visible to
   * the role, and lit when that entry is the active one.
   */
  menuHref?: string;
  /** Several screens do one job in different warehouse modes: the first visible wins. */
  menuHrefs?: readonly string[];
  /** Where to go when it is not the menu entry's own address. */
  goTo?: string;
  /** Opens a panel instead of a page. */
  action?: 'more-shortcuts';
}

export interface SidebarSection {
  label: string;
  entries: readonly SidebarEntry[];
}

export const SIDEBAR_SECTIONS: readonly SidebarSection[] = [
  {
    label: 'Sales',
    entries: [
      { label: 'Sales (POS)', icon: 'shopping-cart', tint: 'emerald', menuHref: '/pos' },
      { label: 'Sales Return', icon: 'rotate-ccw', tint: 'amber', menuHref: '/pos?tab=RETURN' },
      { label: 'Pending Prescriptions', icon: 'file-text', tint: 'violet', menuHref: '/rx-queue' },
      { label: 'Refill Reminders', icon: 'bell-ring', tint: 'teal', menuHref: '/reminders' },
    ],
  },
  {
    label: 'Purchase',
    entries: [
      // The entry screen; the receipt register is the menu entry it belongs to.
      { label: 'Purchase', icon: 'shopping-bag', tint: 'blue', menuHref: '/purchase/grn', goTo: '/purchase' },
      { label: 'Purchase Return', icon: 'undo', tint: 'rose', menuHref: '/purchase?tab=RETURN' },
      { label: 'Debit Note', icon: 'file-minus', tint: 'amber', menuHref: '/gst/notes' },
    ],
  },
  {
    label: 'Inventory',
    entries: [
      {
        label: 'Stock Transfer',
        icon: 'arrow-left-right',
        tint: 'cyan',
        menuHrefs: ['/transfers', '/supply'],
      },
      { label: 'Stock Adjustment', icon: 'sliders', tint: 'indigo', menuHref: '/inventory/adjustments' },
      { label: 'Filter Stock', icon: 'filter', tint: 'purple', menuHref: '/inventory' },
      { label: 'Expiry Stock', icon: 'alert-circle', tint: 'amber', menuHref: '/inventory/expiry' },
      { label: 'Low Stock Items', icon: 'arrow-down-wide', tint: 'rose', menuHref: '/inventory/low-stock' },
    ],
  },
  {
    label: 'Customers / Patients',
    entries: [
      { label: 'Patients', icon: 'users', tint: 'emerald', menuHref: '/customers' },
      { label: 'Doctors', icon: 'stethoscope', tint: 'violet', menuHref: '/doctors' },
    ],
  },
  {
    label: 'More',
    entries: [
      { label: 'More Shortcuts', icon: 'layout-grid', tint: 'blue', action: 'more-shortcuts' },
      { label: 'Home Delivery', icon: 'truck', tint: 'indigo', menuHref: '/delivery' },
      { label: 'Expenses', icon: 'receipt', tint: 'rose', menuHref: '/expenses' },
      { label: 'Reports', icon: 'bar-chart', tint: 'teal', menuHref: '/analytics?report=sales' },
      {
        label: 'Notifications',
        icon: 'bell',
        tint: 'amber',
        menuHref: '/communications?channel=notifications',
      },
      { label: 'Settings', icon: 'settings', tint: 'slate', menuHref: '/settings' },
    ],
  },
];

export interface ResolvedSidebarEntry {
  key: string;
  label: string;
  icon: ShellIcon;
  tint: ShellTint;
  /** The page to open; absent for an entry that opens a panel. */
  href?: string;
  /** The menu entry it lights with; absent for a panel. */
  menuHref?: string;
  action?: SidebarEntry['action'];
}

export interface ResolvedSidebarSection {
  label: string;
  entries: ResolvedSidebarEntry[];
}

/**
 * The sidebar one role sees. An entry whose screen the role may not open is
 * left out, a section left empty goes with it; panel entries always show.
 */
export function resolveSidebar(
  visible: readonly NavGroup[],
  sections: readonly SidebarSection[] = SIDEBAR_SECTIONS,
): ResolvedSidebarSection[] {
  const leaves = new Map<string, NavLeaf>();
  for (const group of visible) for (const leaf of group.items) leaves.set(leaf.href, leaf);
  return sections
    .map((section) => ({
      label: section.label,
      entries: section.entries
        .map((entry): ResolvedSidebarEntry | null => {
          const base = { key: `${section.label}:${entry.label}`, label: entry.label, icon: entry.icon, tint: entry.tint };
          if (entry.action) return { ...base, action: entry.action };
          const candidates = entry.menuHrefs ?? (entry.menuHref ? [entry.menuHref] : []);
          const leaf = candidates.map((href) => leaves.get(href)).find(Boolean);
          if (!leaf) return null;
          return { ...base, href: entry.goTo ?? leaf.href, menuHref: leaf.href };
        })
        .filter((entry): entry is ResolvedSidebarEntry => entry !== null),
    }))
    .filter((section) => section.entries.some((entry) => !entry.action));
}

/**
 * Whether a sidebar entry is the current page. The menu decides which entry is
 * active; an entry with its own address (Purchase opens the entry screen) is
 * lit only on that address, so the receipt register does not light it too.
 */
export function sidebarEntryActive(
  entry: ResolvedSidebarEntry,
  activeMenuHref: string | null,
  pathname: string,
  search: string,
): boolean {
  if (!entry.menuHref || entry.menuHref !== activeMenuHref) return false;
  if (!entry.href || entry.href === entry.menuHref) return true;
  const [path, query = ''] = entry.href.split('?');
  if (normalisePath(path) !== normalisePath(pathname)) return false;
  const wanted = new URLSearchParams(query);
  const have = new URLSearchParams(search);
  for (const [key, value] of wanted) if (have.get(key) !== value) return false;
  return true;
}

export const DASHBOARD_HREF = DASHBOARD_LEAF.href;

/** "2026-27": the Indian financial year (April to March) a date falls in. */
export function financialYearLabel(date: Date = new Date()): string {
  const year = date.getFullYear();
  const start = date.getMonth() >= 3 ? year : year - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
