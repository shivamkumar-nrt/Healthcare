"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { Building2 } from "lucide-react";
import { PageHeader } from "@/components/admin/layout/PageHeader";
export function DomainsPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();

  return (
    <>
      {/* Header */}
      <PageHeader
        title="Domains"
        breadcrumbs={[
          {
            label: "Tenants",
            onClick: () => console.log("Navigate to Tenants"),
          },
          { label: "Domains" },
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {/* Content */}
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="flex items-center justify-center min-h-[400px]">
          <div className="text-center">
            <div className="w-16 h-16 mx-auto mb-4 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center">
              <Building2 className="w-8 h-8 text-[var(--brand-primary)]" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
              Domains Management
            </h3>
            <p className="text-sm text-gray-600 dark:text-zinc-400">
              Domain management features coming soon
            </p>
          </div>
        </div>
      </div>
    </>
  );
}
