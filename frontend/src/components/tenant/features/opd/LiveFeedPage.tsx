"use client";

 
// @ts-nocheck
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { ClinicLiveFeed } from "@/components/tenant/features/opd/components/ClinicLiveFeed";

export function LiveFeedPage() { const { isHeaderPinned, setIsHeaderPinned , navigateTo } = useTenantDashboardContext();

  return (
    <>
      <PageHeader
        title="Live Feed"
        breadcrumbs={[{ label: "Appointments" }, { label: "Live Feed" }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <ClinicLiveFeed isHeaderPinned={isHeaderPinned} />
      </div>
    </>
  );
}








