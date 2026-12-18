"use client";

import {
  createContext,
  useContext,
  useState,
  useCallback,
  type ReactNode,
} from "react";

// ── Role definitions ──

export interface RoleDefinition {
  id: string;
  label: string;
  description: string;
  color: string; // badge color
  allowedModules: string[]; // module IDs allowed for this role ("*" = all)
  allowedTabs?: Record<string, string[]>; // moduleId → allowed tab IDs (if omitted for a module, all tabs are shown)
  scope: "admin" | "tenant";
  avatar: string; // initials
}

export const ALL_ROLES: RoleDefinition[] = [
  // ── Admin Dashboard roles ──
  {
    id: "super-admin",
    label: "Super Admin",
    description: "Full access to all admin modules",
    color: "#ef4444",
    allowedModules: ["*"],
    scope: "admin",
    avatar: "SA",
  },
  {
    id: "support-agent",
    label: "Support Agent",
    description: "Manages support tickets & communications",
    color: "#f59e0b",
    allowedModules: ["dashboard", "support", "communications"],
    scope: "admin",
    avatar: "SU",
  },
  {
    id: "content-manager",
    label: "Content Manager",
    description: "Manages CMS, media & communications",
    color: "#8b5cf6",
    allowedModules: ["dashboard", "cms", "media", "communications"],
    scope: "admin",
    avatar: "CM",
  },
  {
    id: "billing-admin",
    label: "Billing Admin",
    description: "Manages plans, subscriptions & payments",
    color: "#10b981",
    allowedModules: ["dashboard", "plans", "subscriptions", "settings"],
    scope: "admin",
    avatar: "BA",
  },

  // ── Tenant Dashboard roles ──
  {
    id: "clinic-owner",
    label: "Clinic Owner",
    description: "Full access to all clinic modules",
    color: "var(--brand-primary)",
    allowedModules: ["*"],
    scope: "tenant",
    avatar: "CO",
  },
  {
    id: "doctor",
    label: "Doctor",
    description:
      "Clinical — OPD, patients, procedures, IPD, lab results, reports",
    color: "#10b981",
    allowedModules: [
      "dashboard",
      "opd",
      "medical-masters",
      "patients",
      "procedures",
      "ipd",
      "lab",
      "emergency",
      "reports",
    ],
    allowedTabs: {
      opd: [
        "dashboard",
        "appointments",
        "queue",
        "consultations",
        "prescriptions",
        "follow-ups",
        "referrals",
      ],
      "medical-masters": [
        "diagnosis",
        "chief-complaints",
        "symptoms",
        "symptom-locations",
        "symptom-durations",
        "allergies",
        "pre-op-checklists",
        "post-op-instructions",
        "prescription-templates",
      ],
      procedures: ["scheduled", "record", "log"],
      ipd: ["dashboard", "admissions", "nursing-station", "ot-schedule"],
      lab: ["orders", "result-entry"],
      emergency: ["dashboard", "triage", "patients"],
      reports: ["overview", "patients", "appointments"],
    },
    scope: "tenant",
    avatar: "DR",
  },
  {
    id: "nurse",
    label: "Nurse",
    description:
      "Patient care — OPD queue, IPD nursing, lab samples, pharmacy view",
    color: "#f59e0b",
    allowedModules: [
      "dashboard",
      "opd",
      "patients",
      "ipd",
      "lab",
      "pharmacy",
      "emergency",
    ],
    allowedTabs: {
      opd: ["dashboard", "queue", "consultations", "follow-ups"],
      ipd: ["dashboard", "admissions", "beds", "nursing-station", "discharges"],
      lab: ["sample-tracking", "result-entry"],
      pharmacy: ["medicines", "stock", "expiry"],
      emergency: ["dashboard", "triage", "patients"],
    },
    scope: "tenant",
    avatar: "NR",
  },
  {
    id: "receptionist",
    label: "Receptionist",
    description:
      "Front desk — OPD appointments, patients, billing, communications",
    color: "#ec4899",
    allowedModules: [
      "dashboard",
      "opd",
      "patients",
      "billing",
      "insurance",
      "communications",
      "procedures",
      "emergency",
    ],
    allowedTabs: {
      opd: ["dashboard", "appointments", "queue", "referrals"],
      billing: ["invoices"],
      insurance: ["claims", "pre-auth", "cashless", "tpa", "settlements"],
      communications: ["tickets"],
      procedures: ["scheduled"],
      emergency: ["patients"],
    },
    scope: "tenant",
    avatar: "RC",
  },
  {
    id: "pharmacist",
    label: "Pharmacist",
    description:
      "Pharmacy — medicines, stock, suppliers, purchase orders, billing",
    color: "#ef4444",
    allowedModules: ["dashboard", "pharmacy", "billing", "lab"],
    allowedTabs: {
      billing: ["invoices"],
      lab: ["orders"],
    },
    scope: "tenant",
    avatar: "PH",
  },
  {
    id: "lab-technician",
    label: "Lab Technician",
    description: "Lab — test catalog, orders, samples, result entry",
    color: "#06b6d4",
    allowedModules: ["dashboard", "lab", "patients"],
    allowedTabs: {
      patients: ["all-patients"],
    },
    scope: "tenant",
    avatar: "LT",
  },
  {
    id: "clinic-manager",
    label: "Clinic Manager",
    description:
      "Operations — administration, billing, pharmacy, reports, communications",
    color: "#8b5cf6",
    allowedModules: [
      "dashboard",
      "medical-masters",
      "administration",
      "billing",
      "pharmacy",
      "reports",
      "communications",
    ],
    allowedTabs: {
      "medical-masters": [
        "diagnosis",
        "chief-complaints",
        "symptoms",
        "symptom-locations",
        "symptom-durations",
        "allergies",
        "pre-op-checklists",
        "post-op-instructions",
        "prescription-templates",
      ],
      administration: [
        "staff",
        "roles",
        "schedules",
        "branches",
        "general",
        "payment-gateway",
        "notifications",
      ],
      reports: [
        "overview",
        "revenue",
        "patients",
        "appointments",
        "lab",
        "activity",
      ],
    },
    scope: "tenant",
    avatar: "MG",
  },
];

export const ADMIN_ROLES = ALL_ROLES.filter((r) => r.scope === "admin");
export const TENANT_ROLES = ALL_ROLES.filter((r) => r.scope === "tenant");

// ── Context ──

interface RoleContextValue {
  activeAdminRole: RoleDefinition;
  activeTenantRole: RoleDefinition;
  setActiveAdminRole: (role: RoleDefinition) => void;
  setActiveTenantRole: (role: RoleDefinition) => void;
  isModuleAllowed: (moduleId: string, scope: "admin" | "tenant") => boolean;
  isTabAllowed: (
    moduleId: string,
    tabId: string,
    scope: "admin" | "tenant",
  ) => boolean;
  filterModules: <T extends { id: string }>(
    modules: T[],
    scope: "admin" | "tenant",
  ) => T[];
  filterTabs: <T extends { id: string }>(
    moduleId: string,
    tabs: T[],
    scope: "admin" | "tenant",
  ) => T[];
}

const RoleContext = createContext<RoleContextValue | null>(null);

export function RoleProvider({ children }: { children: ReactNode }) {
  const [activeAdminRole, setActiveAdminRole] = useState<RoleDefinition>(
    ADMIN_ROLES[0],
  );
  const [activeTenantRole, setActiveTenantRole] = useState<RoleDefinition>(
    TENANT_ROLES[0],
  );

  const getRole = useCallback(
    (scope: "admin" | "tenant") =>
      scope === "admin" ? activeAdminRole : activeTenantRole,
    [activeAdminRole, activeTenantRole],
  );

  const isModuleAllowed = useCallback(
    (moduleId: string, scope: "admin" | "tenant") => {
      const role = getRole(scope);
      if (role.allowedModules.includes("*")) return true;
      return role.allowedModules.includes(moduleId);
    },
    [getRole],
  );

  const isTabAllowed = useCallback(
    (moduleId: string, tabId: string, scope: "admin" | "tenant") => {
      const role = getRole(scope);
      if (role.allowedModules.includes("*")) return true;
      if (!role.allowedModules.includes(moduleId)) return false;
      // If no allowedTabs defined for this module, all tabs are allowed
      if (!role.allowedTabs || !role.allowedTabs[moduleId]) return true;
      return role.allowedTabs[moduleId].includes(tabId);
    },
    [getRole],
  );

  const filterModules = useCallback(
    <T extends { id: string }>(
      modules: T[],
      scope: "admin" | "tenant",
    ): T[] => {
      const role = getRole(scope);
      if (role.allowedModules.includes("*")) return modules;
      return modules.filter((m) => role.allowedModules.includes(m.id));
    },
    [getRole],
  );

  const filterTabs = useCallback(
    <T extends { id: string }>(
      moduleId: string,
      tabs: T[],
      scope: "admin" | "tenant",
    ): T[] => {
      const role = getRole(scope);
      if (role.allowedModules.includes("*")) return tabs;
      if (!role.allowedTabs || !role.allowedTabs[moduleId]) return tabs;
      return tabs.filter((t) => role.allowedTabs![moduleId].includes(t.id));
    },
    [getRole],
  );

  return (
    <RoleContext.Provider
      value={{
        activeAdminRole,
        activeTenantRole,
        setActiveAdminRole,
        setActiveTenantRole,
        isModuleAllowed,
        isTabAllowed,
        filterModules,
        filterTabs,
      }}
    >
      {children}
    </RoleContext.Provider>
  );
}

export function useRole() {
  const ctx = useContext(RoleContext);
  if (!ctx) throw new Error("useRole must be used within RoleProvider");
  return ctx;
}
