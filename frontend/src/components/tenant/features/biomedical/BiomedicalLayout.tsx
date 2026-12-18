"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { BME_PERMISSIONS } from "./shared";

const TABS: Array<{ href: string; label: string; any: string[] }> = [
  { href: "/biomedical/dashboard", label: "Dashboard", any: [BME_PERMISSIONS.equipmentRead, BME_PERMISSIONS.equipmentManage, BME_PERMISSIONS.maintenanceManage, BME_PERMISSIONS.ticketManage] },
  { href: "/biomedical/equipment", label: "Equipment", any: [BME_PERMISSIONS.equipmentRead, BME_PERMISSIONS.equipmentManage, BME_PERMISSIONS.maintenanceManage, BME_PERMISSIONS.ticketManage] },
  { href: "/biomedical/maintenance", label: "PM & Calibration", any: [BME_PERMISSIONS.equipmentRead, BME_PERMISSIONS.equipmentManage, BME_PERMISSIONS.maintenanceManage, BME_PERMISSIONS.ticketManage] },
  { href: "/biomedical/complaints", label: "Complaints", any: [BME_PERMISSIONS.ticketCreate, BME_PERMISSIONS.ticketManage] },
  { href: "/biomedical/contracts", label: "AMC / CMC", any: [BME_PERMISSIONS.equipmentRead, BME_PERMISSIONS.equipmentManage, BME_PERMISSIONS.maintenanceManage, BME_PERMISSIONS.ticketManage] },
  { href: "/biomedical/reports", label: "Reports", any: [BME_PERMISSIONS.reportsRead, BME_PERMISSIONS.ticketManage, BME_PERMISSIONS.maintenanceManage] },
  { href: "/biomedical/settings", label: "Settings", any: [BME_PERMISSIONS.equipmentManage] },
];

/** Header, tab strip and padding shared by every biomedical screen. */
export function BiomedicalLayout({
  title,
  actions,
  children,
  onReload,
  isReloading,
}: {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  onReload?: () => void | Promise<void>;
  isReloading?: boolean;
}) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { permissionSlugs } = useAuth();
  const pathname = usePathname() ?? "";
  const tabs = TABS.filter((t) => t.any.some((slug) => hasPermissionSlug(permissionSlugs, slug)));
  return (
    <div className="min-h-full">
      <PageHeader
        title={title}
        breadcrumbs={[{ label: "Biomedical", onClick: () => navigateTo("/biomedical/dashboard") }, { label: title }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={actions}
        onReload={onReload}
        isReloading={isReloading}
      />
      <div className={`space-y-4 px-4 pb-8 ${isHeaderPinned ? "pt-4" : ""}`}>
        <nav className="flex gap-1 overflow-x-auto border-b border-gray-200 dark:border-zinc-800" aria-label="Biomedical sections">
          {tabs.map((t) => {
            const active = pathname.endsWith(t.href) || pathname.includes(`${t.href}/`);
            return (
              <button
                key={t.href}
                type="button"
                onClick={() => navigateTo(t.href)}
                className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm transition ${
                  active
                    ? "border-primary text-gray-900 dark:text-white"
                    : "border-transparent text-gray-500 hover:text-gray-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                }`}
                style={{ fontWeight: active ? 600 : 500 }}
              >
                {t.label}
              </button>
            );
          })}
        </nav>
        {children}
      </div>
    </div>
  );
}
