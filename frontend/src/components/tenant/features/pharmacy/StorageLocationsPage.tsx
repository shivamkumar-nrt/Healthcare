"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Printer, Tag } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { ColdChainRegister } from "@/components/tenant/features/pharmacy/pharmacy-cold-chain-ui";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  createStorageColumns,
  formatInr,
  PickingSheetPreview,
  StorageEmptyState,
  StorageMobileCard,
  StorageNodeDialog,
} from "@/components/tenant/features/pharmacy/pharmacy-storage-ui";
import {
  flattenStorageTree,
  groupPickingSheet,
  LABEL_SHEET_PRESETS,
  type LabelSheetPresetId,
  type ShelfLabel,
} from "@/components/tenant/features/pharmacy/pharmacy-storage.helpers";
import {
  buildPickingSheetHtml,
  buildShelfLabelSheetHtml,
  openPrintWindow,
} from "@/components/tenant/features/pharmacy/pharmacy-storage-print";
import { branchesService, type BranchOption } from "@/services/branches.service";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  type PharmacyPickingSheet,
  type PharmacyColdChainGap,
  type PharmacyStorageLocation,
  type PharmacyTemperatureReading,
  type PharmacyStorageNodeType,
} from "@/services/pharmacy.service";
import { toast } from "sonner";
import { confirmAction } from "@/components/ui/confirm-dialog";

const EMPTY_SHEET: PharmacyPickingSheet = {
  withinDays: 90,
  generatedAt: "",
  rows: [],
  totals: { lineCount: 0, stockQty: 0, stockValue: 0, unplaced: 0 },
};

export function StorageLocationsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canEdit =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");

  /**
   * Laying the storage out and walking it are one workflow, not two screens:
   * somebody lays out a rack, prints its labels, then walks the near-expiry
   * sheet that the layout is what makes sortable.
   */
  const [view, setView] = useState<"layout" | "picking" | "coldchain">(
    "layout",
  );

  const [branches, setBranches] = useState<BranchOption[]>([]);
  const [branchId, setBranchId] = useState<string>("");
  const [nodes, setNodes] = useState<PharmacyStorageLocation[]>([]);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [dialogParent, setDialogParent] =
    useState<PharmacyStorageLocation | null>(null);
  const [dialogEditing, setDialogEditing] =
    useState<PharmacyStorageLocation | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [labelPreset, setLabelPreset] = useState<LabelSheetPresetId>("a4-24");

  const [sheet, setSheet] = useState<PharmacyPickingSheet>(EMPTY_SHEET);
  const [withinDays, setWithinDays] = useState("90");
  const [sheetLoading, setSheetLoading] = useState(false);

  const [gaps, setGaps] = useState<PharmacyColdChainGap[]>([]);
  const [readings, setReadings] = useState<PharmacyTemperatureReading[]>([]);
  const [breachCount, setBreachCount] = useState(0);
  const [coldLoading, setColdLoading] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const options = await branchesService.getBranchOptions();
        if (!active) return;
        setBranches(options);
        // Storage is per branch by definition, so one has to be chosen before
        // anything can be laid out. The primary is the sensible default.
        const primary = options.find((branch) => branch.isPrimary) ?? options[0];
        if (primary) setBranchId(primary.id);
      } catch (error) {
        if (active) {
          toast.error(
            error instanceof Error ? error.message : "Failed to load branches",
          );
        }
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, []);

  const loadNodes = useCallback(async () => {
    if (!branchId) return;
    setIsLoading(true);
    try {
      setNodes(
        await pharmacyService.listStorageLocations({
          branchId,
          includeInactive: includeInactive || undefined,
        }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load storage locations",
      );
      setNodes([]);
    } finally {
      setIsLoading(false);
    }
  }, [branchId, includeInactive]);

  useEffect(() => {
    void loadNodes();
  }, [loadNodes]);

  const loadSheet = useCallback(async () => {
    setSheetLoading(true);
    try {
      setSheet(
        await pharmacyService.getPickingSheet({
          withinDays: Number(withinDays) || 90,
        }),
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to build the picking sheet",
      );
      setSheet(EMPTY_SHEET);
    } finally {
      setSheetLoading(false);
    }
  }, [withinDays]);

  useEffect(() => {
    if (view !== "picking") return;
    void loadSheet();
  }, [view, loadSheet]);

  const treeRows = useMemo(() => flattenStorageTree(nodes), [nodes]);
  const sheetGroups = useMemo(
    () => groupPickingSheet(sheet.rows),
    [sheet.rows],
  );
  const branchName = useMemo(
    () => branches.find((branch) => branch.id === branchId)?.name ?? "",
    [branches, branchId],
  );

  /**
   * The register and the gaps together.
   *
   * Separately they mislead: a page of readings looks like a compliant fridge
   * even when the fridge next to it has not been read in a week, and the gaps
   * alone say nothing about what the temperatures actually were.
   */
  const loadColdChain = useCallback(async () => {
    setColdLoading(true);
    try {
      const [gapRows, register] = await Promise.all([
        pharmacyService.findColdChainGaps(),
        pharmacyService.listTemperatureReadings({}),
      ]);
      setGaps(gapRows);
      setReadings(register.rows);
      setBreachCount(register.breachCount);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to load the cold chain register",
      );
      setGaps([]);
      setReadings([]);
      setBreachCount(0);
    } finally {
      setColdLoading(false);
    }
  }, []);

  useEffect(() => {
    if (view === "coldchain") void loadColdChain();
  }, [view, loadColdChain]);

  const handleSubmitNode = async (payload: {
    nodeType: PharmacyStorageNodeType;
    code: string;
    name: string;
    isRefrigerated: boolean;
    minCelsius?: number | null;
    maxCelsius?: number | null;
    notes?: string;
  }) => {
    setSubmitting(true);
    try {
      if (dialogEditing) {
        const updated = await pharmacyService.updateStorageLocation(
          dialogEditing.id,
          {
            code: payload.code,
            name: payload.name,
            isRefrigerated: payload.isRefrigerated,
            // Enumerated rather than spread, so anything added to the form has
            // to be added here too or it is silently dropped on save.
            minCelsius: payload.minCelsius ?? null,
            maxCelsius: payload.maxCelsius ?? null,
            notes: payload.notes ?? null,
          },
        );
        toast.success(`${updated.fullCode} saved`);
      } else {
        const created = await pharmacyService.createStorageLocation({
          branchId,
          parentId: dialogParent?.id ?? null,
          ...payload,
        });
        toast.success(`${created.fullCode} added`);
      }
      setDialogOpen(false);
      setDialogEditing(null);
      setDialogParent(null);
      await loadNodes();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save the storage location",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (node: PharmacyStorageLocation) => {
    if (node.isActive) {
      const confirmed = await confirmAction({
        title: `Retire ${node.fullCode}?`,
        description:
          "Its history and its printed labels stay readable — nothing new can be placed there.",
        confirmLabel: "Retire",
        destructive: false,
      });
      if (!confirmed) return;
    }

    setBusyId(node.id);
    try {
      await pharmacyService.updateStorageLocation(node.id, {
        isActive: !node.isActive,
      });
      toast.success(
        node.isActive ? `${node.fullCode} retired` : `${node.fullCode} restored`,
      );
      await loadNodes();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to update the shelf",
      );
    } finally {
      setBusyId(null);
    }
  };

  const handlePrintLabels = () => {
    // Retired shelves are excluded: a label is an instruction to put something
    // there, and nothing new should go on a retired shelf.
    const labels: ShelfLabel[] = nodes
      .filter((node) => node.isActive)
      .map((node) => ({
        fullCode: node.fullCode,
        name: node.name,
        nodeType: node.nodeType,
        isRefrigerated: node.isRefrigerated,
      }));

    if (labels.length === 0) {
      toast.error("There are no shelves to label yet");
      return;
    }

    try {
      openPrintWindow(
        buildShelfLabelSheetHtml(labels, labelPreset),
        "shelf labels",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to open the print view",
      );
    }
  };

  const handlePrintSheet = () => {
    if (sheet.rows.length === 0) {
      toast.error("Nothing expires in this window");
      return;
    }
    try {
      openPrintWindow(
        buildPickingSheetHtml(sheet, { branchName }),
        "picking sheet",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to open the print view",
      );
    }
  };

  const columns = useMemo(
    () =>
      createStorageColumns({
        onAddChild: (parent) => {
          setDialogParent(parent);
          setDialogEditing(null);
          setDialogOpen(true);
        },
        onEdit: (node) => {
          setDialogEditing(node);
          setDialogParent(
            nodes.find((entry) => entry.id === node.parentId) ?? null,
          );
          setDialogOpen(true);
        },
        onToggleActive: handleToggleActive,
        canEdit,
        busyId,
      }),
    // handleToggleActive closes over loadNodes, which is a stable callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canEdit, busyId, nodes, loadNodes],
  );

  const layoutFilterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <Select value={branchId} onValueChange={setBranchId}>
        <SelectTrigger className="w-full md:w-[220px] h-9 text-sm">
          <SelectValue placeholder="Branch" />
        </SelectTrigger>
        <SelectContent>
          {branches.map((branch) => (
            <SelectItem key={branch.id} value={branch.id}>
              {branch.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={includeInactive ? "all" : "active"}
        onValueChange={(value) => setIncludeInactive(value === "all")}
      >
        <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
          <SelectValue placeholder="Shelves" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="active">In use</SelectItem>
          <SelectItem value="all">Including retired</SelectItem>
        </SelectContent>
      </Select>
      <Select
        value={labelPreset}
        onValueChange={(value) => setLabelPreset(value as LabelSheetPresetId)}
      >
        <SelectTrigger className="w-full md:w-[260px] h-9 text-sm">
          <SelectValue placeholder="Label stock" />
        </SelectTrigger>
        <SelectContent>
          {LABEL_SHEET_PRESETS.map((preset) => (
            <SelectItem key={preset.id} value={preset.id}>
              {preset.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );

  const pickingFilterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <Select value={withinDays} onValueChange={setWithinDays}>
        <SelectTrigger className="w-full md:w-[200px] h-9 text-sm">
          <SelectValue placeholder="Window" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="30">Expiring in 30 days</SelectItem>
          <SelectItem value="60">Expiring in 60 days</SelectItem>
          <SelectItem value="90">Expiring in 90 days</SelectItem>
          <SelectItem value="180">Expiring in 180 days</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="Storage & Picking"
        breadcrumbs={[
          { label: "Pharmacy", onClick: () => navigateTo("/pharmacy/medicines") },
          { label: "Storage & Picking" },
        ]}
        layout="breadcrumb-left"
        filterPanel={
          view === "layout"
            ? layoutFilterPanel
            : view === "picking"
              ? pickingFilterPanel
              : undefined
        }
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex overflow-hidden rounded-md border border-gray-200 dark:border-zinc-700 w-fit">
            {(
              [
                ["layout", "Layout"],
                ["picking", "Picking sheet"],
                ["coldchain", "Cold chain"],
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

          <div className="flex-1" />

          {view === "coldchain" ? null : view === "layout" ? (
            <>
              {canEdit ? (
                <button
                  type="button"
                  disabled={!branchId}
                  onClick={() => {
                    setDialogParent(null);
                    setDialogEditing(null);
                    setDialogOpen(true);
                  }}
                  className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white disabled:opacity-50"
                >
                  Add room
                </button>
              ) : null}
              <button
                type="button"
                onClick={handlePrintLabels}
                className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 inline-flex items-center gap-1.5"
              >
                <Tag className="w-3.5 h-3.5" />
                Print shelf labels
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handlePrintSheet}
              className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 inline-flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              Print picking sheet
            </button>
          )}
        </div>

        {view === "coldchain" ? (
          <ColdChainRegister
            locations={nodes}
            gaps={gaps}
            readings={readings}
            breachCount={breachCount}
            loading={coldLoading}
            canRecord={canEdit}
            onRecorded={loadColdChain}
            onOpenLayout={() => setView("layout")}
          />
        ) : view === "layout" ? (
          <>
            {dialogOpen ? (
              <StorageNodeDialog
                key={dialogEditing?.id ?? dialogParent?.id ?? "root"}
                parent={dialogParent}
                editing={dialogEditing}
                branchName={branchName}
                onCancel={() => {
                  setDialogOpen(false);
                  setDialogEditing(null);
                  setDialogParent(null);
                }}
                onSubmit={handleSubmitNode}
                submitting={submitting}
              />
            ) : null}

            <DataTable
              columns={columns}
              data={treeRows}
              loading={isLoading}
              mobileCard={(row) => <StorageMobileCard row={row} />}
              emptyState={<StorageEmptyState canEdit={canEdit} />}
            />
          </>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <StatCard label="Lines" value={sheet.totals.lineCount} />
              <StatCard label="Units at risk" value={sheet.totals.stockQty} />
              <StatCard
                label="Value at cost"
                value={formatInr(sheet.totals.stockValue)}
              />
              <StatCard
                label="Not on the route"
                value={sheet.totals.unplaced}
                subValue="no shelf recorded"
                color={sheet.totals.unplaced > 0 ? "#f59e0b" : undefined}
              />
            </div>

            {sheetLoading ? (
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Building the sheet…
              </p>
            ) : (
              <PickingSheetPreview
                groups={sheetGroups}
                withinDays={sheet.withinDays}
              />
            )}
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
