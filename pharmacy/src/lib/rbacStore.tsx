'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  realmSlug,
  resolveStaffRealm,
  rolesApiBase,
  setStaffRealm,
  staffApiBase,
} from './staffRealm';
import { stripBasePath, withBasePath } from './basePath';
import {
  ApiError,
  apiGet,
  apiGetAllPagesSafe,
  apiGetSafe,
  apiPost,
  setActiveBranchHeader,
  setUnauthenticatedHandler,
} from './http';
import { isPharmacyAccessDenied, loadBranchAccess, PHARMACY_ACCESS_DENIED } from './pharmacyAccess';
import {
  ACTIVE_CLINIC_BRANCH_STORAGE_KEY,
  ACTIVE_COUNTER_STORAGE_KEY,
  NO_COUNTER_ID,
  branchWithoutCounter,
  countersInBranch,
  pickClinicBranch,
  pickCounter,
  readStored,
  writeStored,
  type ClinicBranch,
} from './activeBranch';
import { resolveEmrLoginUrlFromWindow, signOutDestination } from './emrHome';
import { setQuantityDisplay } from './format';
import { useLoadEffect } from './useLoadEffect';
import { resolveStockSupplyMode, type StockSupplyMode } from './stockSupplyMode';

/**
 * Session, permissions and branch scope for the pharmacy terminal.
 *
 * Everything here comes from the backend. The screens ask `hasAccess(...)` in
 * the coarse vocabulary a pharmacy counter thinks in ("may this person give a
 * bigger discount"); this file is the one place that vocabulary is translated
 * into the permission slugs the API actually enforces. Nothing here is a
 * security boundary - the backend re-checks every call - it decides what is
 * worth putting on screen.
 */

// ---------------------------------------------------------------------------
// Permission vocabulary
// ---------------------------------------------------------------------------

export type PermissionKey =
  | 'CAN_VIEW_CONSOLIDATED_ANALYTICS'
  | 'CAN_EDIT_PURCHASE_PTR'
  | 'CAN_OVERRIDE_DISCOUNT_LIMIT'
  | 'CAN_VIEW_PATIENT_LOGS'
  | 'CAN_PROCESS_SALES_RETURNS'
  | 'CAN_EXPORT_TAX_REPORTS'
  | 'CAN_MANAGE_BRANCHES'
  | 'CAN_CREATE_POS_BILL'
  | 'CAN_MANAGE_RBAC'
  | 'CAN_VIEW_LOGIN_HISTORY'
  | 'CAN_VIEW_COSTS'
  | 'CAN_MANAGE_INVENTORY'
  | 'CAN_VIEW_ACCOUNTING'
  | 'CAN_RECORD_PAYMENTS'
  | 'CAN_MANAGE_STOCK'
  | 'CAN_CORRECT_BATCH'
  | 'CAN_ISSUE_STOCK'
  | 'CAN_HANDLE_EXPIRY'
  | 'CAN_SEARCH_PATIENTS'
  | 'CAN_REGISTER_PATIENTS'
  | 'CAN_VIEW_AUDIT_TRAIL'
  | 'CAN_VIEW_STOCK_OPERATIONS'
  | 'CAN_OPEN_SETTINGS'
  | 'CAN_VIEW_MESSAGING'
  | 'CAN_READ_NOTIFICATIONS';

export interface PermissionDefinition {
  key: PermissionKey;
  label: string;
  category: 'Billing & POS' | 'Inventory & Purchase' | 'Financial & Tax' | 'Admin & Security';
  description: string;
  /** Backend slugs that grant this. Holding any one of them is enough. */
  slugs: string[];
}

export const ALL_PERMISSIONS: PermissionDefinition[] = [
  {
    key: 'CAN_CREATE_POS_BILL',
    label: 'Create & Process POS Bills',
    category: 'Billing & POS',
    description: 'Billing counter execution and invoice printing',
    slugs: ['tenant:pharmacy.dispensing:issue'],
  },
  {
    key: 'CAN_PROCESS_SALES_RETURNS',
    label: 'Process Sales Returns & Credit Notes',
    category: 'Billing & POS',
    description: 'Return verification and refund processing',
    slugs: ['tenant:pharmacy.billing:refund'],
  },
  {
    key: 'CAN_OVERRIDE_DISCOUNT_LIMIT',
    label: 'Approve Discounts Above the Counter Cap',
    category: 'Billing & POS',
    description: 'Authorise a discount past the operator cap with a PIN',
    slugs: ['tenant:pharmacy.inventory:stock'],
  },
  {
    key: 'CAN_VIEW_PATIENT_LOGS',
    label: 'View Patient & Prescription Logs',
    category: 'Billing & POS',
    description: 'Patient purchase history and prescription queue',
    slugs: ['tenant:pharmacy.dispensing:issue', 'tenant:nav.pharmacy.sales-records:read'],
  },
  {
    key: 'CAN_EDIT_PURCHASE_PTR',
    label: 'Edit Purchase Entry & PTR / Cost',
    category: 'Inventory & Purchase',
    description: 'Record supplier invoices and landed costs',
    slugs: ['tenant:pharmacy.inventory:purchase'],
  },
  {
    key: 'CAN_MANAGE_INVENTORY',
    label: 'Manage Stock, Batches & Expiry',
    category: 'Inventory & Purchase',
    description: 'Stock adjustments, batch entry, expiry quarantine',
    slugs: ['tenant:pharmacy.inventory:stock', 'tenant:pharmacy.inventory:expiry'],
  },
  {
    key: 'CAN_VIEW_COSTS',
    label: 'View Purchase Cost & Margin',
    category: 'Inventory & Purchase',
    description: 'Unmasks landed cost, PTR and per-item margin',
    slugs: ['tenant:pharmacy.costs:read'],
  },
  {
    key: 'CAN_VIEW_CONSOLIDATED_ANALYTICS',
    label: 'View Consolidated Group Analytics',
    category: 'Financial & Tax',
    description: 'Multi-location revenue and profit reporting',
    slugs: ['tenant:nav.pharmacy.reports:read', 'tenant:pharmacy.accounting:read'],
  },
  {
    key: 'CAN_VIEW_ACCOUNTING',
    label: 'View Pharmacy Accounting & Ledgers',
    category: 'Financial & Tax',
    description: 'Vouchers, ledgers, payables and cash book',
    slugs: ['tenant:pharmacy.accounting:read'],
  },
  // ── Exact mirrors of what the API enforces ─────────────────────────────────
  //
  // Each of these is the @RequirePermission of the routes behind one kind of
  // action, so a button gated on it is never shown to a role the API refuses.
  // The 18 Sep audit matched every call the app makes to its route: the older
  // keys above open screens, but several screens held actions their key did
  // not cover, and the operator found out at Save with a bare "Permission
  // denied". The description says where an admin grants each one.
  {
    // Viewing the books and writing to them are separate grants in the API.
    key: 'CAN_RECORD_PAYMENTS',
    label: 'Record Payments & Vouchers',
    category: 'Financial & Tax',
    description:
      'Vouchers, money received on the credit ledger, revenue-share agreements. Team → Roles → Pharmacy → Pharmacy Billing → Payment.',
    slugs: ['tenant:pharmacy.billing:payment'],
  },
  {
    key: 'CAN_MANAGE_STOCK',
    label: 'Manage Stock & Catalogue',
    category: 'Inventory & Purchase',
    description:
      'New items, supplier directory, stock ledger, write-off decisions, receiving transfers, discount caps, billing identity. Team → Roles → Pharmacy → Pharmacy Inventory → Stock.',
    slugs: ['tenant:pharmacy.inventory:stock'],
  },
  {
    key: 'CAN_CORRECT_BATCH',
    label: 'Correct Batch Number & Dates',
    category: 'Inventory & Purchase',
    description:
      "Correct a batch's number, expiry or manufacture date, and approve such corrections. Team → Roles → Pharmacy → Pharmacy Batches → Update.",
    slugs: ['tenant:pharmacy.batches:update'],
  },
  {
    key: 'CAN_ISSUE_STOCK',
    label: 'Issue Stock (Indents & Vials)',
    category: 'Inventory & Purchase',
    description:
      'Raise and issue department indents, open and draw from vials. Team → Roles → Pharmacy → Pharmacy Dispensing → Issue.',
    slugs: ['tenant:pharmacy.dispensing:issue'],
  },
  {
    key: 'CAN_HANDLE_EXPIRY',
    label: 'Quarantine & Discard Expired Stock',
    category: 'Inventory & Purchase',
    description:
      'Expiry quarantine run, discarding vials. Team → Roles → Pharmacy → Pharmacy Inventory → Expiry.',
    slugs: ['tenant:pharmacy.inventory:expiry'],
  },
  {
    key: 'CAN_SEARCH_PATIENTS',
    label: 'Look Up Registered Patients',
    category: 'Billing & POS',
    description:
      'Find a registered patient at the counter. Team → Roles → Patients → Patient Registration → Search.',
    slugs: ['tenant:patient.registration:search'],
  },
  {
    key: 'CAN_REGISTER_PATIENTS',
    label: 'Register a Patient at the Counter',
    category: 'Billing & POS',
    description:
      'Register a new customer as a patient from the POS, so their bills build a history, refills and credit. Team → Roles → Patients → Patient Registration → Create.',
    slugs: ['tenant:patient.registration:create'],
  },
  {
    key: 'CAN_VIEW_AUDIT_TRAIL',
    label: 'View Pharmacy Audit Trail',
    category: 'Admin & Security',
    description: 'Who changed which pharmacy record. Pharmacy accounting read, or stock.',
    slugs: ['tenant:pharmacy.accounting:read', 'tenant:pharmacy.inventory:stock'],
  },
  {
    key: 'CAN_VIEW_STOCK_OPERATIONS',
    label: 'View Indents & Open Vials',
    category: 'Inventory & Purchase',
    description: 'The indent and vial lists. Pharmacy stock, or dispensing.',
    slugs: ['tenant:pharmacy.inventory:stock', 'tenant:pharmacy.dispensing:issue'],
  },
  {
    key: 'CAN_EXPORT_TAX_REPORTS',
    label: 'Export Tax & Tally GSTR Reports',
    category: 'Financial & Tax',
    description: 'GSTR-1, GSTR-3B and Tally exports',
    slugs: ['tenant:nav.pharmacy.gst-returns:read', 'tenant:pharmacy.accounting:read'],
  },
  {
    key: 'CAN_MANAGE_BRANCHES',
    label: 'Multi-Pharmacy Location Configuration',
    category: 'Admin & Security',
    description: 'Add pharmacy nodes and set up DL / GSTIN',
    slugs: ['tenant:pharmacy:multi-location'],
  },
  {
    key: 'CAN_MANAGE_RBAC',
    label: 'Manage Roles, Permissions & Staff',
    category: 'Admin & Security',
    description: 'Create roles and assign staff permissions',
    // The pharmacy's own grants reach the same screens, scoped to pharmacy
    // staff and roles (staffRealm.ts).
    slugs: [
      'tenant:role:read',
      'tenant:staff:read',
      'tenant:pharmacy.roles:read',
      'tenant:pharmacy.staff:read',
    ],
  },
  {
    // Exactly what the audit API asks for the login history. A Pharmacy Admin
    // manages staff here without it - the history covers the whole clinic.
    key: 'CAN_VIEW_LOGIN_HISTORY',
    label: 'View Login History',
    category: 'Admin & Security',
    description: 'Every sign-in to the clinic. Staff read, or operations reports.',
    slugs: ['tenant:staff:read', 'tenant:analytics.reports:operations'],
  },
  {
    // The Settings screen is four tabs under four different grants: the
    // counter's own settings and approval PIN (dispensing), discount caps and
    // billing identity (stock), the expiry quarantine run, and roles & staff.
    // Gating the menu entry on roles alone hid it from everyone else, and the
    // top bar that used to reach it is gone.
    key: 'CAN_OPEN_SETTINGS',
    label: 'Open System Settings',
    category: 'Admin & Security',
    description: 'Reach the settings screen; each tab still checks its own permission.',
    slugs: [
      'tenant:role:read',
      'tenant:staff:read',
      'tenant:pharmacy.roles:read',
      'tenant:pharmacy.staff:read',
      'tenant:pharmacy.inventory:stock',
      'tenant:pharmacy.inventory:expiry',
      'tenant:pharmacy.dispensing:issue',
    ],
  },
  {
    key: 'CAN_VIEW_MESSAGING',
    label: 'View Patient Messaging',
    category: 'Admin & Security',
    description:
      'WhatsApp, SMS and email: channel status, the masked send log and message templates. Counter staff, or anyone who can read notification settings.',
    slugs: ['tenant:pharmacy.dispensing:issue', 'tenant:settings.notifications:read'],
  },
  {
    key: 'CAN_READ_NOTIFICATIONS',
    label: 'Read In-App Notifications',
    category: 'Admin & Security',
    description: 'Your own in-app notification feed.',
    slugs: ['tenant:notification:read'],
  },
];

const PERMISSION_SLUGS: Record<PermissionKey, string[]> = ALL_PERMISSIONS.reduce(
  (acc, permission) => {
    acc[permission.key] = permission.slugs;
    return acc;
  },
  {} as Record<PermissionKey, string[]>,
);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type UserRole = string;

export interface RoleDefinition {
  id: string;
  code: string;
  name: string;
  description: string;
  badgeStyle: string;
  permissionSlugs?: string[];
}

export interface UserProfile {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  roleId: string | null;
  designation: string;
  avatarText: string;
  assignedBranchId: string;
  isActive: boolean;
}

/**
 * A pharmacy counter the terminal works at.
 *
 * Counters belong to a clinic branch (`branchId`), and the app only offers the
 * ones in the branch it is working in - see `activeBranch.ts`. When that
 * branch has no counter, `activeBranch` is the branch itself with the id
 * `NONE` (`branchWithoutCounter`).
 */
export interface PharmacyBranch {
  id: string;
  name: string;
  /** The location code, shown where the full name will not fit. */
  city: string;
  branchId: string | null;
  warehouseId: string | null;
  isDefault: boolean;
  /** How the pharmacy is stocked; absent for the no-counter placeholder. */
  stockMode?: 'independent' | 'hub' | 'fed';
  parentPharmacyId?: string | null;
  /** Whether a supplier delivery may be put straight into this pharmacy. */
  receivesFromSupplier?: boolean;
}


/**
 * The legal identity a bill is issued under: who is selling, under which
 * GSTIN and drug licences, from which address. Read from the backend rather
 * than hard-coded, because it is what gets printed on a tax invoice.
 */
export interface GstProfile {
  id: string | null;
  legalName: string;
  tradeName: string | null;
  gstin: string | null;
  stateCode: string | null;
  addressLine: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  drugLicense20B: string | null;
  drugLicense21B: string | null;
  drugLicense20: string | null;
  drugLicense21: string | null;
  /** Printed on every bill from this branch; blank prints the defaults. */
  invoiceTerms?: string | null;
  /** Corporate Identity Number, for a seller that is a company. */
  cin?: string | null;
  /** The UPI ID payments go to; the bill prints it as a "Scan to pay" QR. */
  upiId?: string | null;
  invoicePrefix: string;
  priceIncludesGst: boolean;
  roundToRupee: boolean;
  /** Not edited in this app, but a save replaces the whole profile. */
  hsnDigits?: number;
  eInvoiceEnabled?: boolean;
  /**
   * GST on the delivery charge: 0 keeps it untaxed (the default); a slab reads
   * the charge as inclusive of that GST (SAC 9968). Numeric strings arrive too.
   */
  deliveryChargeGstPercent?: number | string;
}

export const EMPTY_GST_PROFILE: GstProfile = {
  id: null,
  legalName: '',
  tradeName: null,
  gstin: null,
  stateCode: null,
  addressLine: null,
  city: null,
  state: null,
  pincode: null,
  drugLicense20B: null,
  drugLicense21B: null,
  drugLicense20: null,
  drugLicense21: null,
  invoicePrefix: 'INV',
  priceIncludesGst: false,
  roundToRupee: true,
};

/** The drug licences on one line, the way a bill header prints them. */
export function formatDrugLicences(profile: GstProfile): string {
  return [
    profile.drugLicense20B,
    profile.drugLicense21B,
    profile.drugLicense20,
    profile.drugLicense21,
  ]
    .filter((value): value is string => Boolean(value && value.trim()))
    .join(', ');
}

/** The registered address on one line. */
export function formatGstAddress(profile: GstProfile): string {
  return [profile.addressLine, profile.city, profile.state, profile.pincode]
    .filter((value): value is string => Boolean(value && value.trim()))
    .join(', ');
}


const ROLE_BADGE_STYLES = [
  'bg-info/20 text-info-emphasis border-info/40',
  'bg-primary/20 text-primary-emphasis border-primary/40',
  'bg-success/20 text-success-emphasis border-success/40',
  'bg-warning/20 text-warning-emphasis border-warning/40',
  'bg-info/20 text-info-emphasis border-info/40',
  'bg-danger/20 text-danger-emphasis border-danger/40',
];

function badgeStyleFor(index: number): string {
  return ROLE_BADGE_STYLES[index % ROLE_BADGE_STYLES.length];
}

function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'US'
  );
}

// ---------------------------------------------------------------------------
// Backend payloads
// ---------------------------------------------------------------------------

interface AuthMeResponse {
  id: string;
  email: string;
  userType: string;
  isActive: boolean;
  tenantId: string | null;
  tenant: { id: string; slug: string; name: string; status: string; isPharmacyOperator?: boolean } | null;
  role: { id: string; name: string } | null;
  permissionSlugs?: string[];
  profile?: {
    firstName?: string | null;
    lastName?: string | null;
    jobRole?: string | null;
    department?: string | null;
    avatar?: string | null;
  } | null;
}

interface PharmacyLocationOption {
  id: string;
  name: string;
  code?: string | null;
  branchId?: string | null;
  warehouseId?: string | null;
  isDefault?: boolean;
  stockMode?: 'independent' | 'hub' | 'fed';
  parentPharmacyId?: string | null;
  receivesFromSupplier?: boolean;
}

interface TenantRoleRow {
  id: string;
  name: string;
  description?: string | null;
  permissions?: Array<{ slug?: string }> | null;
  permissionSlugs?: string[] | null;
}

interface TenantUserRow {
  id: string;
  email: string;
  isActive?: boolean;
  status?: string | null;
  role?: { id?: string; name?: string } | null;
  roleName?: string | null;
  branchId?: string | null;
  profile?: {
    firstName?: string | null;
    lastName?: string | null;
    jobRole?: string | null;
  } | null;
  firstName?: string | null;
  lastName?: string | null;
}

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

export interface DiscountCap {
  maxDiscountPercent: number | null;
  requiresApprovalAbovePercent: number | null;
}

interface RBACContextType {
  /** Null until `/auth/me` answers. Screens should render a skeleton meanwhile. */
  currentUser: UserProfile | null;
  isSessionLoading: boolean;
  sessionError: string | null;
  isAuthenticated: boolean;
  permissionSlugs: string[];
  tenantName: string;
  tenantSlug: string;

  /** The clinic branches this user may work in, as the EMR lists them. */
  clinicBranches: ClinicBranch[];
  /**
   * An outside operator's login: the hospital branches it runs the pharmacy
   * at, shown as its location instead of a branch to pick. Null for the
   * hospital's own staff.
   */
  operatorLocations: string[] | null;
  /** The branch the app is working in; `null` only for a user with none. */
  activeClinicBranch: ClinicBranch | null;
  /** Switches branch. The page reloads, so every screen reads the new one. */
  setActiveClinicBranch: (branchId: string) => void;

  /** The counters in the active branch. */
  branches: PharmacyBranch[];
  /** Every counter this user may work at, across their branches. */
  allCounters: PharmacyBranch[];
  activeBranch: PharmacyBranch;
  setActiveBranch: (branch: PharmacyBranch) => void;
  /** `undefined` when the active branch has no counter, so it can be spread into a query. */
  activePharmacyId: string | undefined;
  /** False when the branch has no counter; counter screens say so instead of reading. */
  hasCounter: boolean;
  /**
   * Whether this clinic works with counters at all. A clinic that runs one
   * pharmacy has "multiple pharmacies" switched off, the API will not list
   * counters, and the app works without one - as it always did.
   */
  usesCounters: boolean;
  /**
   * Warehouse management: `off` (no godown anywhere), `godown` or `hub`.
   * Every godown dropdown, list and screen shows or hides on this.
   */
  stockSupplyMode: StockSupplyMode;
  /** The master pharmacy in hub mode, which receives all stock. */
  hubPharmacyId: string | null;
  /** Legal identity the active location bills under. */
  gstProfile: GstProfile;

  usersList: UserProfile[];
  rolesList: RoleDefinition[];
  reloadDirectory: () => Promise<void>;

  discountCap: DiscountCap;

  hasAccess: (permission: PermissionKey) => boolean;
  hasSlug: (slug: string) => boolean;

  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: (collapsed: boolean | ((prev: boolean) => boolean)) => void;
  toggleSidebar: () => void;

  logout: () => Promise<void>;
}

const RBACContext = createContext<RBACContextType | undefined>(undefined);

function mapProfile(me: AuthMeResponse): UserProfile {
  const name =
    [me.profile?.firstName, me.profile?.lastName].filter(Boolean).join(' ').trim() || me.email;

  return {
    id: me.id,
    name,
    email: me.email,
    role: me.role?.name ?? me.userType ?? 'STAFF',
    roleId: me.role?.id ?? null,
    designation: me.profile?.jobRole || me.role?.name || 'Pharmacy Staff',
    avatarText: initialsOf(name),
    assignedBranchId: 'ALL',
    isActive: me.isActive,
  };
}

function mapLocation(row: PharmacyLocationOption): PharmacyBranch {
  return {
    id: row.id,
    name: row.name,
    city: row.code?.trim() || '',
    branchId: row.branchId ?? null,
    warehouseId: row.warehouseId ?? null,
    isDefault: Boolean(row.isDefault),
    stockMode: row.stockMode,
    parentPharmacyId: row.parentPharmacyId ?? null,
    receivesFromSupplier: row.receivesFromSupplier,
  };
}

export function RBACProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [permissionSlugs, setPermissionSlugs] = useState<string[]>([]);
  const [tenantName, setTenantName] = useState('');
  const [tenantSlug, setTenantSlug] = useState('');
  const isPharmacyOperatorRef = useRef(false);
  const [isSessionLoading, setIsSessionLoading] = useState(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [clinicBranches, setClinicBranches] = useState<ClinicBranch[]>([]);
  const [operatorLocations, setOperatorLocations] = useState<string[] | null>(null);
  const [activeClinicBranch, setActiveClinicBranchState] = useState<ClinicBranch | null>(null);
  const [allCounters, setAllCounters] = useState<PharmacyBranch[]>([]);
  const [usesCounters, setUsesCounters] = useState(false);
  const [stockSupplyMode, setStockSupplyMode] = useState<StockSupplyMode>('off');
  const [hubPharmacyId, setHubPharmacyId] = useState<string | null>(null);
  const [branches, setBranches] = useState<PharmacyBranch[]>([]);
  const [activeBranch, setActiveBranchState] = useState<PharmacyBranch>(() =>
    branchWithoutCounter(null, 'Pharmacy'),
  );

  const [gstProfile, setGstProfile] = useState<GstProfile>(EMPTY_GST_PROFILE);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [rolesList, setRolesList] = useState<RoleDefinition[]>([]);
  const [discountCap, setDiscountCap] = useState<DiscountCap>({
    maxDiscountPercent: null,
    requiresApprovalAbovePercent: null,
  });

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  // A 401 from anywhere ends in the same place. The middleware has already
  // cleared the cookie by the time this runs, so a reload lands on /login.
  useEffect(() => {
    setUnauthenticatedHandler(() => {
      if (typeof window === 'undefined') return;
      // `next` is an app path, as the proxy writes it: the login page puts the
      // base path back on when it navigates there.
      const appPath = stripBasePath(window.location.pathname) ?? '/';
      if (!appPath.startsWith('/login')) {
        window.location.href = withBasePath(
          `/login?next=${encodeURIComponent(appPath + window.location.search)}`,
        );
      }
    });
    return () => setUnauthenticatedHandler(null);
  }, []);

  const hasSlug = useCallback(
    (slug: string) => permissionSlugs.includes(slug),
    [permissionSlugs],
  );

  const hasAccess = useCallback(
    (permission: PermissionKey) => {
      const slugs = PERMISSION_SLUGS[permission] ?? [];
      return slugs.some((slug) => permissionSlugs.includes(slug));
    },
    [permissionSlugs],
  );

  const loadDirectory = useCallback(async (slugs: string[]) => {
    // A Pharmacy Admin reads the pharmacy's own staff and roles; anyone with
    // the hospital's grants reads the whole clinic's, as before.
    const realm = resolveStaffRealm(slugs);
    const canReadRoles = slugs.includes(realmSlug('tenant:role:read', realm));
    const canReadStaff = slugs.includes(realmSlug('tenant:staff:read', realm));
    if (!canReadRoles && !canReadStaff) {
      setRolesList([]);
      setUsersList([]);
      return;
    }

    // Every page: both endpoints cap a page at 100, so `limit=200` silently
    // returned the first hundred and a larger clinic lost the rest of its
    // staff and roles from every picker built on these lists.
    // Each list only for a role that may read it: the two are separate grants,
    // and asking for the other one was a 403 on every page load.
    const none = { rows: [], totalItems: 0, isComplete: true };
    const [roles, users] = await Promise.all([
      canReadRoles
        ? apiGetAllPagesSafe<TenantRoleRow>(
            (page) => `${rolesApiBase(realm)}?limit=100&page=${page}`,
          )
        : Promise.resolve(none),
      canReadStaff
        ? apiGetAllPagesSafe<TenantUserRow>(
            (page) => `${staffApiBase(realm)}?limit=100&page=${page}`,
          )
        : Promise.resolve(none),
    ]);

    const roleRows = roles.rows;
    const userRows = users.rows;

    setRolesList(
      roleRows.map((role, index) => ({
        id: role.id,
        code: role.name,
        name: role.name,
        description: role.description ?? '',
        badgeStyle: badgeStyleFor(index),
        permissionSlugs:
          role.permissionSlugs ??
          role.permissions?.map((p) => p.slug).filter((s): s is string => Boolean(s)) ??
          [],
      })),
    );

    setUsersList(
      userRows.map((user) => {
        const name =
          [user.profile?.firstName ?? user.firstName, user.profile?.lastName ?? user.lastName]
            .filter(Boolean)
            .join(' ')
            .trim() || user.email;
        return {
          id: user.id,
          name,
          email: user.email,
          role: user.role?.name ?? user.roleName ?? 'STAFF',
          roleId: user.role?.id ?? null,
          designation: user.profile?.jobRole || user.role?.name || 'Pharmacy Staff',
          avatarText: initialsOf(name),
          assignedBranchId: user.branchId ?? 'ALL',
          isActive: user.isActive ?? user.status?.toUpperCase() === 'ACTIVE',
        };
      }),
    );
  }, []);

  const loadSession = useCallback(async () => {
    setIsSessionLoading(true);
    setSessionError(null);
    try {
      const me = await apiGet<AuthMeResponse>('/auth/me');
      const slugs = me.permissionSlugs ?? [];

      setStaffRealm(resolveStaffRealm(slugs));
      setCurrentUser(mapProfile(me));
      setPermissionSlugs(slugs);
      setTenantName(me.tenant?.name ?? '');
      setTenantSlug(me.tenant?.slug ?? '');
      isPharmacyOperatorRef.current = Boolean(me.tenant?.isPharmacyOperator);

      // The branch comes first: every call after this one is scoped by it.
      // Same list, same stored key and same header as the EMR, so the two
      // apps are always in the same branch.
      const branchRows = await apiGetSafe<
        Array<{
          id: string;
          name: string;
          code?: string | null;
          isPrimary?: boolean;
          isActive?: boolean;
        }>
      >('/branches/meta/options', []);
      // Branches the hospital handed to an outside operator, or runs no
      // pharmacy at, are not the hospital staff's to work in: the operator's
      // own people sign in for those (Administration → Pharmacy in the EMR).
      const access = await loadBranchAccess();
      const closedIds = access.closedBranchIds;
      setOperatorLocations(access.operatorLocations);
      const activeRows = (branchRows ?? []).filter((row) => row.isActive !== false);
      // None of their branches left (arrived signed in from the EMR): signed
      // out and sent to this app's sign-in page, which says why.
      if (isPharmacyAccessDenied(activeRows.map((row) => row.id), closedIds)) {
        await apiPost('/auth/logout').catch(() => undefined);
        window.location.href = withBasePath(`/login?denied=${PHARMACY_ACCESS_DENIED}`);
        return;
      }
      const closed = new Set(closedIds);
      const clinicList: ClinicBranch[] = activeRows
        .filter((row) => !closed.has(row.id))
        .map((row) => ({
          id: row.id,
          name: row.name,
          code: row.code ?? null,
          isPrimary: Boolean(row.isPrimary),
        }));
      const clinicBranch = pickClinicBranch(
        clinicList,
        readStored(ACTIVE_CLINIC_BRANCH_STORAGE_KEY),
      );
      setActiveBranchHeader(clinicBranch?.id ?? null);
      writeStored(ACTIVE_CLINIC_BRANCH_STORAGE_KEY, clinicBranch?.id ?? null);
      setClinicBranches(clinicList);
      setActiveClinicBranchState(clinicBranch);

      // The API lists counters to dispensing or multi-location roles; anyone
      // else gets the single clinic entry below instead of a 403.
      const mayListCounters =
        slugs.includes('tenant:pharmacy.dispensing:issue') ||
        slugs.includes('tenant:pharmacy:multi-location');
      // A refusal here is not "no counters in this branch": it is the clinic
      // running a single pharmacy (the setting is off and the API says so with
      // a 400), and the app then works without a counter. Telling the two
      // apart is what stops a single-pharmacy clinic being shown "no counter".
      //
      // Asked first where the caller can read the counter settings: a clinic
      // that has multiple pharmacies switched off has no counters to list, and
      // asking anyway logs a 400 on every page load. A caller who cannot read
      // the settings still asks, and the 400 means the same as before.
      const canReadCounterSettings = slugs.includes('tenant:pharmacy.dispensing:issue');
      const counterSettings = canReadCounterSettings
        ? await apiGetSafe<{
            enableMultiplePharmacies?: boolean;
            stockSupplyMode?: StockSupplyMode;
            hubPharmacyId?: string | null;
            quantityDisplay?: string;
          } | null>('/pharmacy/pos/settings', null)
        : null;
      // Every quantity on every screen follows the pharmacy's Quantities setting.
      setQuantityDisplay(counterSettings?.quantityDisplay);
      const runsSinglePharmacy = counterSettings?.enableMultiplePharmacies === false;
      let locations: PharmacyLocationOption[] | null = null;
      if (mayListCounters && !runsSinglePharmacy) {
        try {
          locations = await apiGet<PharmacyLocationOption[]>('/pharmacy/pharmacies/options');
        } catch (error) {
          if (error instanceof ApiError && error.isUnauthenticated) throw error;
          locations = null;
        }
      }
      setUsesCounters(locations !== null);
      setStockSupplyMode(
        locations === null ? 'off' : resolveStockSupplyMode(counterSettings, locations),
      );
      setHubPharmacyId(
        counterSettings?.hubPharmacyId ??
          (locations ?? []).find((row) => row.stockMode === 'hub')?.id ??
          null,
      );
      // The API already leaves out counters in branches this user is not
      // assigned to; the switcher then offers the ones in the active branch.
      const mapped = (locations ?? []).map(mapLocation);
      const inBranch = countersInBranch(mapped, clinicBranch?.id ?? null);
      setAllCounters(mapped);
      setBranches(inBranch);
      setActiveBranchState(
        pickCounter(inBranch, readStored(ACTIVE_COUNTER_STORAGE_KEY)) ??
          branchWithoutCounter(clinicBranch, me.tenant?.name || 'Pharmacy'),
      );

      if (slugs.includes('tenant:pharmacy.dispensing:issue')) {
        const cap = await apiGetSafe<DiscountCap | null>('/pharmacy/discount-policies/mine', null);
        if (cap) {
          // Numerics can arrive as strings ("3.00"); the counter compares and
          // prints these, so they are made numbers once, here.
          const asPercent = (value: unknown) =>
            value === null || value === undefined || value === '' ? null : Number(value);
          setDiscountCap({
            maxDiscountPercent: asPercent(cap.maxDiscountPercent),
            requiresApprovalAbovePercent: asPercent(cap.requiresApprovalAbovePercent),
          });
        }
      }

      await loadDirectory(slugs);
    } catch (error) {
      if (error instanceof ApiError && error.isUnauthenticated) {
        return; // The handler above is already navigating to /login.
      }
      setSessionError(
        error instanceof Error ? error.message : 'Could not load your pharmacy session.',
      );
    } finally {
      setIsSessionLoading(false);
    }
  }, [loadDirectory]);

  useLoadEffect(loadSession, [loadSession]);

  // The billing identity follows the selected location: switch counters and
  // the GSTIN, licences and invoice prefix on the next bill switch with it.
  const branchId = activeBranch.branchId;
  const hasSession = Boolean(currentUser);

  const canReadGstProfile =
    permissionSlugs.includes('tenant:pharmacy.inventory:stock') ||
    permissionSlugs.includes('tenant:nav.pharmacy.pos-settings:read');

  const loadGstProfile = useCallback(async () => {
    // What the API allows; a role without it bills on the default profile.
    if (!hasSession || !canReadGstProfile) return;
    const query = branchId ? `?branchId=${branchId}` : '';
    const profile = await apiGetSafe<GstProfile | null>(`/pharmacy/gst-profile${query}`, null);
    setGstProfile(profile ? { ...EMPTY_GST_PROFILE, ...profile } : EMPTY_GST_PROFILE);
  }, [hasSession, branchId, canReadGstProfile]);

  useLoadEffect(loadGstProfile, [loadGstProfile]);

  const setActiveBranch = useCallback((branch: PharmacyBranch) => {
    setActiveBranchState(branch);
    writeStored(ACTIVE_COUNTER_STORAGE_KEY, branch.id);
  }, []);

  // Switching branch reloads the page - the simplest way to be sure no screen
  // goes on showing the last branch's figures. Every list is scoped by the
  // header, and not every screen re-reads when the branch changes under it.
  const setActiveClinicBranch = useCallback((branchId: string) => {
    writeStored(ACTIVE_CLINIC_BRANCH_STORAGE_KEY, branchId);
    setActiveBranchHeader(branchId);
    if (typeof window !== 'undefined') window.location.reload();
  }, []);

  // The EMR shares the stored branch. Changed there - in another tab - it is
  // changed here too, rather than this tab showing one branch while the other
  // works in another.
  const activeClinicBranchId = activeClinicBranch?.id ?? null;
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onStorage = (event: StorageEvent) => {
      if (event.key !== ACTIVE_CLINIC_BRANCH_STORAGE_KEY) return;
      if (event.newValue && event.newValue !== activeClinicBranchId) {
        window.location.reload();
      }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [activeClinicBranchId]);

  const toggleSidebar = useCallback(() => setIsSidebarCollapsed((prev) => !prev), []);

  const logout = useCallback(async () => {
    try {
      await apiPost('/auth/logout');
    } catch {
      // The cookie is cleared by the proxy on the way back regardless; a failed
      // server-side logout must not strand the user on an unusable screen.
    }
    if (typeof window !== 'undefined') {
      // A hospital pharmacist goes back to the EMR's sign-in page, the door
      // they came in through; an outside operator's staff to this app's own.
      window.location.href = signOutDestination(
        isPharmacyOperatorRef.current,
        resolveEmrLoginUrlFromWindow(),
        withBasePath('/login'),
      );
    }
  }, []);

  const value = useMemo<RBACContextType>(
    () => ({
      currentUser,
      isSessionLoading,
      sessionError,
      isAuthenticated: Boolean(currentUser),
      permissionSlugs,
      tenantName,
      tenantSlug,
      clinicBranches,
      operatorLocations,
      activeClinicBranch,
      setActiveClinicBranch,
      branches,
      allCounters,
      activeBranch,
      setActiveBranch,
      activePharmacyId: activeBranch.id === NO_COUNTER_ID ? undefined : activeBranch.id,
      hasCounter: activeBranch.id !== NO_COUNTER_ID,
      usesCounters,
      stockSupplyMode,
      hubPharmacyId,
      gstProfile,
      usersList,
      rolesList,
      reloadDirectory: () => loadDirectory(permissionSlugs),
      discountCap,
      hasAccess,
      hasSlug,
      isSidebarCollapsed,
      setIsSidebarCollapsed,
      toggleSidebar,
      logout,
    }),
    [
      currentUser,
      isSessionLoading,
      sessionError,
      permissionSlugs,
      tenantName,
      tenantSlug,
      clinicBranches,
      operatorLocations,
      activeClinicBranch,
      setActiveClinicBranch,
      branches,
      allCounters,
      usesCounters,
      stockSupplyMode,
      hubPharmacyId,
      activeBranch,
      setActiveBranch,
      gstProfile,
      usersList,
      rolesList,
      loadDirectory,
      discountCap,
      hasAccess,
      hasSlug,
      isSidebarCollapsed,
      toggleSidebar,
      logout,
    ],
  );

  return <RBACContext.Provider value={value}>{children}</RBACContext.Provider>;
}

export function useRBAC(): RBACContextType {
  const context = useContext(RBACContext);
  if (!context) {
    throw new Error('useRBAC must be used inside <RBACProvider>');
  }
  return context;
}
