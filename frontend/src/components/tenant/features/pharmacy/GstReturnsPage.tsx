"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  formatInr,
  GstDocumentSeriesTable,
  GstHsnTable,
  Gstr1B2bTable,
  Gstr1B2csTable,
  Gstr1CdnTable,
  Gstr3bPanel,
  GstSectionEmptyState,
  PurchaseRegisterTable,
} from "@/components/tenant/features/pharmacy/pharmacy-gst-ui";
import { useAuth } from "@/contexts/AuthContext";
import {
  pharmacyService,
  PharmacyExportLogEntry,
  PharmacyGstr1,
  PharmacyGstr3b,
  PharmacyPurchaseRegister,
} from "@/services/pharmacy.service";
import { toast } from "sonner";

type ReturnView = "gstr1" | "gstr3b" | "purchases" | "tally";

/** First and last day of the month a date falls in, as ISO dates. */
const monthBounds = (reference: Date) => {
  const from = new Date(reference.getFullYear(), reference.getMonth(), 1);
  const to = new Date(reference.getFullYear(), reference.getMonth() + 1, 0);
  const iso = (value: Date) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(
      value.getDate(),
    ).padStart(2, "0")}`;
  return { from: iso(from), to: iso(to) };
};

export function GstReturnsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { permissionSlugs, permissionsLoading } = useAuth();
  // The hand-over log (GET pharmacy/exports) is served to stock or
  // accounting:read.
  const canViewExportLog =
    !permissionsLoading &&
    (hasPermissionSlug(permissionSlugs, "tenant:pharmacy.inventory:stock") ||
      hasPermissionSlug(permissionSlugs, "tenant:pharmacy.accounting:read"));
  // The Tally file is the pharmacy's books (purchase values, write-offs at
  // cost), so the API serves it only to accounting:read or costs:read. The
  // stock permission that opens this page is not enough, and offering the
  // button to a role that then gets a 403 reads as a broken export.
  const canExportTally =
    !permissionsLoading &&
    (hasPermissionSlug(permissionSlugs, "tenant:pharmacy.accounting:read") ||
      hasPermissionSlug(permissionSlugs, "tenant:pharmacy.costs:read"));

  // A return is filed for a period, so the page opens on the current month
  // rather than on nothing — the commonest thing an accountant wants is the
  // month they are standing in.
  const initialPeriod = useMemo(() => monthBounds(new Date()), []);
  const [dateFrom, setDateFrom] = useState(initialPeriod.from);
  const [dateTo, setDateTo] = useState(initialPeriod.to);
  const [view, setView] = useState<ReturnView>("gstr1");

  const [gstr1, setGstr1] = useState<PharmacyGstr1 | null>(null);
  const [gstr3b, setGstr3b] = useState<PharmacyGstr3b | null>(null);
  const [purchases, setPurchases] = useState<PharmacyPurchaseRegister | null>(
    null,
  );
  const [isLoading, setIsLoading] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  /**
   * Which periods have already gone to the accountant.
   *
   * Kept on this screen rather than a report of its own because it answers a
   * question you only ever ask while standing at the export button.
   */
  const [exportLog, setExportLog] = useState<PharmacyExportLogEntry[]>([]);

  const periodValid = Boolean(dateFrom && dateTo && dateFrom <= dateTo);

  const load = useCallback(async () => {
    if (!periodValid) return;
    setIsLoading(true);
    try {
      // The three reports have to agree with each other, so they are fetched
      // for the same period together rather than lazily per tab — switching
      // views must never show two different periods side by side.
      const [one, threeB, register] = await Promise.all([
        pharmacyService.buildGstr1({ dateFrom, dateTo }),
        pharmacyService.buildGstr3b({ dateFrom, dateTo }),
        pharmacyService.buildPurchaseRegister({ dateFrom, dateTo }),
      ]);
      setGstr1(one);
      setGstr3b(threeB);
      setPurchases(register);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to build returns",
      );
      setGstr1(null);
      setGstr3b(null);
      setPurchases(null);
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo, periodValid]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!canViewExportLog) return;
    let active = true;
    void (async () => {
      try {
        const rows = await pharmacyService.listExportBatches({
          kind: "tally",
          limit: 20,
        });
        if (active) setExportLog(rows);
      } catch {
        // A missing log must not stop somebody exporting.
        if (active) setExportLog([]);
      }
    })();
    return () => {
      active = false;
    };
  }, [canViewExportLog]);

  /**
   * Tally wants a file, so the export is handed over as a download rather than
   * shown. The filename carries the period, because an accountant importing
   * three months of exports needs to tell them apart.
   *
   * §9 asks for CSV/Excel as a secondary format. Both come from the same call
   * and the same vouchers — generating them separately is exactly how a file
   * and a screen come to disagree about a month that has already been booked.
   *
   * Downloading also *records* the hand-over. The export is deterministic so
   * re-running it is harmless, but "harmless to re-run" is not "already done",
   * and nobody could previously answer whether August had gone to the
   * accountant.
   */
  const handleTallyExport = async (format: "xml" | "csv") => {
    if (!canExportTally) {
      toast.error("You do not have permission to export accounting data");
      return;
    }
    if (!periodValid) {
      toast.error("Choose a valid period first");
      return;
    }

    setIsExporting(true);
    try {
      const result = await pharmacyService.exportTallyVouchers({
        dateFrom,
        dateTo,
      });
      if (result.voucherCount === 0) {
        toast.error("Nothing to export in this period");
        return;
      }

      const content = format === "csv" ? result.csv : result.xml;
      const blob = new Blob([content], {
        type: format === "csv" ? "text/csv;charset=utf-8;" : "application/xml",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `tally-${dateFrom}-to-${dateTo}.${format}`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      // Recorded after the file is actually in the user's hands, never before:
      // a log entry for a download that failed is worse than no log at all.
      try {
        const record = await pharmacyService.recordExportBatch({
          kind: "tally",
          format,
          dateFrom,
          dateTo,
          voucherCount: result.voucherCount,
          content,
        });
        setExportLog((current) => [record.log, ...current].slice(0, 20));
        if (record.contentChangedSinceLastExport) {
          toast.warning(
            "This period was exported before and the file has changed since. Vouchers already in Tally no longer match.",
            { duration: 10000 },
          );
        } else if (record.previouslyExported) {
          toast.info("This period had already been exported once.");
        }
      } catch {
        // The accountant has the file; failing to log it must not read as a
        // failed export.
      }

      toast.success(
        `${result.voucherCount} voucher${
          result.voucherCount === 1 ? "" : "s"
        } exported as ${format.toUpperCase()}`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to export to Tally",
      );
    } finally {
      setIsExporting(false);
    }
  };

  const setMonthOffset = (offset: number) => {
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth() + offset, 1);
    const bounds = monthBounds(target);
    setDateFrom(bounds.from);
    setDateTo(bounds.to);
  };

  const filterPanel = (
    <div className="flex flex-col md:flex-row gap-3">
      <div className="flex items-center gap-2">
        <Input
          type="date"
          value={dateFrom}
          onChange={(event) => setDateFrom(event.target.value)}
          className="h-9 text-sm w-[150px]"
        />
        <span className="text-xs text-gray-400 dark:text-zinc-500">to</span>
        <Input
          type="date"
          value={dateTo}
          onChange={(event) => setDateTo(event.target.value)}
          className="h-9 text-sm w-[150px]"
        />
      </div>
      <Select
        value="custom"
        onValueChange={(value) => {
          if (value === "this-month") setMonthOffset(0);
          if (value === "last-month") setMonthOffset(-1);
        }}
      >
        <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
          <SelectValue placeholder="Quick period" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="this-month">This month</SelectItem>
          <SelectItem value="last-month">Last month</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );

  return (
    <>
      <PageHeader
        title="GST & Tally"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "GST & Tally" },
        ]}
        actions={
          canExportTally
            ? [
                {
                  label: isExporting ? "Exporting..." : "Export to Tally",
                  icon: Download,
                  onClick: () => void handleTallyExport("xml"),
                  variant: "outline",
                },
              ]
            : []
        }
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        {!periodValid ? (
          <div className="px-4 py-3 rounded-lg border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-900/20">
            <p className="text-xs text-amber-700 dark:text-amber-300">
              The period must start on or before it ends.
            </p>
          </div>
        ) : null}

        <div className="flex flex-wrap overflow-hidden rounded-md border border-gray-200 dark:border-zinc-700 w-fit">
          {(
            [
              ["gstr1", "GSTR-1"],
              ["gstr3b", "GSTR-3B"],
              ["purchases", "Purchase register"],
              ["tally", "Tally"],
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

        {isLoading ? (
          <p className="text-sm text-gray-400 dark:text-zinc-500 py-8 text-center">
            Building returns for {dateFrom} to {dateTo}&hellip;
          </p>
        ) : view === "gstr1" ? (
          gstr1 ? (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <StatCard label="Invoices" value={gstr1.counts.invoices} />
                <StatCard
                  label="Credit notes"
                  value={gstr1.counts.creditNotes}
                />
                <StatCard label="B2B buyers" value={gstr1.b2b.length} />
                <StatCard label="HSN rows" value={gstr1.hsn.length} />
              </div>
              <Gstr1B2bTable rows={gstr1.b2b} />
              <Gstr1B2csTable rows={gstr1.b2cs} />
              <Gstr1CdnTable
                title="Credit / debit notes — registered (CDNR)"
                rows={gstr1.cdnr}
              />
              <Gstr1CdnTable
                title="Credit / debit notes — unregistered (CDNUR)"
                rows={gstr1.cdnur}
              />
              <GstHsnTable rows={gstr1.hsn} />
              <GstDocumentSeriesTable rows={gstr1.documents} />
            </div>
          ) : (
            <GstSectionEmptyState label="GSTR-1" />
          )
        ) : view === "gstr3b" ? (
          gstr3b ? (
            <Gstr3bPanel summary={gstr3b} />
          ) : (
            <GstSectionEmptyState label="GSTR-3B" />
          )
        ) : view === "purchases" ? (
          purchases ? (
            <PurchaseRegisterTable register={purchases} />
          ) : (
            <GstSectionEmptyState label="the purchase register" />
          )
        ) : (
          <div className="space-y-3 max-w-2xl">
            <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                Tally voucher export
              </p>
              <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
                Sales, credit notes, purchases and write-off journals for{" "}
                {dateFrom} to {dateTo}, as a Tally Prime XML file. An unbalanced
                voucher is refused rather than exported, because Tally rejects
                the whole file rather than the offending entry. Re-exporting the
                same period produces a byte-identical file, so a repeat import
                cannot be told apart from the first.
              </p>
              {canExportTally ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleTallyExport("xml")}
                    disabled={isExporting || !canExportTally || !periodValid}
                    className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
                  >
                    {isExporting ? "Exporting…" : "Download XML"}
                  </button>
                  {/* §9's secondary format. Same vouchers, one row per ledger
                      line — which is what Tally's day-book import expects and
                      also what opens sensibly in Excel, so an accountant who
                      cannot get XML in can still see and total the entries. */}
                  <button
                    type="button"
                    onClick={() => void handleTallyExport("csv")}
                    disabled={isExporting || !canExportTally || !periodValid}
                    className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-700 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                  >
                    Download CSV / Excel
                  </button>
                </div>
              ) : null}
            </div>

            {/* Which periods have already been handed over. The export is
                deterministic so re-running it is harmless — but harmless to
                re-run is not the same as already done, and both mistakes cost
                money: exporting twice duplicates vouchers in Tally, never
                exporting leaves a month unbooked until year end. */}
            <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800">
              <p
                className="text-sm text-gray-900 dark:text-white"
                style={{ fontWeight: 500 }}
              >
                Already handed over
              </p>
              {exportLog.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                  No period has been exported yet.
                </p>
              ) : (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr>
                        <th className="px-2 py-1.5 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                          Period
                        </th>
                        <th className="px-2 py-1.5 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                          Format
                        </th>
                        <th className="px-2 py-1.5 text-right text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                          Vouchers
                        </th>
                        <th className="px-2 py-1.5 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                          Exported
                        </th>
                        <th className="px-2 py-1.5 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                          Fingerprint
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {exportLog.map((entry) => (
                        <tr
                          key={entry.id}
                          className="border-t border-gray-100 dark:border-zinc-800"
                        >
                          <td className="px-2 py-1.5 text-xs text-gray-900 dark:text-zinc-100 whitespace-nowrap">
                            {entry.dateFrom} &rarr; {entry.dateTo}
                          </td>
                          <td className="px-2 py-1.5 text-xs text-gray-500 dark:text-zinc-400 uppercase">
                            {entry.format}
                          </td>
                          <td className="px-2 py-1.5 text-xs text-gray-900 dark:text-zinc-100 text-right tabular-nums">
                            {entry.voucherCount}
                          </td>
                          <td className="px-2 py-1.5 text-xs text-gray-500 dark:text-zinc-400 whitespace-nowrap">
                            {new Date(entry.createdAt).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                            {entry.exportedByName
                              ? ` · ${entry.exportedByName}`
                              : ""}
                          </td>
                          {/* Eight characters is enough to tell two exports
                              of the same period apart, which is the only
                              question this column has to answer. */}
                          <td
                            className="px-2 py-1.5 text-[0.625rem] font-mono text-gray-400 dark:text-zinc-500"
                            title={entry.contentHash}
                          >
                            {entry.contentHash.slice(0, 8)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            {gstr3b ? (
              <p className="text-xs text-gray-400 dark:text-zinc-500">
                Output tax for this period is{" "}
                {formatInr(
                  gstr3b.outwardTaxable.igst +
                    gstr3b.outwardTaxable.cgst +
                    gstr3b.outwardTaxable.sgst +
                    gstr3b.outwardTaxable.cess,
                )}
                . The export should reconcile to it.
              </p>
            ) : null}
          </div>
        )}
      </div>
    </>
  );
}

function StatCard({
  label,
  value,
}: {
  label: string;
  value: string | number;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-lg text-gray-900 dark:text-white"
        style={{ fontWeight: 600 }}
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
