"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, ClipboardList, Plus } from "lucide-react";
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
import { useBarcodeScanner } from "@/components/tenant/features/pharmacy/use-barcode-scanner";
import {
  pharmacyService,
  PHARMACY_VARIANCE_REASON_CODES,
  type PharmacyStockTake,
  type PharmacyStockTakeLine,
  type PharmacyStockTakeStatus,
} from "@/services/pharmacy.service";

/**
 * §3.4's physical stock-take, which had a complete backend and no way in.
 *
 * The count sheet is the whole feature: a pharmacist walks a rack, types what
 * is actually on it, and the variance falls out. Two rules the screen has to
 * carry rather than hide:
 *
 *  - **A blank count is not a zero.** A line nobody reached yet and a line
 *    counted as empty look identical if the input defaults to 0, and posting
 *    that would write off stock that is sitting on the shelf. Untouched lines
 *    stay untouched.
 *  - **Nothing moves until it is approved.** Counting and posting are separate
 *    acts by separate people, which is the point of the approval gate.
 */

const formatINR = (value: number) =>
  `₹${Number(value ?? 0).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const statusTone: Record<PharmacyStockTakeStatus, string> = {
  Counting: "bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400",
  Submitted:
    "bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400",
  Approved:
    "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400",
  Cancelled: "bg-gray-100 text-gray-600 dark:bg-zinc-800 dark:text-zinc-400",
};

/** What the pharmacist has typed but not yet sent, keyed by line id. */
type CountDraft = Record<
  string,
  { countedQty: string; reasonCode: string; notes: string }
>;

export function StockTakePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  const canCount =
    !permissionsLoading &&
    hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock");

  /**
   * The line a scan just landed on, so the operator can see where they are.
   *
   * Cleared on a timer rather than on the next scan: walking a shelf, the gap
   * between two scans is long enough that a highlight left standing looks
   * like the current line when it is actually the last one.
   */
  const [scannedLineId, setScannedLineId] = useState<string | null>(null);

  const [takes, setTakes] = useState<PharmacyStockTake[]>([]);
  const [statusFilter, setStatusFilter] = useState<
    PharmacyStockTakeStatus | "all"
  >("all");
  const [isLoading, setIsLoading] = useState(false);
  const [openTake, setOpenTake] = useState<PharmacyStockTake | null>(null);
  const [draft, setDraft] = useState<CountDraft>({});
  const [isSaving, setIsSaving] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [showStart, setShowStart] = useState(false);
  const [rackFilter, setRackFilter] = useState("");
  const [startNotes, setStartNotes] = useState("");

  const loadTakes = useCallback(async () => {
    setIsLoading(true);
    try {
      setTakes(
        await pharmacyService.listStockTakes(
          statusFilter === "all" ? undefined : statusFilter,
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load stock takes",
      );
    } finally {
      setIsLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadTakes();
  }, [loadTakes]);

  /**
   * §3, §14.3: a scanner on the count sheet.
   *
   * This is the exact situation a scanner exists for — somebody walking a
   * shelf with a gun in one hand — and it was keyboard-only. A scan finds the
   * line by batch number or medicine code and steps its count up by one,
   * which is what counting actually is: the operator points at each pack.
   *
   * Deliberately increments rather than jumping focus to the field. Focus
   * jumping means the next scan lands in a text box and gets typed into it,
   * and on a shelf of forty packs that is forty corrections.
   */
  useBarcodeScanner(
    (code) => {
      const lines = openTake?.lines ?? [];
      const needle = code.trim().toLowerCase();
      // Batch number first, then the medicine name. A count sheet is per
      // batch, so a barcode that only identifies the item is ambiguous where
      // two batches of it are on the same shelf — matched, but only when
      // exactly one line could be meant.
      const byBatch = lines.filter(
        (row) => (row.batchNo ?? "").toLowerCase() === needle,
      );
      const byName = lines.filter(
        (row) => (row.medicineName ?? "").toLowerCase() === needle,
      );
      const candidates = byBatch.length ? byBatch : byName;
      if (candidates.length > 1) {
        toast.error(
          `${code} matches ${candidates.length} batches on this sheet — count those by hand`,
        );
        return;
      }
      const line = candidates[0];

      if (!line) {
        // Named rather than ignored: a scan that matches nothing on this
        // sheet usually means stock that should not be on this shelf, which
        // is a finding rather than a mis-scan.
        toast.error(`${code} is not on this count sheet`);
        return;
      }

      setDraft((current) => {
        const entry = current[line.id] ?? {
          countedQty: "",
          reasonCode: "",
          notes: "",
        };
        const next = (Number(entry.countedQty || "0") || 0) + 1;
        return {
          ...current,
          [line.id]: { ...entry, countedQty: String(next) },
        };
      });
      setScannedLineId(line.id);
      window.setTimeout(() => setScannedLineId(null), 1200);
    },
    { enabled: Boolean(openTake) && canCount },
  );

  const openCountSheet = async (take: PharmacyStockTake) => {
    try {
      const full = await pharmacyService.getStockTake(take.id);
      setOpenTake(full);
      // Seeded from what is already recorded, so reopening a half-counted
      // sheet shows the counts rather than losing them.
      setDraft(
        Object.fromEntries(
          (full.lines ?? []).map((line) => [
            line.id,
            {
              countedQty:
                line.countedQty === null ? "" : String(line.countedQty),
              reasonCode: line.reasonCode ?? "",
              notes: line.notes ?? "",
            },
          ]),
        ),
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to open the count sheet",
      );
    }
  };

  const handleStart = async () => {
    setIsStarting(true);
    try {
      const created = await pharmacyService.createStockTake({
        rackFilter: rackFilter.trim() || undefined,
        notes: startNotes.trim() || undefined,
      });
      toast.success(`${created.code} started`);
      setShowStart(false);
      setRackFilter("");
      setStartNotes("");
      await loadTakes();
      await openCountSheet(created);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to start a stock take",
      );
    } finally {
      setIsStarting(false);
    }
  };

  /**
   * Send the counts.
   *
   * Only lines that were actually typed into are sent — an untouched line is
   * not a count of zero, and treating it as one would write off stock that is
   * on the shelf.
   */
  const saveCounts = async (submit: boolean) => {
    if (!openTake) return;

    const lines = Object.entries(draft)
      .filter(([, value]) => value.countedQty.trim() !== "")
      .map(([lineId, value]) => ({
        lineId,
        countedQty: Number(value.countedQty),
        reasonCode: value.reasonCode || undefined,
        notes: value.notes.trim() || undefined,
      }))
      .filter((line) => Number.isFinite(line.countedQty));

    if (lines.length === 0) {
      toast.error("Nothing counted yet");
      return;
    }

    setIsSaving(true);
    try {
      const updated = await pharmacyService.updateStockTakeCounts(openTake.id, {
        lines,
        submit,
      });
      toast.success(
        submit
          ? `${updated.code} submitted for approval`
          : `${lines.length} count${lines.length === 1 ? "" : "s"} saved`,
      );
      if (submit) {
        setOpenTake(null);
      } else {
        setOpenTake(updated);
      }
      await loadTakes();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to save the counts",
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleApprove = async (take: PharmacyStockTake) => {
    try {
      const updated = await pharmacyService.approveStockTake(take.id);
      toast.success(`${updated.code} approved — stock adjusted`);
      setOpenTake(null);
      await loadTakes();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to approve",
      );
    }
  };

  const counting = useMemo(
    () => takes.filter((take) => take.status === "Counting").length,
    [takes],
  );
  const awaitingApproval = useMemo(
    () => takes.filter((take) => take.status === "Submitted").length,
    [takes],
  );

  const columns = useMemo<ColumnDef<PharmacyStockTake>[]>(
    () => [
      {
        accessorKey: "code",
        header: "Reference",
        cell: ({ row }) => (
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.code}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.rackFilter
                ? `Rack ${row.original.rackFilter}`
                : "Whole location"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "startedAt",
        header: "Started",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-300">
            {new Date(row.original.startedAt).toLocaleDateString("en-IN")}
          </span>
        ),
      },
      {
        accessorKey: "varianceValue",
        header: "Variance",
        cell: ({ row }) => {
          const value = Number(row.original.varianceValue ?? 0);
          return (
            <span
              className="text-sm"
              style={{
                color:
                  value < 0 ? "#b91c1c" : value > 0 ? "#047857" : undefined,
              }}
            >
              {value === 0 ? "—" : formatINR(value)}
            </span>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge className={statusTone[row.original.status]}>
            {row.original.status}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <div className="flex justify-end gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => void openCountSheet(row.original)}
            >
              {row.original.status === "Counting" && canCount ? "Count" : "View"}
            </Button>
            {canCount && row.original.status === "Submitted" ? (
              <Button
                size="sm"
                className="h-8 text-xs"
                onClick={() => void handleApprove(row.original)}
              >
                Approve
              </Button>
            ) : null}
          </div>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canCount],
  );

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <Select
        value={statusFilter}
        onValueChange={(value) =>
          setStatusFilter(value as PharmacyStockTakeStatus | "all")
        }
      >
        <SelectTrigger className="w-full md:w-[200px] h-9 text-sm">
          <SelectValue placeholder="Status" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All Statuses</SelectItem>
          <SelectItem value="Counting">Counting</SelectItem>
          <SelectItem value="Submitted">Submitted</SelectItem>
          <SelectItem value="Approved">Approved</SelectItem>
          <SelectItem value="Cancelled">Cancelled</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  const lines = openTake?.lines ?? [];
  const countedLines = lines.filter(
    (line) => (draft[line.id]?.countedQty ?? "") !== "",
  ).length;

  return (
    <>
      <PageHeader
        title="Stock Take"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Stock Take" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={
          canCount
            ? [
                {
                  label: "Start Count",
                  icon: Plus,
                  onClick: () => setShowStart(true),
                  variant: "primary",
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Stock takes" value={takes.length} />
          <StatCard label="Counting now" value={counting} />
          <StatCard
            label="Awaiting approval"
            value={awaitingApproval}
            color={awaitingApproval > 0 ? "#f59e0b" : undefined}
          />
        </div>

        <DataTable
          columns={columns}
          data={takes}
          loading={isLoading}
          emptyState={
            <div className="py-10 text-center">
              <ClipboardList className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">
                No stock takes yet.
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                Start one for a rack and the count sheet is built from what the
                system thinks is on it.
              </p>
            </div>
          }
        />
      </div>

      <Dialog open={showStart} onOpenChange={setShowStart}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Start a stock take</DialogTitle>
            <DialogDescription>
              The sheet is built from current batch balances. Leave the rack
              blank to count the whole location.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="mb-2 block text-xs font-medium">
                Rack filter
              </Label>
              <Input
                value={rackFilter}
                onChange={(event) => setRackFilter(event.target.value)}
                placeholder="DW1-R3"
                disabled={isStarting}
              />
            </div>
            <div>
              <Label className="mb-2 block text-xs font-medium">Notes</Label>
              <Input
                value={startNotes}
                onChange={(event) => setStartNotes(event.target.value)}
                placeholder="Monthly count"
                disabled={isStarting}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => setShowStart(false)}
                disabled={isStarting}
              >
                Cancel
              </Button>
              <Button onClick={() => void handleStart()} disabled={isStarting}>
                {isStarting ? "Starting..." : "Start"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(openTake)}
        onOpenChange={(open) => !open && setOpenTake(null)}
      >
        <DialogContent className="sm:max-w-4xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {openTake?.code} &mdash; count sheet
            </DialogTitle>
            <DialogDescription>
              {countedLines} of {lines.length} line
              {lines.length === 1 ? "" : "s"} counted. A line left blank is not
              counted as zero &mdash; it is simply not counted yet.
            </DialogDescription>
          </DialogHeader>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-gray-200 dark:border-zinc-800">
                  <th className="text-left py-2 pr-3 text-xs font-medium text-gray-500 dark:text-zinc-400">
                    Item / batch
                  </th>
                  <th className="text-left py-2 px-3 text-xs font-medium text-gray-500 dark:text-zinc-400">
                    Rack
                  </th>
                  <th className="text-right py-2 px-3 text-xs font-medium text-gray-500 dark:text-zinc-400">
                    System
                  </th>
                  <th className="text-right py-2 px-3 text-xs font-medium text-gray-500 dark:text-zinc-400">
                    Counted
                  </th>
                  <th className="text-right py-2 px-3 text-xs font-medium text-gray-500 dark:text-zinc-400">
                    Variance
                  </th>
                  <th className="text-left py-2 pl-3 text-xs font-medium text-gray-500 dark:text-zinc-400">
                    Reason
                  </th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <CountRow
                    key={line.id}
                    line={line}
                    value={
                      draft[line.id] ?? {
                        countedQty: "",
                        reasonCode: "",
                        notes: "",
                      }
                    }
                    readOnly={openTake?.status !== "Counting" || !canCount}
                    onChange={(next) =>
                      setDraft((current) => ({ ...current, [line.id]: next }))
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>

          {canCount && openTake?.status === "Counting" ? (
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => void saveCounts(false)}
                disabled={isSaving}
              >
                Save progress
              </Button>
              <Button
                onClick={() => void saveCounts(true)}
                disabled={isSaving}
              >
                <CheckCircle2 className="w-4 h-4 mr-1.5" />
                Submit for approval
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

function CountRow({
  line,
  value,
  readOnly,
  onChange,
}: {
  line: PharmacyStockTakeLine;
  value: { countedQty: string; reasonCode: string; notes: string };
  readOnly: boolean;
  onChange: (next: {
    countedQty: string;
    reasonCode: string;
    notes: string;
  }) => void;
}) {
  const counted = value.countedQty.trim();
  const variance =
    counted === "" ? null : Number(counted) - Number(line.systemQty ?? 0);

  return (
    <tr className="border-b border-gray-100 dark:border-zinc-900">
      <td className="py-2 pr-3">
        <p className="text-sm text-gray-900 dark:text-white">
          {line.medicineName}
        </p>
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {line.batchNo}
        </p>
      </td>
      <td className="py-2 px-3 text-xs text-gray-500 dark:text-zinc-400">
        {line.rackLocation ?? "—"}
      </td>
      <td className="py-2 px-3 text-right text-sm text-gray-600 dark:text-zinc-300">
        {line.systemQty}
      </td>
      <td className="py-2 px-3 text-right">
        <Input
          type="number"
          className="h-8 w-24 text-right text-sm ml-auto"
          value={value.countedQty}
          placeholder="—"
          disabled={readOnly}
          onChange={(event) =>
            onChange({ ...value, countedQty: event.target.value })
          }
        />
      </td>
      <td className="py-2 px-3 text-right text-sm">
        {variance === null ? (
          <span className="text-gray-400 dark:text-zinc-600">—</span>
        ) : (
          <span
            style={{
              color:
                variance < 0 ? "#b91c1c" : variance > 0 ? "#047857" : undefined,
            }}
          >
            {variance > 0 ? `+${variance}` : variance}
          </span>
        )}
      </td>
      <td className="py-2 pl-3">
        <Select
          value={value.reasonCode || "none"}
          onValueChange={(next) =>
            onChange({ ...value, reasonCode: next === "none" ? "" : next })
          }
          disabled={readOnly || variance === null || variance === 0}
        >
          <SelectTrigger className="h-8 w-[150px] text-xs">
            <SelectValue placeholder="Reason" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="none">No reason</SelectItem>
            {PHARMACY_VARIANCE_REASON_CODES.map((reason) => (
              <SelectItem key={reason} value={reason}>
                {reason}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </td>
    </tr>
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
