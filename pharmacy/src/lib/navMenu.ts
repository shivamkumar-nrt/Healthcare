/**
 * The one main menu: every screen, grouped the way a pharmacy thinks about its
 * day. The groups and their entries follow the Pharmacy ERP menu tree, in its
 * order; screens the tree does not name (Tablet POS, indents, vials, Tally…)
 * sit at the end of the group they belong with rather than being dropped.
 *
 * It used to be two menus - a row of top-bar categories with hand-written
 * dropdowns, and a flat sidebar of twenty-one links - that listed overlapping
 * screens under different names, and only one of them checked permissions.
 * Pure data and pure functions here, so the sidebar, the breadcrumb and the
 * tests all read the same list, and no JSX so `node --test` can load it.
 */

import type { PermissionKey } from './rbacStore';

/** Resolved to a lucide icon by the sidebar; kept as a name so this file stays JSX-free. */
import type { StockSupplyMode } from './stockSupplyMode';

export type NavIcon =
  | 'dashboard'
  | 'master'
  | 'sales'
  | 'purchase'
  | 'inventory'
  | 'customers'
  | 'clinical'
  | 'accounts'
  | 'gst'
  | 'delivery'
  | 'reports'
  | 'alerts'
  | 'communications'
  | 'admin';

export interface NavLeaf {
  label: string;
  /** Path plus any query that selects a tab or view, e.g. `/pos?tab=RETURN`. */
  href: string;
  /**
   * Hidden when the signed-in role lacks it: a link the API refuses teaches
   * nothing. A list means any one of them will do - for a screen whose
   * endpoints accept more than one grant, gating on only one would hide it from
   * people who can use it.
   */
  requires?: PermissionKey | readonly PermissionKey[];
  /**
   * Shown only in these warehouse-management modes (absent: every mode).
   * Godown screens exist only in godown mode, internal supply only with a
   * godown or hub.
   */
  supplyModes?: readonly StockSupplyMode[];
  badge?: string;
  /**
   * Older addresses that open the same screen. The stock bell's
   * `/inventory?filter=alerts` shows the item list, so it is Items that lights.
   */
  aliases?: readonly string[];
  /**
   * Kept out of the menu and search while the screen still works by address.
   * E-commerce (storefront, online orders, gateway, courier) is parked: only
   * home delivery of portal refills is in use.
   */
  hidden?: boolean;
}

export interface NavGroup {
  id: string;
  label: string;
  icon: NavIcon;
  items: NavLeaf[];
}

/** The landing page. Outside every group: it is where the day starts, not a module. */
export const DASHBOARD_LEAF: NavLeaf = { label: 'Dashboard', href: '/' };

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: 'master',
    label: 'Master',
    icon: 'master',
    items: [
      {
        label: 'Products / Medicines',
        href: '/inventory?view=items',
        requires: 'CAN_MANAGE_INVENTORY',
        // Import is a tab of the catalogue, not of Batch Stock.
        // `/inventory/item?id=` is one item's history, opened from this list.
        aliases: ['/inventory?filter=alerts', '/inventory?view=import', '/inventory/item'],
      },
      // The catalogue lists share one screen, opened on the list named in the
      // query. Reading them is open to everyone who fills in or picks an item,
      // which is the same set that can open Items — editing them is checked on
      // the screen itself. The smaller lists sit as tabs beside the entry they
      // belong with, so each is an alias of that entry.
      {
        label: 'Categories & Salt',
        href: '/masters?kind=category',
        requires: 'CAN_MANAGE_INVENTORY',
        aliases: [
          '/masters',
          '/masters?kind=dosage-form',
          '/masters?kind=therapeutic-class',
          '/masters?kind=substitute-group',
          '/masters?kind=salt',
          '/masters?kind=salt-group',
          '/masters?kind=unit',
        ],
      },
      {
        label: 'Manufacturers',
        href: '/masters?kind=manufacturer',
        requires: 'CAN_MANAGE_INVENTORY',
        aliases: ['/masters?kind=division', '/masters?kind=brand'],
      },
      { label: 'HSN & GST', href: '/masters?kind=hsn', requires: 'CAN_MANAGE_INVENTORY' },
      { label: 'Suppliers', href: '/suppliers', requires: 'CAN_EDIT_PURCHASE_PTR' },
      {
        label: 'Warehouses',
        href: '/warehouses',
        requires: 'CAN_MANAGE_BRANCHES',
        supplyModes: ['godown'],
      },
      {
        label: 'Racks / Locations',
        href: '/storage-locations',
        requires: 'CAN_MANAGE_INVENTORY',
      },
      { label: 'Expense Masters', href: '/expense-heads', requires: 'CAN_VIEW_ACCOUNTING' },
    ],
  },
  {
    id: 'sales',
    label: 'Sales',
    icon: 'sales',
    items: [
      { label: 'Pharmacy POS', href: '/pos', requires: 'CAN_CREATE_POS_BILL', badge: 'Alt+P' },
      { label: 'Prescription Sale', href: '/pos?tab=RX', requires: 'CAN_CREATE_POS_BILL' },
      { label: 'Sales Register', href: '/reports', requires: 'CAN_VIEW_CONSOLIDATED_ANALYTICS' },
      // Raising the return note is a counter act: `POST credit-notes` asks for
      // dispensing:issue, not the refund grant, which only pays a refund out later.
      { label: 'Sales Return', href: '/pos?tab=RETURN', requires: 'CAN_CREATE_POS_BILL' },
      // Three tabs, each under its own grant: collections and closures take
      // payment or accounting, the dues list reads bills.
      {
        label: 'Payment',
        href: '/sales/payments',
        requires: ['CAN_RECORD_PAYMENTS', 'CAN_VIEW_ACCOUNTING', 'CAN_VIEW_PATIENT_LOGS'],
      },
      { label: 'Invoice', href: '/sales/invoices', requires: 'CAN_VIEW_PATIENT_LOGS' },
      { label: 'Returns Register', href: '/returns', requires: 'CAN_PROCESS_SALES_RETURNS' },
    ],
  },
  {
    id: 'purchase',
    label: 'Purchase',
    icon: 'purchase',
    items: [
      // Suggestions, purchase indents and supplier quotations, as tabs.
      { label: 'Purchase Suggestion / Indent', href: '/reorder', requires: 'CAN_EDIT_PURCHASE_PTR' },
      { label: 'Purchase Order', href: '/purchase/orders', requires: 'CAN_EDIT_PURCHASE_PTR' },
      // The receipt register. Recording a receipt without an order is the entry
      // screen at `/purchase`, which is reached from here and lights it.
      {
        label: 'Goods Receipt',
        href: '/purchase/grn',
        requires: ['CAN_EDIT_PURCHASE_PTR', 'CAN_MANAGE_STOCK'],
        aliases: ['/purchase'],
      },
      // Bills and the checks read for purchase or the books; writing is purchase.
      {
        label: 'Purchase Invoice',
        href: '/purchase/invoices',
        requires: ['CAN_EDIT_PURCHASE_PTR', 'CAN_VIEW_ACCOUNTING'],
      },
      {
        label: 'Purchase Checking',
        href: '/purchase/checking',
        requires: ['CAN_EDIT_PURCHASE_PTR', 'CAN_VIEW_ACCOUNTING'],
      },
      { label: 'Purchase Import', href: '/purchase/import', requires: 'CAN_EDIT_PURCHASE_PTR' },
      { label: 'Purchase Return', href: '/purchase?tab=RETURN', requires: 'CAN_EDIT_PURCHASE_PTR' },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    icon: 'inventory',
    items: [
      { label: 'Stock Dashboard', href: '/inventory/dashboard', requires: 'CAN_MANAGE_STOCK' },
      { label: 'Batch Stock', href: '/inventory', requires: 'CAN_MANAGE_INVENTORY' },
      { label: 'Stock Ledger', href: '/inventory/ledger', requires: 'CAN_MANAGE_STOCK' },
      { label: 'Expiry', href: '/inventory/expiry', requires: 'CAN_MANAGE_INVENTORY' },
      { label: 'Low Stock', href: '/inventory/low-stock', requires: 'CAN_MANAGE_INVENTORY' },
      {
        label: 'Dead / Slow Stock',
        href: '/inventory/movement',
        requires: ['CAN_MANAGE_STOCK', 'CAN_VIEW_COSTS'],
      },
      // The adjustment endpoint takes stock or dispensing; stock takes need stock.
      {
        label: 'Stock Adjustment',
        href: '/inventory/adjustments',
        requires: ['CAN_MANAGE_STOCK', 'CAN_ISSUE_STOCK'],
      },
      // Pharmacy-to-pharmacy transfers when warehouses are off; with a godown
      // or hub, stock moves on Internal Supply instead.
      {
        label: 'Stock Transfer',
        href: '/transfers',
        requires: 'CAN_MANAGE_BRANCHES',
        supplyModes: ['off'],
      },
      // Reads for stock, expiry or dispensing, the same set as the rack list.
      {
        label: 'Rack / Location',
        href: '/inventory/racks',
        requires: ['CAN_MANAGE_INVENTORY', 'CAN_ISSUE_STOCK'],
      },
      // Valuation is for cost or accounting readers; its closing-stock tab for stock.
      {
        label: 'Stock Valuation',
        href: '/inventory/valuation',
        requires: ['CAN_VIEW_COSTS', 'CAN_VIEW_ACCOUNTING', 'CAN_MANAGE_STOCK'],
      },
      { label: 'Batch Tracking', href: '/batch-tracking', requires: 'CAN_MANAGE_INVENTORY' },
      // Requisitions, dispatch notes and the godown / hub dashboard. Stock is
      // what the supply routes take; who may act where is checked per place.
      {
        label: 'Internal Supply',
        href: '/supply',
        requires: 'CAN_MANAGE_STOCK',
        supplyModes: ['godown', 'hub'],
      },
      { label: 'Therapy Indents', href: '/indents', requires: 'CAN_VIEW_STOCK_OPERATIONS' },
      { label: 'Open Vials & BUD', href: '/vials', requires: 'CAN_VIEW_STOCK_OPERATIONS' },
    ],
  },
  {
    // The people the pharmacy serves and who prescribes for them. The id is
    // the old "Customers & Pharmacy" group's, so a remembered open group
    // survives the rename.
    id: 'customers',
    label: 'Patients & Doctors',
    icon: 'customers',
    items: [
      // §7: a customer is a relationship, not a name on an invoice. A customer
      // is the EMR's patient, so one word for both. The timeline and the
      // medicines taken are tabs of the same patient.
      {
        label: 'Patients',
        href: '/customers',
        requires: 'CAN_VIEW_PATIENT_LOGS',
        aliases: ['/customer-history', '/patient-medicines'],
      },
      // The doctor list is the clinic's own; the counter only reads it. Gated
      // on dispensing, which is what the prescriber list itself requires.
      { label: 'Doctors', href: '/doctors', requires: 'CAN_CREATE_POS_BILL' },
      { label: 'Refill Reminders', href: '/reminders', requires: 'CAN_CREATE_POS_BILL' },
    ],
  },
  {
    // The pharmacist's clinical work: what to dispense, what may replace it,
    // and what must not be taken together.
    id: 'clinical',
    label: 'Clinical',
    icon: 'clinical',
    items: [
      // `/prescriptions` is the old address, and redirects here.
      {
        label: 'Prescription Queue',
        href: '/rx-queue',
        requires: 'CAN_CREATE_POS_BILL',
        badge: 'LIVE',
        aliases: ['/prescriptions'],
      },
      // The rule list reads for stock or dispensing, the same pair as indents.
      {
        label: 'Substitute Medicines',
        href: '/substitutes',
        requires: 'CAN_VIEW_STOCK_OPERATIONS',
      },
      // The pairs the counter warns about; kept by whoever manages stock.
      {
        label: 'Drug Interactions',
        href: '/drug-interactions',
        requires: 'CAN_MANAGE_STOCK',
      },
    ],
  },
  {
    id: 'accounts',
    label: 'Accounts',
    icon: 'accounts',
    items: [
      { label: 'Cash Book', href: '/accounts/cash-book', requires: 'CAN_VIEW_ACCOUNTING' },
      { label: 'Bank Book', href: '/accounts/bank-book', requires: 'CAN_VIEW_ACCOUNTING' },
      { label: 'Patient Ledger (Khata)', href: '/khata', requires: 'CAN_VIEW_ACCOUNTING' },
      {
        label: 'Supplier Ledger',
        href: '/accounts/supplier-ledger',
        requires: ['CAN_VIEW_ACCOUNTING', 'CAN_EDIT_PURCHASE_PTR'],
      },
      { label: 'Receipts', href: '/accounts/receipts', requires: 'CAN_VIEW_ACCOUNTING' },
      { label: 'Payments', href: '/accounts/payments', requires: 'CAN_VIEW_ACCOUNTING' },
      { label: 'Expenses', href: '/expenses', requires: 'CAN_VIEW_ACCOUNTING' },
      // Revenue share with a partner, on terms stored per agreement.
      { label: 'Revenue Share', href: '/doctor-commissions', requires: 'CAN_VIEW_ACCOUNTING' },
      // Status of vouchers the counter and purchases post on their own, and
      // the "post missing" run; running it is checked inside.
      { label: 'Auto-posting', href: '/accounts/auto-posting', requires: 'CAN_VIEW_ACCOUNTING' },
    ],
  },
  {
    // The id predates the rename from "GST & Books"; kept so a remembered open
    // group survives it.
    id: 'gst-books',
    label: 'GST & Compliance',
    icon: 'gst',
    items: [
      { label: 'Input GST', href: '/gst/input', requires: ['CAN_EXPORT_TAX_REPORTS', 'CAN_EDIT_PURCHASE_PTR'] },
      { label: 'Output GST', href: '/gst/output', requires: 'CAN_EXPORT_TAX_REPORTS' },
      { label: 'HSN', href: '/gst/hsn', requires: 'CAN_EXPORT_TAX_REPORTS' },
      { label: 'GST Reports', href: '/gst-filing', requires: 'CAN_EXPORT_TAX_REPORTS' },
      { label: 'Credit / Debit Notes', href: '/gst/notes', requires: [
          'CAN_PROCESS_SALES_RETURNS',
          'CAN_VIEW_PATIENT_LOGS',
          'CAN_EDIT_PURCHASE_PTR',
          'CAN_VIEW_ACCOUNTING',
        ] },
      // Purchases and write-off values ride in the file, so the API wants the
      // books or costs, not the tax-report grant alone.
      {
        label: 'Tally Export',
        href: '/tally',
        requires: ['CAN_VIEW_ACCOUNTING', 'CAN_VIEW_COSTS'],
      },
      { label: 'Schedule H1 Register', href: '/h1-register', requires: 'CAN_CREATE_POS_BILL' },
      { label: 'E-Way Bills', href: '/eway-bills', requires: 'CAN_MANAGE_STOCK' },
    ],
  },
  {
    id: 'delivery',
    label: 'Delivery',
    icon: 'delivery',
    items: [
      { label: 'Home Delivery', href: '/delivery', requires: 'CAN_CREATE_POS_BILL' },
      { label: 'Online Orders', href: '/online-orders', requires: 'CAN_CREATE_POS_BILL', hidden: true },
      // Settings and listing need stock; the page also reads for counter staff.
      {
        label: 'E-Commerce',
        href: '/e-commerce',
        requires: ['CAN_MANAGE_STOCK', 'CAN_CREATE_POS_BILL'],
        hidden: true,
      },
      { label: 'Payment Gateway', href: '/payment-gateway', requires: 'CAN_RECORD_PAYMENTS', hidden: true },
      // Shipments for counter staff; the courier list also reads for stock.
      {
        label: 'Shipping',
        href: '/shipping',
        requires: ['CAN_CREATE_POS_BILL', 'CAN_MANAGE_STOCK'],
        hidden: true,
      },
    ],
  },
  {
    // One screen, opened on the report the query names. The bare address is
    // the KPI board, so it lights Dashboard. Each entry opens for any grant one
    // of its tab's reads accepts; the screen checks each read again.
    id: 'reports',
    label: 'Reports & Analytics',
    icon: 'reports',
    items: [
      { label: 'Sales', href: '/analytics?report=sales', requires: ['CAN_MANAGE_STOCK', 'CAN_VIEW_PATIENT_LOGS'] },
      {
        label: 'Purchase',
        href: '/analytics?report=purchase',
        requires: ['CAN_EDIT_PURCHASE_PTR', 'CAN_VIEW_ACCOUNTING', 'CAN_EXPORT_TAX_REPORTS'],
      },
      {
        label: 'Inventory',
        href: '/analytics?report=inventory',
        requires: ['CAN_VIEW_ACCOUNTING', 'CAN_VIEW_COSTS', 'CAN_MANAGE_STOCK'],
      },
      { label: 'Profit', href: '/analytics?report=profit', requires: 'CAN_VIEW_COSTS' },
      {
        label: 'Customer',
        href: '/analytics?report=customer',
        requires: ['CAN_RECORD_PAYMENTS', 'CAN_VIEW_ACCOUNTING'],
      },
      {
        label: 'Supplier',
        href: '/analytics?report=supplier',
        requires: ['CAN_HANDLE_EXPIRY', 'CAN_VIEW_ACCOUNTING', 'CAN_EDIT_PURCHASE_PTR'],
      },
      { label: 'Doctor', href: '/analytics?report=doctor', requires: ['CAN_CREATE_POS_BILL', 'CAN_MANAGE_STOCK'] },
      {
        label: 'Payment',
        href: '/analytics?report=payment',
        requires: ['CAN_RECORD_PAYMENTS', 'CAN_VIEW_ACCOUNTING'],
      },
      {
        label: 'Pharmacy Compliance',
        href: '/analytics?report=compliance',
        requires: [
          'CAN_CREATE_POS_BILL',
          'CAN_HANDLE_EXPIRY',
          'CAN_EDIT_PURCHASE_PTR',
          'CAN_PROCESS_SALES_RETURNS',
          'CAN_VIEW_ACCOUNTING',
        ],
      },
      {
        label: 'Dashboard',
        href: '/analytics?report=dashboard',
        requires: ['CAN_VIEW_ACCOUNTING', 'CAN_CREATE_POS_BILL'],
        aliases: ['/analytics'],
      },
      // The builder's route gate is reports or accounting read - this key's
      // exact slugs. Each dataset then checks its own grant, costs and branch.
      {
        label: 'Custom Report Builder',
        href: '/analytics/builder',
        requires: 'CAN_VIEW_CONSOLIDATED_ANALYTICS',
      },
      {
        label: 'Report Scheduler',
        href: '/analytics/schedules',
        requires: 'CAN_VIEW_CONSOLIDATED_ANALYTICS',
      },
    ],
  },
  {
    // Built like Reports: one screen, opened on the alert type the query names,
    // and the bare address is the combined digest.
    id: 'alerts',
    label: 'Alerts & Automation',
    icon: 'alerts',
    items: [
      { label: 'Low Stock', href: '/alerts?type=low-stock', requires: 'CAN_MANAGE_INVENTORY' },
      { label: 'Expiry', href: '/alerts?type=expiry', requires: 'CAN_MANAGE_INVENTORY' },
      { label: 'Reorder', href: '/alerts?type=reorder', requires: 'CAN_EDIT_PURCHASE_PTR' },
      { label: 'Refill', href: '/alerts?type=refill', requires: 'CAN_CREATE_POS_BILL' },
      { label: 'Outstanding', href: '/alerts?type=outstanding', requires: ['CAN_RECORD_PAYMENTS', 'CAN_VIEW_ACCOUNTING', 'CAN_EDIT_PURCHASE_PTR'] },
      { label: 'Stock Transfer', href: '/alerts?type=transfer', requires: 'CAN_MANAGE_STOCK' },
      {
        label: 'Business Alerts',
        href: '/alerts?type=business',
        requires: [
          'CAN_MANAGE_INVENTORY',
          'CAN_MANAGE_STOCK',
          'CAN_RECORD_PAYMENTS',
          'CAN_VIEW_ACCOUNTING',
        ],
        aliases: ['/alerts'],
      },
      // On/off and thresholds for the scheduled digests, with each job's last
      // run. Read by counter, stock or books roles; editing is checked inside.
      {
        label: 'Automation',
        href: '/alerts?type=automation',
        requires: ['CAN_CREATE_POS_BILL', 'CAN_MANAGE_STOCK', 'CAN_VIEW_ACCOUNTING'],
      },
    ],
  },
  {
    // One screen, opened on the channel the query names; the bare address is
    // WhatsApp, the channel the pharmacy sends most on.
    id: 'communications',
    label: 'Communications',
    icon: 'communications',
    items: [
      {
        label: 'WhatsApp',
        href: '/communications?channel=whatsapp',
        requires: 'CAN_VIEW_MESSAGING',
        aliases: ['/communications'],
      },
      { label: 'SMS', href: '/communications?channel=sms', requires: 'CAN_VIEW_MESSAGING' },
      { label: 'Email', href: '/communications?channel=email', requires: 'CAN_VIEW_MESSAGING' },
      {
        label: 'Notifications',
        href: '/communications?channel=notifications',
        requires: 'CAN_READ_NOTIFICATIONS',
      },
    ],
  },
  {
    id: 'admin',
    label: 'Administration',
    icon: 'admin',
    items: [
      { label: 'Users', href: '/admin/users', requires: 'CAN_MANAGE_RBAC' },
      { label: 'Roles', href: '/admin/roles', requires: 'CAN_MANAGE_RBAC' },
      { label: 'Permissions', href: '/admin/permissions', requires: 'CAN_MANAGE_RBAC' },
      { label: 'Audit Trail', href: '/audit-log', requires: 'CAN_VIEW_AUDIT_TRAIL' },
      // Everyone may see and end their own sign-ins; the staff section inside
      // checks `tenant:staff:read` / `update` itself. Deliberately ungated.
      { label: 'Sessions', href: '/admin/sessions' },
      { label: 'Login History', href: '/admin/login-history', requires: 'CAN_VIEW_LOGIN_HISTORY' },
      { label: 'Pharmacies', href: '/pharmacies', requires: 'CAN_MANAGE_BRANCHES' },
      { label: 'Settings', href: '/settings', requires: 'CAN_OPEN_SETTINGS' },
    ],
  },
];

/** Every leaf, dashboard first, in menu order. */
export function allLeaves(groups: readonly NavGroup[] = NAV_GROUPS): NavLeaf[] {
  return [DASHBOARD_LEAF, ...groups.flatMap((group) => group.items)];
}

/** `/pos/` and `/pos` are one page; the root stays `/`. */
export function normalisePath(pathname: string): string {
  const path = (pathname || '/').split(/[?#]/)[0] || '/';
  const trimmed = path.replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

function toParams(search: string | URLSearchParams | null | undefined): URLSearchParams {
  if (!search) return new URLSearchParams();
  return new URLSearchParams(typeof search === 'string' ? search : search.toString());
}

/**
 * How well one href describes the current address: -1 for no match, else the
 * number of query parameters it pinned. A leaf matches when its path is the
 * page's path and every parameter it names has that value; parameters it does
 * not name (a search term, a page number) do not stop it matching.
 */
function matchScore(href: string, path: string, params: URLSearchParams): number {
  const [leafPath, leafQuery = ''] = href.split('?');
  if (normalisePath(leafPath) !== path) return -1;
  const wanted = new URLSearchParams(leafQuery);
  let score = 0;
  for (const [key, value] of wanted) {
    if (params.get(key) !== value) return -1;
    score += 1;
  }
  return score;
}

/**
 * The leaf the current address belongs to, or null for a page not in the menu.
 *
 * The most specific match wins, so `/pos?tab=RETURN` is Sales Return rather
 * than POS Billing, and `/inventory?view=items` is Items rather than Stock.
 * On a tie the earlier leaf wins, which keeps the answer stable.
 */
export function activeLeaf(
  pathname: string,
  search?: string | URLSearchParams | null,
  groups: readonly NavGroup[] = NAV_GROUPS,
): NavLeaf | null {
  const path = normalisePath(pathname);
  const params = toParams(search);
  let best: NavLeaf | null = null;
  let bestScore = -1;
  for (const leaf of allLeaves(groups)) {
    for (const href of [leaf.href, ...(leaf.aliases ?? [])]) {
      const score = matchScore(href, path, params);
      if (score > bestScore) {
        best = leaf;
        bestScore = score;
      }
    }
  }
  return best;
}

/** The active leaf's href, the key the sidebar highlights by. */
export function activeLeafHref(
  pathname: string,
  search?: string | URLSearchParams | null,
  groups: readonly NavGroup[] = NAV_GROUPS,
): string | null {
  return activeLeaf(pathname, search, groups)?.href ?? null;
}

/** The group a leaf sits in; null for the dashboard or an href not in the menu. */
export function groupOfHref(
  href: string | null,
  groups: readonly NavGroup[] = NAV_GROUPS,
): NavGroup | null {
  if (!href) return null;
  return groups.find((group) => group.items.some((leaf) => leaf.href === href)) ?? null;
}

/** "Sales › Sales Return" as parts, for the top bar. Empty off the menu. */
export function breadcrumbFor(
  pathname: string,
  search?: string | URLSearchParams | null,
  groups: readonly NavGroup[] = NAV_GROUPS,
): string[] {
  const leaf = activeLeaf(pathname, search, groups);
  if (!leaf) return [];
  const group = groupOfHref(leaf.href, groups);
  return group ? [group.label, leaf.label] : [leaf.label];
}

/** Whether one role may open a leaf: no requirement, or any one it names. */
export function leafAllowed(
  leaf: NavLeaf,
  hasAccess: (permission: PermissionKey) => boolean,
): boolean {
  if (!leaf.requires) return true;
  const keys: readonly PermissionKey[] =
    typeof leaf.requires === 'string' ? [leaf.requires] : leaf.requires;
  return keys.some((key) => hasAccess(key));
}

/**
 * The menu one role sees: each group keeps only the leaves its permission
 * allows, and a group left with none is dropped rather than shown empty.
 */
export function visibleGroups(
  hasAccess: (permission: PermissionKey) => boolean,
  groups: readonly NavGroup[] = NAV_GROUPS,
  supplyMode?: StockSupplyMode,
): NavGroup[] {
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (leaf) =>
          !leaf.hidden &&
          leafAllowed(leaf, hasAccess) &&
          (!supplyMode || !leaf.supplyModes || leaf.supplyModes.includes(supplyMode)),
      ),
    }))
    .filter((group) => group.items.length > 0);
}

// ---------------------------------------------------------------------------
// Which groups are open, as remembered between visits
// ---------------------------------------------------------------------------

export const OPEN_GROUPS_STORAGE_KEY = 'pharmacy.nav.openGroups';

/**
 * The stored list, trusted only as far as it names real groups: storage is
 * shared with whatever wrote there before, and a bad value must not break the
 * menu. Anything unreadable is simply "nothing open".
 */
export function parseOpenGroups(
  raw: string | null | undefined,
  groups: readonly NavGroup[] = NAV_GROUPS,
): string[] {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const known = new Set(groups.map((group) => group.id));
  return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && known.has(id)))];
}

export function toggleOpenGroup(open: readonly string[], id: string): string[] {
  return open.includes(id) ? open.filter((entry) => entry !== id) : [...open, id];
}

export function withOpenGroup(open: readonly string[], id: string | null): string[] {
  return !id || open.includes(id) ? [...open] : [...open, id];
}
