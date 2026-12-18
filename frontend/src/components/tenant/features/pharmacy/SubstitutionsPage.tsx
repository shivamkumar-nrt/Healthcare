"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeftRight, ArrowRight, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog-classic";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyMedicineSuggestion,
  type PharmacySubstitution,
} from "@/services/pharmacy.service";

/**
 * §5.2's doctor-approved substitution list.
 *
 * The brief allows substitution "only from a doctor-approved substitution
 * list", and the list did not exist. That absence had a cost at the counter:
 * when a brand is out of stock a pharmacist either refuses the patient or
 * swaps anyway with nothing recording it, and the second is what actually
 * happens.
 *
 * Two things this screen is careful about:
 *
 *  - **A pair is approved, not a salt.** Two products sharing a composition
 *    can differ in strength, release profile or excipients. The form asks for
 *    two specific medicines, because inferring equivalence from text would be
 *    the software making a clinical judgement.
 *  - **One-way by default.** Accepting a generic where a brand was written is
 *    not the same decision as accepting the brand where the generic was
 *    written — the difference lands on the patient's bill. Both directions is
 *    a deliberate tick, not the default.
 */

export function SubstitutionsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canApprove =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.substitutions:approve");

  const [rows, setRows] = useState<PharmacySubstitution[]>([]);
  const [medicines, setMedicines] = useState<PharmacyMedicineSuggestion[]>([]);
  const [showInactive, setShowInactive] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const [isFormOpen, setIsFormOpen] = useState(false);
  const [prescribedId, setPrescribedId] = useState("");
  const [substituteId, setSubstituteId] = useState("");
  const [isBidirectional, setIsBidirectional] = useState(false);
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      const [approvals, catalogue] = await Promise.all([
        pharmacyService.listSubstitutions({ includeInactive: showInactive }),
        pharmacyService
          .listMedicineSuggestions({ limit: 500 })
          .catch(() => [] as PharmacyMedicineSuggestion[]),
      ]);
      setRows(approvals);
      setMedicines(catalogue);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load the substitution list",
      );
    } finally {
      setIsLoading(false);
    }
  }, [showInactive]);

  useEffect(() => {
    void load();
  }, [load]);

  const visible = useMemo(() => {
    const term = searchQuery.trim().toLowerCase();
    if (!term) return rows;
    return rows.filter(
      (row) =>
        (row.prescribedMedicine?.name ?? "").toLowerCase().includes(term) ||
        (row.substituteMedicine?.name ?? "").toLowerCase().includes(term) ||
        row.approvedByName.toLowerCase().includes(term),
    );
  }, [rows, searchQuery]);

  const activeCount = useMemo(
    () => rows.filter((row) => row.isActive).length,
    [rows],
  );
  const bothWaysCount = useMemo(
    () => rows.filter((row) => row.isActive && row.isBidirectional).length,
    [rows],
  );

  const resetForm = () => {
    setPrescribedId("");
    setSubstituteId("");
    setIsBidirectional(false);
    setNotes("");
  };

  const handleApprove = async () => {
    if (!prescribedId || !substituteId) {
      toast.error("Pick both the prescribed medicine and the substitute");
      return;
    }
    if (prescribedId === substituteId) {
      toast.error("A medicine cannot be a substitute for itself");
      return;
    }

    setIsSaving(true);
    try {
      await pharmacyService.createSubstitution({
        prescribedMedicineId: prescribedId,
        substituteMedicineId: substituteId,
        isBidirectional,
        notes: notes.trim() || undefined,
      });
      toast.success("Substitution approved");
      setIsFormOpen(false);
      resetForm();
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to approve the substitution",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleWithdraw = async (row: PharmacySubstitution) => {
    const confirmed = window.confirm(
      `Withdraw the approval to dispense ${
        row.substituteMedicine?.name ?? "the substitute"
      } instead of ${
        row.prescribedMedicine?.name ?? "the prescribed item"
      }? Past dispenses stay on record.`,
    );
    if (!confirmed) return;

    try {
      await pharmacyService.withdrawSubstitution(row.id);
      toast.success("Approval withdrawn");
      await load();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to withdraw",
      );
    }
  };

  const columns = useMemo<ColumnDef<PharmacySubstitution>[]>(
    () => [
      {
        id: "pair",
        header: "Approved swap",
        cell: ({ row }) => (
          <div className="flex items-center gap-2">
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.prescribedMedicine?.name ?? "—"}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                prescribed
              </p>
            </div>
            {row.original.isBidirectional ? (
              <ArrowLeftRight className="w-4 h-4 text-gray-400 shrink-0" />
            ) : (
              <ArrowRight className="w-4 h-4 text-gray-400 shrink-0" />
            )}
            <div>
              <p className="text-sm text-gray-900 dark:text-white">
                {row.original.substituteMedicine?.name ?? "—"}
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                may be dispensed
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "approvedByName",
        header: "Approved by",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.approvedByName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {new Date(row.original.approvedAt).toLocaleDateString("en-IN")}
            </p>
          </div>
        ),
      },
      {
        id: "direction",
        header: "Direction",
        cell: ({ row }) => (
          <Badge variant="outline">
            {row.original.isBidirectional ? "Both ways" : "One way"}
          </Badge>
        ),
      },
      {
        id: "state",
        header: "Status",
        cell: ({ row }) =>
          row.original.isActive ? (
            <Badge className="bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400">
              Active
            </Badge>
          ) : (
            <Badge variant="outline">Withdrawn</Badge>
          ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canApprove && row.original.isActive ? (
            <div className="flex justify-end">
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs"
                onClick={() => void handleWithdraw(row.original)}
              >
                Withdraw
              </Button>
            </div>
          ) : null,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canApprove],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by medicine or prescriber..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={showInactive ? "all" : "active"}
        onValueChange={(value) => setShowInactive(value === "all")}
      >
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Show" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="active">Active approvals only</SelectItem>
          <SelectItem value="all">Include withdrawn</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Substitutions"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Substitutions" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={
          canApprove
            ? [
                {
                  label: "Approve Swap",
                  icon: Plus,
                  onClick: () => setIsFormOpen(true),
                  variant: "primary",
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Approved swaps" value={activeCount} />
          <StatCard label="Both directions" value={bothWaysCount} />
          <StatCard label="Total on file" value={rows.length} />
        </div>

        <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            A pharmacist may only substitute from this list. Each row is one
            specific pair approved by one prescriber &mdash; not a rule about
            salts, because two products sharing a composition can still differ
            in strength or release profile. Every swap made at the counter is
            logged against the approval it was made under.
          </p>
        </div>

        {!canApprove ? (
          <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              You can read this list but not change it &mdash; approving a
              substitution is a prescriber&rsquo;s decision.
            </p>
          </div>
        ) : null}

        <DataTable
          columns={columns}
          data={visible}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <ArrowLeftRight className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No substitutions approved yet.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Until a prescriber approves one, the counter must dispense
                exactly what was written.
              </p>
            </div>
          }
        />
      </div>

      <Dialog open={isFormOpen} onOpenChange={setIsFormOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Approve a substitution</DialogTitle>
            <DialogDescription>
              This authorises the pharmacy to hand over the second medicine when
              the first was prescribed. Your name is recorded against it.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div>
              <Label className="mb-2 block text-xs font-medium">
                Prescribed medicine
              </Label>
              <Select value={prescribedId} onValueChange={setPrescribedId}>
                <SelectTrigger>
                  <SelectValue placeholder="What the doctor writes" />
                </SelectTrigger>
                <SelectContent>
                  {medicines.map((medicine) => (
                    <SelectItem key={medicine.id} value={medicine.id}>
                      {medicine.name}
                      {medicine.strength ? ` ${medicine.strength}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label className="mb-2 block text-xs font-medium">
                May be dispensed instead
              </Label>
              <Select value={substituteId} onValueChange={setSubstituteId}>
                <SelectTrigger>
                  <SelectValue placeholder="What the pharmacy may hand over" />
                </SelectTrigger>
                <SelectContent>
                  {medicines
                    .filter((medicine) => medicine.id !== prescribedId)
                    .map((medicine) => (
                      <SelectItem key={medicine.id} value={medicine.id}>
                        {medicine.name}
                        {medicine.strength ? ` ${medicine.strength}` : ""}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-start justify-between rounded-lg border border-gray-200 px-3 py-3 dark:border-zinc-800 gap-3">
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-white">
                  Approve both directions
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Off by default. Accepting a generic where a brand was written
                  is not the same decision as accepting the brand where the
                  generic was written &mdash; the difference lands on the
                  patient&rsquo;s bill.
                </p>
              </div>
              <input
                type="checkbox"
                className="h-4 w-4 mt-0.5 shrink-0"
                checked={isBidirectional}
                onChange={(event) => setIsBidirectional(event.target.checked)}
                aria-label="Approve both directions"
              />
            </div>

            <div>
              <Label className="mb-2 block text-xs font-medium">Notes</Label>
              <Input
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="e.g. same salt and strength, confirmed with the manufacturer"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button
                variant="outline"
                onClick={() => setIsFormOpen(false)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button onClick={() => void handleApprove()} disabled={isSaving}>
                {isSaving ? "Approving..." : "Approve"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function StatCard({
  label,
  value,
  color,
}: {
  label: string;
  value: string | number;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}
