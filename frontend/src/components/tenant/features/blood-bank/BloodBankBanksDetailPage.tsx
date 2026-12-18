"use client";

import { useCallback, useEffect, useState } from "react";
import { Pencil, Power, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Skeleton } from "@/components/ui/skeleton";
import { branchesService } from "@/services/branches.service";
import {
  bloodBankBanksService,
  type BloodBankBank,
} from "@/services/blood-bank-banks.service";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { BloodBankStoragePanel } from "./BloodBankBanksStoragePanel";
import { BANKS_TAB_PATH, bankPath } from "./banks.validation";
import {
  BloodBankDetailSection,
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";

export function BloodBankBanksDetailPage({ id }: { id: string }) {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const can = useBloodBankCan();
  const canUpdate = can("tenant:blood_bank.facility:update");
  const canDelete = can("tenant:blood_bank.facility:delete");
  const canReadStorage = can("tenant:blood_bank.storage:read");

  const [bank, setBank] = useState<BloodBankBank | null>(null);
  const [branchName, setBranchName] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"status" | "delete" | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const loaded = await bloodBankBanksService.get(id);
      setBank(loaded);
      if (loaded.branchId) {
        const branches = await branchesService.getBranchOptions().catch(() => []);
        setBranchName(
          branches.find((branch) => branch.id === loaded.branchId)?.name ?? null,
        );
      } else {
        setBranchName(null);
      }
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "Failed to load blood bank";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const active = bank?.status === "ACTIVE";

  return (
    <>
      <PageHeader
        title={bank?.name ?? "Blood Bank"}
        breadcrumbs={[
          { label: "Blood Bank", onClick: () => navigateTo("/blood-bank/dashboard") },
          { label: "Settings", onClick: () => navigateTo("/blood-bank/settings") },
          { label: "Blood Banks", onClick: () => navigateTo(BANKS_TAB_PATH) },
          { label: bank?.code ?? "Details" },
        ]}
        actions={
          bank
            ? [
                ...(canUpdate
                  ? [
                      {
                        label: "Edit",
                        icon: Pencil,
                        onClick: () => navigateTo(bankPath(id, "edit")),
                        variant: "outline" as const,
                      },
                      {
                        label: active ? "Deactivate" : "Activate",
                        icon: Power,
                        onClick: () => setConfirm("status"),
                        variant: "outline" as const,
                      },
                    ]
                  : []),
                ...(canDelete
                  ? [
                      {
                        label: "Delete",
                        icon: Trash2,
                        onClick: () => setConfirm("delete"),
                        variant: "outline" as const,
                      },
                    ]
                  : []),
              ]
            : []
        }
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void load()}
        isReloading={loading}
        reloadTooltip="Refresh blood bank"
      />

      <div className="px-4 pb-6 pt-4">
        {loading && !bank ? (
          <div className="space-y-3">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-64 w-full" />
          </div>
        ) : error && !bank ? (
          <BloodBankErrorBanner message={error} />
        ) : bank ? (
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
            <BloodBankDetailSection
              title="Overview"
              description="Identity and licensing of this blood bank."
            >
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <BloodBankField label="Name" value={bank.name} />
                <BloodBankField label="Code" value={bank.code} />
                <BloodBankField
                  label="Status"
                  value={<BloodBankStatusBadge status={bank.status} />}
                />
                <BloodBankField
                  label="Branch"
                  value={branchName ?? (bank.branchId ? "Linked branch" : "—")}
                />
                <BloodBankField label="Licence no." value={bank.licenseNumber} />
                <BloodBankField label="Responsible officer" value={bank.responsibleOfficer} />
              </div>
            </BloodBankDetailSection>
            <BloodBankDetailSection title="Location & contact">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <BloodBankField label="Address" value={bank.address} />
                <BloodBankField label="City" value={bank.city} />
                <BloodBankField label="State" value={bank.state} />
                <BloodBankField label="Country" value={bank.country} />
                <BloodBankField label="Contact number" value={bank.contactNumber} />
                <BloodBankField label="Email" value={bank.email} />
                <BloodBankField label="Operating hours" value={bank.operatingHours} />
                <BloodBankField label="Created" value={formatDateTime(bank.createdAt)} />
                <BloodBankField label="Updated" value={formatDateTime(bank.updatedAt)} />
              </div>
            </BloodBankDetailSection>
            {canReadStorage ? (
              <BloodBankDetailSection
                title="Storage"
                description="Where units and components are physically kept."
              >
                <BloodBankStoragePanel bloodBankId={bank.id} />
              </BloodBankDetailSection>
            ) : null}
          </div>
        ) : null}
      </div>

      <BloodBankConfirmDialog
        open={confirm !== null}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        title={
          confirm === "delete"
            ? `Delete ${bank?.name ?? "blood bank"}?`
            : active
              ? `Deactivate ${bank?.name ?? "blood bank"}?`
              : `Activate ${bank?.name ?? "blood bank"}?`
        }
        description={
          confirm === "delete"
            ? "This removes the blood bank. It is refused while the bank still holds units, components or open requests."
            : active
              ? "An inactive blood bank cannot be chosen for new collections or stock."
              : "The blood bank becomes available for collections and stock again."
        }
        confirmLabel={
          confirm === "delete" ? "Delete" : active ? "Deactivate" : "Activate"
        }
        destructive={confirm === "delete" || active}
        onConfirm={async () => {
          if (!bank) return;
          if (confirm === "delete") {
            await bloodBankBanksService.remove(bank.id);
            toast.success(`${bank.name} deleted`);
            navigateTo(BANKS_TAB_PATH, { replace: true });
            return;
          }
          const updated = await bloodBankBanksService.setStatus(
            bank.id,
            active ? "INACTIVE" : "ACTIVE",
          );
          setBank(updated);
          toast.success(`${bank.name} ${active ? "deactivated" : "activated"}`);
        }}
      />
    </>
  );
}
