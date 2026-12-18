"use client";

import { useEffect, useState } from "react";
import { Edit, Truck } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  procedureInventoryService,
  type ProcedureInventorySupplier,
} from "@/services/procedure-inventory.service";
import { ProcedurePageSkeleton } from "./ProcedurePageSkeleton";
import { useAuth } from "@/contexts/AuthContext";
import {
  InventoryDetailSection,
  InventoryField,
  InventoryStatusBadge,
  toDisplayText,
} from "./procedure-inventory-ui";

const STATUS_COLORS: Record<string, { color: string; bg: string }> = {
  Active: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  Inactive: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

export function ViewProcedureInventorySupplierPage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canUpdate = can("procedure.suppliers", "update");
  const [supplier, setSupplier] = useState<ProcedureInventorySupplier | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const detail = await procedureInventoryService.getSupplierById(id);
        setSupplier(detail);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load supplier",
        );
        navigateTo("/procedure-master/suppliers", { replace: true });
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, [id, navigateTo]);

  if (loading) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!supplier) {
    return null;
  }

  return (
    <>
      <PageHeader
        title="Supplier Details"
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Suppliers", onClick: () => navigateTo("/procedure-master/suppliers") },
          { label: supplier.code },
        ]}
        actions={[
          ...(canUpdate
            ? [
                {
                  label: "Edit",
                  icon: Edit,
                  onClick: () =>
                    navigateTo(`/procedure-master/suppliers/${supplier.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pt-4 pb-6">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  <Truck className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 700 }}
                  >
                    {supplier.name}
                  </h2>
                  <InventoryStatusBadge label={supplier.status} styles={STATUS_COLORS} />
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {supplier.code}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            {[
              { label: "Contact", value: toDisplayText(supplier.contactPerson) },
              { label: "Phone", value: toDisplayText(supplier.phone) },
              { label: "Orders", value: supplier.totalOrders },
              { label: "Payment", value: toDisplayText(supplier.paymentTerms) },
            ].map((entry) => (
              <div key={entry.label} className="bg-white dark:bg-black p-4 text-center">
                <InventoryField label={entry.label} value={entry.value} />
              </div>
            ))}
          </div>

          <InventoryDetailSection
            title="Contact"
            description="Primary contact channels for procurement follow-up."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <InventoryField label="Contact Person" value={toDisplayText(supplier.contactPerson)} />
              <InventoryField label="Phone" value={toDisplayText(supplier.phone)} />
              <InventoryField label="Email" value={toDisplayText(supplier.email)} />
              <InventoryField label="Address" value={toDisplayText(supplier.address)} />
            </div>
          </InventoryDetailSection>

          <InventoryDetailSection
            title="Compliance & Terms"
            description="Tax, license, and commercial references."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <InventoryField label="GSTIN" value={toDisplayText(supplier.gstin)} />
              <InventoryField label="License Number" value={toDisplayText(supplier.licenseNumber)} />
              <InventoryField label="Payment Terms" value={toDisplayText(supplier.paymentTerms)} />
              <InventoryField label="Status" value={supplier.status} />
            </div>
          </InventoryDetailSection>
        </div>
      </div>
    </>
  );
}
