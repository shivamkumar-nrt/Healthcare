"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Scale, Search } from "lucide-react";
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
  DialogFooter,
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
import { Textarea } from "@/components/ui/textarea";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyBatchRegisterRow,
} from "@/services/pharmacy.service";

import {
  buildOpeningBalanceAdjustment,
  defaultOpeningBalanceLocation,
  openingBalanceScope,
  type OpeningBalanceLocation,
} from "./opening-balance.helpers";

import {
  NoteBlock,
  StatCard,
  errorMessage,
  formatINR,
} from "../accounting/accounting-ui";

/**
 * Batch and stock opening balances (§4 Stocks → Stock Auditing & Openings).
 *
 * The screen a clinic uses once, at cutover, and occasionally afterwards when
 * a batch was entered wrong. It exists because the alternative — correcting an
 * opening figure by quietly editing the batch row — leaves no record that the
 * number changed, and an opening balance that can move without trace makes
 * every stock report after it unprovable.
 *
 * So a correction here is posted as a **stock adjustment**, exactly like any
 * other movement: the batch reaches its new figure through an entry that says
 * who changed it, by how much, and why. Slower than editing a field, and the
 * only version that can be audited.
 */
export function OpeningBalancesPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canAdjust =
    !permissionsLoading &&
    (hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock") ||
      hasPermissionSlug(permissionSlugs, "tenant:pharmacy.dispensing:issue"));

  const [batches, setBatches] = useState<PharmacyBatchRegisterRow[]>([]);
  /**
   * Whether the register held back rows.
   *
   * Surfaced rather than swallowed: somebody correcting opening figures needs
   * to know the list they are working through is not the whole list, or they
   * will finish it and believe the job is done.
   */
  const [truncated, setTruncated] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  /**
   * Where the count was taken.
   *
   * Null until settings say whether this clinic has more than one location. In
   * multi-location mode the register's quantities are tenant-wide unless the
   * read is scoped, so the figure being corrected and the figure on screen have
   * to come from the same shelf — and the backend refuses an adjustment that
   * does not name one.
   */
  const [locations, setLocations] = useState<OpeningBalanceLocation[]>([]);
  const [selectedLocationId, setSelectedLocationId] = useState<string | null>(
    null,
  );
  const [isMultiLocation, setIsMultiLocation] = useState<boolean | null>(null);

  const [editing, setEditing] = useState<PharmacyBatchRegisterRow | null>(null);
  const [countedQty, setCountedQty] = useState("");
  const [reason, setReason] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const selectedLocation = useMemo(
    () => locations.find((entry) => entry.id === selectedLocationId) ?? null,
    [locations, selectedLocationId],
  );

  useEffect(() => {
    const loadLocations = async () => {
      try {
        const settings = await pharmacyService.getPosSettings();
        if (!settings.enableMultiplePharmacies) {
          setIsMultiLocation(false);
          return;
        }
        // Godowns are a place stock can be opened into only in godown mode.
        const [warehouses, pharmacies] = await Promise.all([
          settings.stockSupplyMode === "godown"
            ? pharmacyService.listWarehouseOptions()
            : Promise.resolve([]),
          pharmacyService.listPharmacyOptions(),
        ]);
        const options: OpeningBalanceLocation[] = [
          ...warehouses.map((warehouse) => ({
            id: warehouse.id,
            name: warehouse.name,
            kind: "warehouse" as const,
          })),
          ...pharmacies.map((pharmacy) => ({
            id: pharmacy.id,
            name: pharmacy.name,
            kind: "pharmacy" as const,
          })),
        ];
        setLocations(options);
        setSelectedLocationId(
          defaultOpeningBalanceLocation(options, {
            pharmacyId: pharmacies.find((entry) => entry.isDefault)?.id,
            warehouseId: warehouses.find((entry) => entry.isDefault)?.id,
          })?.id ?? null,
        );
        setIsMultiLocation(true);
      } catch (error) {
        toast.error(errorMessage(error, "Failed to load stock locations"));
        setIsMultiLocation(false);
      }
    };
    void loadLocations();
  }, []);

  const load = useCallback(async () => {
    // Nothing is read until settings say whether a location is needed: an
    // unscoped read would show tenant-wide figures that the correction dialog
    // would then compare against one shelf.
    if (isMultiLocation === null) return;
    setIsLoading(true);
    try {
      const register = await pharmacyService.listBatchRegister({
        search: searchQuery.trim() || undefined,
        limit: 200,
        ...openingBalanceScope(selectedLocation),
      });
      setBatches(register.rows);
      setTruncated(register.truncated);
      setTotalCount(register.totalCount);
    } catch (error) {
      toast.error(errorMessage(error, "Failed to load the batch register"));
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, isMultiLocation, selectedLocation]);

  useEffect(() => {
    const timer = setTimeout(() => void load(), 250);
    return () => clearTimeout(timer);
  }, [load]);

  const difference = useMemo(() => {
    if (!editing || countedQty.trim() === "") return null;
    return Number(countedQty) - editing.stockQty;
  }, [editing, countedQty]);

  const openAdjust = (batch: PharmacyBatchRegisterRow) => {
    setEditing(batch);
    setCountedQty(String(batch.stockQty));
    setReason("");
  };

  const handleSave = async () => {
    if (!editing) return;
    if (countedQty.trim() === "" || Number.isNaN(Number(countedQty))) {
      toast.error("Enter the quantity actually present.");
      return;
    }
    if (difference === 0) {
      toast.error(
        "That is the figure already recorded. Nothing to post — close this instead.",
      );
      return;
    }
    if (!reason.trim()) {
      toast.error(
        "Say why the opening figure is changing. An unexplained adjustment makes every later stock report unprovable.",
      );
      return;
    }

    if (isMultiLocation && !selectedLocation) {
      toast.error(
        "Choose the warehouse or pharmacy this count was taken at. A correction that does not name one cannot be posted.",
      );
      return;
    }

    setIsSaving(true);
    try {
      await pharmacyService.createStockAdjustment(
        editing.medicineId,
        buildOpeningBalanceAdjustment({
          batchId: editing.id,
          batchNo: editing.batchNo,
          recordedQty: editing.stockQty,
          countedQty: Number(countedQty),
          reason,
          location: selectedLocation,
        }),
      );
      toast.success(`${editing.medicineName} adjusted`);
      setEditing(null);
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Failed to post the adjustment"));
    } finally {
      setIsSaving(false);
    }
  };

  const columns = useMemo<ColumnDef<PharmacyBatchRegisterRow>[]>(
    () => [
      {
        accessorKey: "medicineName",
        header: "Item",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.medicineName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.medicineCode}
              {row.original.strength ? ` · ${row.original.strength}` : ""}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "batchNo",
        header: "Batch",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.batchNo}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              expires {row.original.expiryDate}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge variant="outline">{row.original.status}</Badge>
        ),
      },
      {
        accessorKey: "stockQty",
        header: "On record",
        cell: ({ row }) => (
          <div
            className="text-right text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            {row.original.stockQty}
          </div>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) =>
          canAdjust ? (
            <div className="flex justify-end">
              <Button
                variant="outline"
                size="sm"
                className="h-8 text-xs"
                onClick={() => openAdjust(row.original)}
              >
                Correct opening
              </Button>
            </div>
          ) : null,
      },
    ],
     
    [canAdjust],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-2 flex-1">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by item, code or batch..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      {isMultiLocation && locations.length > 0 ? (
        <Select
          value={selectedLocationId ?? ""}
          onValueChange={setSelectedLocationId}
        >
          <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
            <SelectValue placeholder="Location" />
          </SelectTrigger>
          <SelectContent>
            {locations.map((location) => (
              <SelectItem key={location.id} value={location.id}>
                {location.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );


  return (
    <>
      <PageHeader
        title="Opening Balances"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/stock") },
          { label: "Stock" },
          { label: "Opening Balances" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={isLoading}
        actions={
          <Button
            variant="outline"
            size="sm"
            className="h-9 text-xs"
            onClick={() => navigateTo("/pharmacy/stock-take")}
          >
            Stock take
          </Button>
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <StatCard
            label="Batches shown"
            value={batches.length}
            hint={truncated ? `of ${totalCount} — narrow the search` : undefined}
            color={truncated ? "#f59e0b" : undefined}
          />
          <StatCard
            label="Units on record"
            value={batches
              .reduce((sum, row) => sum + row.stockQty, 0)
              .toLocaleString("en-IN")}
          />
          <StatCard
            label="Quarantined or written off"
            value={
              batches.filter((row) => row.status !== "Active").length
            }
          />
        </div>

        {truncated ? (
          <NoteBlock>
            Showing {batches.length} of {totalCount} batches. Narrow the search
            before working through the list — finishing a truncated list looks
            exactly like finishing the whole one.
          </NoteBlock>
        ) : null}

        {isMultiLocation && locations.length === 0 ? (
          <NoteBlock>
            This clinic runs more than one stock location but none are set up
            yet, so there is nowhere to book a correction against. Add a
            warehouse or pharmacy before correcting opening figures.
          </NoteBlock>
        ) : null}

        <NoteBlock>
          {selectedLocation
            ? `Figures are for ${selectedLocation.name}. `
            : ""}
          A correction here is posted as a stock adjustment, not written
          straight onto the batch. An opening figure that can move without a
          trace makes every stock report after it unprovable — so the batch
          reaches its new number through an entry that records who changed it
          and why. For a full physical count, use Stock Take instead: it is
          approval-gated and posts the whole variance at once.
        </NoteBlock>

        <DataTable
          columns={columns}
          data={batches}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <Scale className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No batches match that search.
              </p>
            </div>
          }
        />
      </div>

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => !open && setEditing(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Correct opening balance</DialogTitle>
            <DialogDescription>
              {editing
                ? `${editing.medicineName} · batch ${editing.batchNo}${
                    selectedLocation ? ` · ${selectedLocation.name}` : ""
                  }`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                  On record
                </Label>
                <Input
                  value={editing?.stockQty ?? 0}
                  readOnly
                  className="h-9 text-sm bg-gray-50 dark:bg-zinc-900"
                />
              </div>
              <div>
                <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                  Actually present
                </Label>
                <Input
                  type="number"
                  min="0"
                  value={countedQty}
                  onChange={(event) => setCountedQty(event.target.value)}
                  className="h-9 text-sm"
                />
              </div>
            </div>

            {difference !== null && difference !== 0 ? (
              <div
                className={`px-4 py-3 rounded-lg border text-xs ${
                  difference > 0
                    ? "border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-400"
                    : "border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-400"
                }`}
              >
                {difference > 0 ? "Adding" : "Removing"}{" "}
                <span style={{ fontWeight: 600 }}>
                  {Math.abs(difference)} unit
                  {Math.abs(difference) === 1 ? "" : "s"}
                </span>
                {editing?.stockValue && editing.stockQty
                  ? ` · about ${formatINR(
                      (editing.stockValue / editing.stockQty) *
                        Math.abs(difference),
                    )} at cost`
                  : ""}
              </div>
            ) : null}

            <div>
              <Label className="text-xs text-gray-600 dark:text-zinc-400 mb-1.5 block">
                Why the figure is changing
              </Label>
              <Textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                rows={3}
                placeholder="Migrated figure was wrong; physical count on cutover day found 40 strips."
                className="text-sm"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setEditing(null)}
              disabled={isSaving}
            >
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={isSaving}>
              {isSaving ? "Posting…" : "Post adjustment"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
