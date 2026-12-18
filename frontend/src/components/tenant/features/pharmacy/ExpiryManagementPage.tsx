"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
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
import {
  BatchRegisterEmptyState,
  BatchRegisterMobileCard,
  createBatchRegisterColumns,
  createWriteOffColumns,
  EXPIRY_BUCKET_ORDER,
  expiryBucketConfig,
  ExpiredStockNotice,
  formatInr,
  RaiseWriteOffDialog,
  ReturnToSupplierDialog,
  TruncationNotice,
  WriteOffEmptyState,
  WriteOffMobileCard,
} from "@/components/tenant/features/pharmacy/pharmacy-expiry-ui";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  PharmacyBatchRegister,
  PharmacyExpiryBucket,
  PHARMACY_PURCHASE_RETURN_REASONS,
  PharmacyBatchRegisterRow,
  PharmacyLocationOption,
  PharmacyWriteOff,
  PharmacyWriteOffReason,
  PharmacyWriteOffStatus,
} from "@/services/pharmacy.service";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";

const EMPTY_REGISTER: PharmacyBatchRegister = {
  rows: [],
  summary: [],
  totalCount: 0,
  truncated: false,
};

export function ExpiryManagementPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading, user } = useAuth();
  const canQuarantine =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:expiry");
  /**
   * Sending goods back to a distributor is a purchasing act, not a
   * stock-control one, and it raises a GST document against the supplier's
   * ledger — so it answers to the purchasing permission rather than to the
   * expiry one that governs quarantine and write-offs.
   */
  const canReturnToSupplier =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:purchase");
  /**
   * Approving or rejecting a write-off is POST /write-offs/:id/decide, which
   * answers to the stock permission, not the expiry one that raises it.
   */
  const canDecideWriteOff =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");
  const currentUserId = user?.id ?? null;

  /**
   * Expiry and write-offs are one workflow, not two screens: a batch expires,
   * gets quarantined, then someone books the loss and someone else approves
   * it. Splitting them across tabs would hide the second half from the person
   * who just did the first.
   */
  const [view, setView] = useState<"batches" | "writeOffs">("batches");
  const [writeOffs, setWriteOffs] = useState<PharmacyWriteOff[]>([]);
  const [writeOffStatus, setWriteOffStatus] =
    useState<PharmacyWriteOffStatus>("Pending");
  const [writeOffsLoading, setWriteOffsLoading] = useState(false);
  const [decidingId, setDecidingId] = useState<string | null>(null);
  /**
   * The batch being returned to its supplier, if any.
   *
   * The purchase-return register has always pointed people here — "raise one
   * from the batch itself in Batches & Expiry" — at a button that did not
   * exist. Debit notes could only be created through the API, so the register,
   * the supplier recovery report and the debit-note set-off on a payment were
   * all built against a document nobody could produce.
   */
  const [returnTarget, setReturnTarget] =
    useState<PharmacyBatchRegisterRow | null>(null);
  const [isReturning, setIsReturning] = useState(false);

  const [writeOffTarget, setWriteOffTarget] =
    useState<PharmacyBatchRegisterRow | null>(null);
  const [isRaising, setIsRaising] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [bucketFilter, setBucketFilter] = useState<PharmacyExpiryBucket | "all">(
    "all",
  );
  const [statusFilter, setStatusFilter] = useState("all");
  // Category and supplier were shown on every row and could not be filtered
  // on, which is exactly what a category-by-category liquidation review needs.
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [supplierFilter, setSupplierFilter] = useState("all");
  const [categories, setCategories] = useState<string[]>([]);
  const [suppliers, setSuppliers] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [selectedPharmacyId, setSelectedPharmacyId] = useState("all");
  const [register, setRegister] =
    useState<PharmacyBatchRegister>(EMPTY_REGISTER);
  const [pharmacies, setPharmacies] = useState<PharmacyLocationOption[]>([]);
  const [enableMultiplePharmacies, setEnableMultiplePharmacies] =
    useState<boolean>(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isQuarantining, setIsQuarantining] = useState(false);
  /**
   * Expired stock still sitting in `Active` — counted by its own query rather
   * than by filtering the table.
   *
   * The table is capped at a row limit, so counting it would understate the
   * banner on exactly the tenants with the worst problem. This asks the server
   * for the summary of `expired + Active` across everything, and keeps only
   * one row of it.
   */
  const [sellableExpired, setSellableExpired] = useState<{
    batchCount: number;
    stockValue: number;
  }>({ batchCount: 0, stockValue: 0 });

  const isMultiPharmacyMode = enableMultiplePharmacies === true;

  const loadRegister = useCallback(async () => {
    setIsLoading(true);
    try {
      const response = await pharmacyService.listBatchRegister({
        search: searchQuery.trim() || undefined,
        bucket: bucketFilter === "all" ? undefined : bucketFilter,
        status: statusFilter === "all" ? undefined : statusFilter,
        category: categoryFilter === "all" ? undefined : categoryFilter,
        supplierId: supplierFilter === "all" ? undefined : supplierFilter,
        pharmacyId:
          isMultiPharmacyMode && selectedPharmacyId !== "all"
            ? selectedPharmacyId
            : undefined,
      });
      setRegister(response);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load batches",
      );
      setRegister(EMPTY_REGISTER);
    } finally {
      setIsLoading(false);
    }
  }, [
    bucketFilter,
    categoryFilter,
    isMultiPharmacyMode,
    searchQuery,
    selectedPharmacyId,
    statusFilter,
    supplierFilter,
  ]);

  useEffect(() => {
    let active = true;

    const loadSettings = async () => {
      try {
        const settings = await pharmacyService.getPosSettings();
        if (!active) return;
        setEnableMultiplePharmacies(settings.enableMultiplePharmacies);

        if (settings.enableMultiplePharmacies) {
          const options = await pharmacyService.listPharmacyOptions();
          if (active) setPharmacies(options);
        }
      } catch (error) {
        if (active) {
          toast.error(
            error instanceof Error
              ? error.message
              : "Failed to load pharmacy settings",
          );
        }
      }
    };

    const loadFacets = async () => {
      try {
        const [facets, supplierPage] = await Promise.all([
          pharmacyService.listMedicineFacets(),
          pharmacyService.listSuppliers({ limit: 200 }),
        ]);
        if (!active) return;
        setCategories(facets.categories.map((entry) => entry.value));
        setSuppliers(
          supplierPage.data.map((supplier) => ({
            id: supplier.id,
            name: supplier.name,
          })),
        );
      } catch {
        // A filter list that fails to load must not take the register down
        // with it — the page is still usable without the pickers.
        if (active) {
          setCategories([]);
          setSuppliers([]);
        }
      }
    };

    void loadSettings();
    void loadFacets();
    return () => {
      active = false;
    };
  }, []);

  // Debounced so typing in the search box does not fire a query per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      void loadRegister();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadRegister]);

  const summaryByBucket = useMemo(
    () => new Map(register.summary.map((entry) => [entry.bucket, entry])),
    [register.summary],
  );

  const atRiskValue = useMemo(
    () =>
      (["within30", "within60", "within90"] as PharmacyExpiryBucket[]).reduce(
        (sum, bucket) => sum + (summaryByBucket.get(bucket)?.stockValue ?? 0),
        0,
      ),
    [summaryByBucket],
  );

  const columns = useMemo(
    () =>
      createBatchRegisterColumns({
        onWriteOff: (batch) => setWriteOffTarget(batch),
        onReturnToSupplier: (batch) => setReturnTarget(batch),
        canWriteOff: canQuarantine,
        // Sending goods back to a distributor is a purchasing act, not a
        // stock-control one, so it answers to the purchasing permission.
        canReturn: canReturnToSupplier,
      }),
    [canQuarantine, canReturnToSupplier],
  );
  const hasFilters =
    searchQuery.trim() !== "" ||
    bucketFilter !== "all" ||
    statusFilter !== "all" ||
    categoryFilter !== "all" ||
    supplierFilter !== "all" ||
    (isMultiPharmacyMode && selectedPharmacyId !== "all");

  /**
   * Expired stock that is still `Active` is stock the counter can still sell,
   * so this is deliberately scoped to that one combination — not to expired
   * stock generally, most of which is already quarantined and not a risk.
   *
   * Location-scoped with the rest of the page, but never narrowed by the
   * bucket or status filters: a pharmacist browsing healthy stock still needs
   * to be told there is expired stock on the counter.
   */
  const loadSellableExpired = useCallback(async () => {
    try {
      const response = await pharmacyService.listBatchRegister({
        bucket: "expired",
        status: "Active",
        pharmacyId:
          isMultiPharmacyMode && selectedPharmacyId !== "all"
            ? selectedPharmacyId
            : undefined,
        limit: 1,
      });
      const entry = response.summary.find((row) => row.bucket === "expired");
      setSellableExpired({
        batchCount: entry?.batchCount ?? 0,
        stockValue: entry?.stockValue ?? 0,
      });
    } catch {
      // A banner that cannot be counted is simply not shown; the table below
      // still loads, and the figure is never guessed at.
      setSellableExpired({ batchCount: 0, stockValue: 0 });
    }
  }, [isMultiPharmacyMode, selectedPharmacyId]);

  useEffect(() => {
    void loadSellableExpired();
  }, [loadSellableExpired]);

  const loadWriteOffs = useCallback(async () => {
    setWriteOffsLoading(true);
    try {
      setWriteOffs(
        await pharmacyService.listWriteOffs({ status: writeOffStatus }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load write-offs",
      );
      setWriteOffs([]);
    } finally {
      setWriteOffsLoading(false);
    }
  }, [writeOffStatus]);

  useEffect(() => {
    if (view !== "writeOffs") return;
    void loadWriteOffs();
  }, [view, loadWriteOffs]);

  /**
   * A refusal must say why, so it is asked for rather than sent empty. An
   * approval moves stock, so it is confirmed — the batch and quantity are read
   * back before anything leaves the balance.
   */
  /**
   * Raising a write-off does not move stock — it books a request that a second
   * person has to approve. The toast says so, because "written off" and
   * "waiting to be written off" are very different states to leave someone
   * believing.
   */
  /**
   * Raising a debit note takes the stock off the shelf straight away.
   *
   * Unlike a write-off, which only books a request for somebody else to
   * approve, a return is a thing that has physically happened — the carton is
   * going back on the distributor's van. Whether the credit ever arrives is a
   * separate fact, and the purchase-return register is what keeps asking.
   */
  const handleReturnToSupplier = async (payload: {
    qty: number;
    reason: (typeof PHARMACY_PURCHASE_RETURN_REASONS)[number];
    unitPrice: number;
    notes?: string;
  }) => {
    if (!returnTarget?.supplierId) return;

    setIsReturning(true);
    try {
      const note = await pharmacyService.createPurchaseReturn({
        supplierId: returnTarget.supplierId,
        reason: payload.reason,
        supplierInvoiceNo: returnTarget.supplierInvoiceNo ?? undefined,
        items: [
          {
            batchId: returnTarget.id,
            qty: payload.qty,
            unitPrice: payload.unitPrice,
          },
        ],
        notes: payload.notes,
      });
      toast.success(
        `${note.noteNumber} raised — stock has left the shelf. The credit is tracked on Purchase Returns.`,
      );
      setReturnTarget(null);
      // The batch has actually moved, so the register behind this screen has
      // to be reloaded rather than left showing the old quantity.
      await loadRegister();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to raise the return",
      );
    } finally {
      setIsReturning(false);
    }
  };

  const handleRaiseWriteOff = async (payload: {
    quantity: number;
    reason: PharmacyWriteOffReason;
    notes?: string;
  }) => {
    if (!writeOffTarget) return;

    setIsRaising(true);
    try {
      const created = await pharmacyService.requestWriteOff({
        batchId: writeOffTarget.id,
        ...payload,
      });
      toast.success(
        `${created.code} raised — waiting for another user to approve it. Nothing has left stock yet.`,
      );
      setWriteOffTarget(null);
      // The batch itself has not moved, but the pending queue has.
      if (view === "writeOffs") {
        await loadWriteOffs();
      }
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to raise the write-off",
      );
    } finally {
      setIsRaising(false);
    }
  };

  const handleDecide = async (writeOff: PharmacyWriteOff, approve: boolean) => {
    let reason: string | undefined;

    if (approve) {
      const confirmed = await confirmAction({
        title: `Approve write-off ${writeOff.code}?`,
        description:
          `Writes off ${writeOff.quantity} of ${writeOff.medicineName} from batch ` +
          `${writeOff.batchNo}: the stock is removed and a loss of ` +
          `${formatInr(writeOff.totalCost)} is booked. This cannot be undone.`,
        confirmLabel: "Approve",
      });
      if (!confirmed) return;
    } else {
      const entered = window.prompt(
        `Why is ${writeOff.code} being rejected? The reason is stored on the ` +
          `record.`,
      );
      if (entered === null) return;
      if (!entered.trim()) {
        toast.error("A rejection needs a reason");
        return;
      }
      reason = entered.trim();
    }

    setDecidingId(writeOff.id);
    try {
      await pharmacyService.decideWriteOff(writeOff.id, { approve, reason });
      toast.success(
        approve
          ? `${writeOff.code} approved — stock removed`
          : `${writeOff.code} rejected`,
      );
      // An approval moves stock, so the batch figures behind it are stale.
      await Promise.all([
        loadWriteOffs(),
        loadRegister(),
        loadSellableExpired(),
      ]);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record the decision",
      );
    } finally {
      setDecidingId(null);
    }
  };

  const writeOffColumns = useMemo(
    () =>
      createWriteOffColumns({
        onDecide: handleDecide,
        canDecide: canDecideWriteOff,
        decidingId,
        currentUserId,
      }),
    // handleDecide closes over the loaders, which are stable callbacks.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canDecideWriteOff, decidingId, currentUserId, loadWriteOffs, loadRegister],
  );

  const pendingLoss = useMemo(
    () =>
      writeOffs
        .filter((writeOff) => writeOff.status === "Pending")
        .reduce((sum, writeOff) => sum + writeOff.totalCost, 0),
    [writeOffs],
  );

  const handleQuarantine = async () => {
    if (!canQuarantine) {
      toast.error("You do not have permission to quarantine expired stock");
      return;
    }
    setIsQuarantining(true);
    try {
      const result = await pharmacyService.runExpiryQuarantine();
      toast.success(
        result.quarantined === 0
          ? "Nothing to quarantine — no expired batch is still active"
          : `${result.quarantined} batch${
              result.quarantined === 1 ? "" : "es"
            } moved to quarantine`,
      );
      await Promise.all([loadRegister(), loadSellableExpired()]);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to quarantine expired batches",
      );
    } finally {
      setIsQuarantining(false);
    }
  };

  const writeOffFilterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <Select
        value={writeOffStatus}
        onValueChange={(value) =>
          setWriteOffStatus(value as PharmacyWriteOffStatus)
        }
      >
        <SelectTrigger className="w-full md:w-[200px] h-9 text-sm">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="Pending">Awaiting approval</SelectItem>
          <SelectItem value="Approved">Approved</SelectItem>
          <SelectItem value="Rejected">Rejected</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  const batchFilterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex-1">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by medicine, code, batch number..."
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      </div>
      <Select
        value={bucketFilter}
        onValueChange={(value) =>
          setBucketFilter(value as PharmacyExpiryBucket | "all")
        }
      >
        <SelectTrigger className="w-full md:w-[200px] h-9 text-sm">
          <SelectValue placeholder="Expiry Window" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Expiry Windows</SelectItem>
          {EXPIRY_BUCKET_ORDER.map((bucket) => (
            <SelectItem key={bucket} value={bucket}>
              {expiryBucketConfig[bucket].label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select value={statusFilter} onValueChange={setStatusFilter}>
        <SelectTrigger className="w-full md:w-[170px] h-9 text-sm">
          <SelectValue placeholder="Batch Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Active">Active</SelectItem>
          <SelectItem value="Quarantined">Quarantined</SelectItem>
          <SelectItem value="WrittenOff">Written off</SelectItem>
        </SelectContent>
      </Select>
      {categories.length > 0 ? (
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categories.map((category) => (
              <SelectItem key={category} value={category}>
                {category}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {suppliers.length > 0 ? (
        <Select value={supplierFilter} onValueChange={setSupplierFilter}>
          <SelectTrigger className="w-full md:w-[200px] h-9 text-sm">
            <SelectValue placeholder="Supplier" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Suppliers</SelectItem>
            {suppliers.map((supplier) => (
              <SelectItem key={supplier.id} value={supplier.id}>
                {supplier.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      {isMultiPharmacyMode ? (
        <Select
          value={selectedPharmacyId}
          onValueChange={setSelectedPharmacyId}
        >
          <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
            <SelectValue placeholder="Pharmacy" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Locations</SelectItem>
            {pharmacies.map((pharmacy) => (
              <SelectItem key={pharmacy.id} value={pharmacy.id}>
                {pharmacy.name}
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
        title="Batches & Expiry"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Batches & Expiry" },
        ]}
        layout="breadcrumb-left"
        filterPanel={view === "batches" ? batchFilterPanel : writeOffFilterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="flex overflow-hidden rounded-md border border-gray-200 dark:border-zinc-700 w-fit">
          {(
            [
              ["batches", "Batches"],
              ["writeOffs", "Write-offs"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={view === id}
              onClick={() => setView(id)}
              className={`h-8 px-3.5 text-xs transition-colors ${
                view === id
                  ? "bg-[var(--brand-primary)] text-white"
                  : "bg-white text-gray-500 hover:bg-gray-50 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {sellableExpired.batchCount > 0 ? (
          <ExpiredStockNotice
            batchCount={sellableExpired.batchCount}
            stockValue={sellableExpired.stockValue}
            onQuarantine={handleQuarantine}
            running={isQuarantining}
            canQuarantine={canQuarantine}
          />
        ) : null}

        {view === "batches" ? (
        <>
        {returnTarget ? (
          <ReturnToSupplierDialog
            batch={returnTarget}
            onCancel={() => setReturnTarget(null)}
            onSubmit={handleReturnToSupplier}
            submitting={isReturning}
          />
        ) : null}
        {writeOffTarget ? (
          <RaiseWriteOffDialog
            batch={writeOffTarget}
            onCancel={() => setWriteOffTarget(null)}
            onSubmit={handleRaiseWriteOff}
            submitting={isRaising}
          />
        ) : null}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {EXPIRY_BUCKET_ORDER.map((bucket) => {
            const entry = summaryByBucket.get(bucket);
            const cfg = expiryBucketConfig[bucket];
            const count = entry?.batchCount ?? 0;
            return (
              <StatCard
                key={bucket}
                label={cfg.short}
                value={count}
                subValue={formatInr(entry?.stockValue ?? 0)}
                color={count > 0 && bucket !== "healthy" ? cfg.color : undefined}
              />
            );
          })}
          <StatCard
            label="At risk ≤ 90d"
            value={formatInr(atRiskValue)}
            subValue="value at cost"
            color={atRiskValue > 0 ? "#f59e0b" : undefined}
          />
        </div>

        {register.truncated ? (
          <TruncationNotice
            shown={register.rows.length}
            total={register.totalCount}
          />
        ) : null}

        <DataTable
          columns={columns}
          data={register.rows}
          loading={isLoading}
          mobileCard={(batch) => <BatchRegisterMobileCard batch={batch} />}
          emptyState={<BatchRegisterEmptyState filtered={hasFilters} />}
        />
        </>
        ) : (
        <>
        {writeOffStatus === "Pending" && writeOffs.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <StatCard label="Awaiting approval" value={writeOffs.length} />
            <StatCard
              label="Loss if approved"
              value={formatInr(pendingLoss)}
              subValue="at cost"
              color={pendingLoss > 0 ? "#f59e0b" : undefined}
            />
          </div>
        ) : null}

        <DataTable
          columns={writeOffColumns}
          data={writeOffs}
          loading={writeOffsLoading}
          mobileCard={(writeOff) => (
            <WriteOffMobileCard
              writeOff={writeOff}
              onDecide={handleDecide}
              canDecide={canDecideWriteOff}
              decidingId={decidingId}
              currentUserId={currentUserId}
            />
          )}
          emptyState={<WriteOffEmptyState status={writeOffStatus} />}
        />
        </>
        )}
      </div>
    </>
  );
}

function StatCard({
  label,
  value,
  subValue,
  color,
}: {
  label: string;
  value: string | number;
  subValue?: string;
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
      {subValue ? (
        <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500 tabular-nums mt-0.5">
          {subValue}
        </div>
      ) : null}
    </div>
  );
}
