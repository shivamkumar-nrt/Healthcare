import type { PermissionKey } from './rbacStore';

/**
 * Who may open each read behind `/analytics` and `/alerts`.
 *
 * One entry per route, copied from its `@RequirePermission` in
 * backend/src/modules-tenant/pharmacy/pharmacy.controller.ts (the line is in
 * the comment). The guard lets a caller through on any one of the listed
 * slugs, so a gate here passes on any one of its keys.
 *
 * `keys` are the app's own permission names whose slugs are all accepted by
 * the route - so `hasAccess` on any of them never shows a panel the API then
 * refuses. Two routes also accept `nav.pharmacy.sales-records:read`, which no
 * PermissionKey carries on its own (CAN_VIEW_PATIENT_LOGS also grants on
 * dispensing, which those routes do not all take); that slug is checked
 * directly as `extraSlugs`.
 *
 * `grantSlugs` is the decorator verbatim, for the "an admin can allow it in…"
 * line when a panel is withheld.
 *
 * No JSX, so `node --test` can load it.
 */

export interface Gate {
  keys: readonly PermissionKey[];
  extraSlugs?: readonly string[];
  grantSlugs: readonly string[];
  /** What the panel does, for "The X role cannot <action>." */
  action: string;
}

const SALES_RECORDS = 'tenant:nav.pharmacy.sales-records:read';
const STOCK = 'tenant:pharmacy.inventory:stock';
const EXPIRY = 'tenant:pharmacy.inventory:expiry';
const ACCOUNTING = 'tenant:pharmacy.accounting:read';
const COSTS = 'tenant:pharmacy.costs:read';
const PURCHASE = 'tenant:pharmacy.inventory:purchase';
const PAYMENT = 'tenant:pharmacy.billing:payment';
const REFUND = 'tenant:pharmacy.billing:refund';
const DISPENSING = 'tenant:pharmacy.dispensing:issue';
const GST_RETURNS = 'tenant:nav.pharmacy.gst-returns:read';

export const GATES = {
  /** reports/sales, controller ~L3605 */
  sales: {
    keys: ['CAN_MANAGE_STOCK'],
    extraSlugs: [SALES_RECORDS],
    grantSlugs: [SALES_RECORDS, STOCK],
    action: 'see the sales report',
  },
  /** reports/grn-register, ~L4041 */
  grnRegister: {
    keys: ['CAN_EDIT_PURCHASE_PTR', 'CAN_VIEW_ACCOUNTING'],
    grantSlugs: [PURCHASE, ACCOUNTING],
    action: 'see the goods-receipt register',
  },
  /** returns/purchase-register, ~L2256 */
  purchaseRegister: {
    keys: ['CAN_VIEW_ACCOUNTING', 'CAN_EDIT_PURCHASE_PTR', 'CAN_EXPORT_TAX_REPORTS'],
    grantSlugs: [ACCOUNTING, PURCHASE, GST_RETURNS],
    action: 'see the purchase register',
  },
  /** reports/stock-valuation, ~L953 */
  stockValuation: {
    keys: ['CAN_VIEW_ACCOUNTING', 'CAN_VIEW_COSTS'],
    grantSlugs: [ACCOUNTING, COSTS],
    action: 'see the stock valuation',
  },
  /** reports/closing-stock, ~L3659 */
  closingStock: {
    keys: ['CAN_MANAGE_STOCK'],
    grantSlugs: [STOCK],
    action: 'see closing stock',
  },
  /** reports/inventory-ageing, ~L3008 */
  inventoryAgeing: {
    keys: ['CAN_MANAGE_STOCK', 'CAN_VIEW_COSTS'],
    grantSlugs: [STOCK, COSTS],
    action: 'see inventory ageing',
  },
  /** reports/margin, ~L3036 */
  margin: {
    keys: ['CAN_VIEW_COSTS'],
    grantSlugs: [COSTS],
    action: 'see profit and margin',
  },
  /** reports/patient-credit, ~L4014 */
  patientCredit: {
    keys: ['CAN_RECORD_PAYMENTS', 'CAN_VIEW_ACCOUNTING'],
    grantSlugs: [PAYMENT, ACCOUNTING],
    action: 'see customer dues',
  },
  /** reports/supplier-recovery, ~L4067 */
  supplierRecovery: {
    keys: ['CAN_HANDLE_EXPIRY', 'CAN_VIEW_ACCOUNTING'],
    grantSlugs: [EXPIRY, ACCOUNTING],
    action: 'see supplier expiry recovery',
  },
  /** payables/ageing, ~L3527 */
  payablesAgeing: {
    keys: ['CAN_VIEW_ACCOUNTING', 'CAN_EDIT_PURCHASE_PTR'],
    grantSlugs: [ACCOUNTING, PURCHASE],
    action: 'see payables ageing',
  },
  /** payables/due-schedule, ~L3503 */
  payablesDueSchedule: {
    keys: ['CAN_EDIT_PURCHASE_PTR', 'CAN_VIEW_ACCOUNTING'],
    grantSlugs: [PURCHASE, ACCOUNTING],
    action: 'see supplier payments due',
  },
  /** reports/rx-conversion, ~L3630 */
  rxConversion: {
    keys: ['CAN_CREATE_POS_BILL'],
    extraSlugs: [SALES_RECORDS],
    grantSlugs: [SALES_RECORDS, DISPENSING],
    action: 'see prescription conversion',
  },
  /** reports/day-end, ~L3988 */
  dayEnd: {
    keys: ['CAN_RECORD_PAYMENTS', 'CAN_VIEW_ACCOUNTING'],
    grantSlugs: [PAYMENT, ACCOUNTING],
    action: 'see the day-end position',
  },
  /** reports/unclaimed-write-offs, ~L2979 */
  unclaimedWriteOffs: {
    keys: ['CAN_HANDLE_EXPIRY', 'CAN_EDIT_PURCHASE_PTR'],
    grantSlugs: [EXPIRY, PURCHASE],
    action: 'see unclaimed write-offs',
  },
  /** reports/outstanding-refunds, ~L2949 */
  outstandingRefunds: {
    keys: ['CAN_PROCESS_SALES_RETURNS', 'CAN_VIEW_ACCOUNTING'],
    grantSlugs: [REFUND, ACCOUNTING],
    action: 'see refunds owed',
  },
  /** ledger-seals/verify, ~L554 */
  ledgerVerify: {
    keys: ['CAN_VIEW_ACCOUNTING'],
    grantSlugs: [ACCOUNTING],
    action: 'verify the ledger seals',
  },
  /** h1-register, ~L1843 */
  h1Register: {
    keys: ['CAN_CREATE_POS_BILL'],
    grantSlugs: [DISPENSING],
    action: 'read the Schedule H1 register',
  },
  /** reports/ops-kpi, ~L4121 */
  opsKpi: {
    keys: ['CAN_VIEW_ACCOUNTING', 'CAN_CREATE_POS_BILL'],
    grantSlugs: [ACCOUNTING, DISPENSING],
    action: 'see the operations KPIs',
  },
  /** medicines/summary ~L325 and medicines ~L278 (the list also takes more). */
  stockStatus: {
    keys: ['CAN_MANAGE_INVENTORY'],
    grantSlugs: [STOCK, EXPIRY],
    action: 'see stock alerts',
  },
  /** batches, ~L1249 */
  batchRegister: {
    keys: ['CAN_MANAGE_INVENTORY'],
    grantSlugs: [EXPIRY, STOCK],
    action: 'see expiring batches',
  },
  /** reorder-suggestions, ~L3260 */
  reorder: {
    keys: ['CAN_EDIT_PURCHASE_PTR'],
    grantSlugs: [PURCHASE],
    action: 'see reorder suggestions',
  },
  /** refills/worklist, ~L4170 */
  refills: {
    keys: ['CAN_CREATE_POS_BILL'],
    grantSlugs: [DISPENSING],
    action: 'see refills due',
  },
  /** transfers/in-transit, ~L3891 */
  inTransit: {
    keys: ['CAN_MANAGE_STOCK'],
    grantSlugs: [STOCK],
    action: 'see transfers in transit',
  },
  /** cold-chain/gaps, ~L2831 */
  coldChain: {
    keys: ['CAN_MANAGE_STOCK'],
    grantSlugs: [STOCK],
    action: 'see cold-chain gaps',
  },
  /** cash-closures/preview, ~L3368 */
  cashClosure: {
    keys: ['CAN_RECORD_PAYMENTS', 'CAN_VIEW_ACCOUNTING'],
    grantSlugs: [PAYMENT, ACCOUNTING],
    action: 'see whether the cash drawer was closed',
  },
} as const satisfies Record<string, Gate>;

export type GateName = keyof typeof GATES;

export interface AccessCheck {
  hasAccess: (permission: PermissionKey) => boolean;
  hasSlug: (slug: string) => boolean;
}

/** Whether the caller may use a gate - any one key, or any one extra slug. */
export function gateAllows(gate: Gate, access: AccessCheck): boolean {
  return (
    gate.keys.some((key) => access.hasAccess(key)) ||
    (gate.extraSlugs ?? []).some((slug) => access.hasSlug(slug))
  );
}

/** A tab is shown when at least one of the reads it is made of is allowed. */
export function anyGateAllows(names: readonly GateName[], access: AccessCheck): boolean {
  return names.some((name) => gateAllows(GATES[name], access));
}

/** Every slug that would open any of these gates, de-duplicated, for the help line. */
export function grantSlugsOf(names: readonly GateName[]): string[] {
  return [...new Set(names.flatMap((name) => GATES[name].grantSlugs))];
}
