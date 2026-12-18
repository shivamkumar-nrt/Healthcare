"use client";

import { useEffect, useState } from "react";
import { Edit, Wrench } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  procedureInventoryService,
  type ProcedureEquipment,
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
  Available: { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  "In Use": { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Under Maintenance": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Retired: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

export function ViewProcedureEquipmentPage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canUpdate = can("procedure.equipment", "update");
  const canMaintain = can("procedure.equipment", "maintain");
  const [equipment, setEquipment] = useState<ProcedureEquipment | null>(null);
  const [maintenanceLogs, setMaintenanceLogs] = useState<
    Awaited<ReturnType<typeof procedureInventoryService.listEquipmentMaintenanceLogs>>
  >([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const load = async () => {
      try {
        setLoading(true);
        const [detail, logs] = await Promise.all([
          procedureInventoryService.getEquipmentById(id),
          procedureInventoryService.listEquipmentMaintenanceLogs(id),
        ]);
        setEquipment(detail);
        setMaintenanceLogs(logs);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load equipment",
        );
        navigateTo("/procedure-master/equipment", { replace: true });
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [id, navigateTo]);

  if (loading) {
    return <ProcedurePageSkeleton variant="detail" />;
  }

  if (!equipment) {
    return null;
  }

  return (
    <>
      <PageHeader
        title="Equipment Details"
        breadcrumbs={[
          { label: "Procedure Master", onClick: () => navigateTo("/procedure-master/rooms") },
          { label: "Equipment", onClick: () => navigateTo("/procedure-master/equipment") },
          { label: equipment.code },
        ]}
        actions={[
          ...(canUpdate
            ? [
                {
                  label: "Edit",
                  icon: Edit,
                  onClick: () =>
                    navigateTo(`/procedure-master/equipment/${equipment.id}/edit`),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 pt-4 pb-6 space-y-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="px-4 md:px-6 py-4 md:py-6 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex flex-col md:flex-row md:items-center gap-4">
              <Avatar className="w-20 h-20">
                <AvatarFallback
                  className="text-white text-xl"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  <Wrench className="w-8 h-8" />
                </AvatarFallback>
              </Avatar>
              <div className="flex-1">
                <div className="flex flex-col md:flex-row md:items-center gap-2 md:gap-3 mb-2">
                  <h2
                    className="text-lg text-gray-900 dark:text-white"
                    style={{ fontWeight: 700 }}
                  >
                    {equipment.name}
                  </h2>
                  <InventoryStatusBadge
                    label={equipment.status}
                    styles={STATUS_COLORS}
                  />
                </div>
                <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">
                  {equipment.code} - {equipment.category}
                </p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-px bg-gray-200 dark:bg-zinc-800 border-b border-gray-200 dark:border-zinc-800">
            {[
              { label: "Department", value: toDisplayText(equipment.departmentName) },
              { label: "Branch", value: toDisplayText(equipment.branchName) },
              { label: "Location", value: toDisplayText(equipment.locationLabel) },
              { label: "Supplier", value: toDisplayText(equipment.supplierName) },
            ].map((item) => (
              <div key={item.label} className="bg-white dark:bg-black p-4 text-center">
                <InventoryField label={item.label} value={item.value} />
              </div>
            ))}
          </div>

          <InventoryDetailSection
            title="Purchase & Warranty"
            description="Manufacturer, model, serial, and purchase references."
          >
            <div className="grid md:grid-cols-2 gap-4">
              <InventoryField label="Manufacturer" value={toDisplayText(equipment.manufacturer)} />
              <InventoryField label="Model Number" value={toDisplayText(equipment.modelNumber)} />
              <InventoryField label="Serial Number" value={toDisplayText(equipment.serialNumber)} />
              <InventoryField label="Purchase Date" value={toDisplayText(equipment.purchaseDate)} />
              <InventoryField label="Warranty Expiry" value={toDisplayText(equipment.warrantyExpiryDate)} />
            </div>
          </InventoryDetailSection>

          <InventoryDetailSection
            title="Maintenance"
            description="Current maintenance note captured for this equipment."
          >
            <p className="text-sm text-gray-900 dark:text-white">
              {toDisplayText(equipment.maintenanceNotes, "No maintenance notes")}
            </p>
          </InventoryDetailSection>
        </div>

        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <div className="p-4 md:p-6 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
              Maintenance Log
            </h3>
            {canMaintain && (
              <Button
                variant="outline"
                size="sm"
                onClick={async () => {
                  try {
                    await procedureInventoryService.addEquipmentMaintenanceLog(id, {
                      serviceDate: new Date().toISOString().slice(0, 10),
                      statusBefore: equipment.status,
                      statusAfter: "Under Maintenance",
                      notes: "Maintenance entry added from equipment detail page.",
                    });
                    toast.success("Maintenance log added");
                    const [detail, logs] = await Promise.all([
                      procedureInventoryService.getEquipmentById(id),
                      procedureInventoryService.listEquipmentMaintenanceLogs(id),
                    ]);
                    setEquipment(detail);
                    setMaintenanceLogs(logs);
                  } catch (error) {
                    toast.error(
                      error instanceof Error
                        ? error.message
                        : "Failed to add maintenance log",
                    );
                  }
                }}
              >
                <Wrench className="w-3.5 h-3.5 mr-1.5" /> Add Log
              </Button>
            )}
          </div>
          <div className="p-4 md:p-6 space-y-3">
            {maintenanceLogs.length > 0 ? (
              maintenanceLogs.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4"
                >
                  <div className="text-sm text-gray-900 dark:text-white font-medium">
                    {item.serviceDate}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {item.statusBefore} to {item.statusAfter}
                  </div>
                  <div className="text-xs text-gray-600 dark:text-zinc-300 mt-2">
                    {toDisplayText(item.notes, "No notes")}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No maintenance logs found
              </p>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
