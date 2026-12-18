"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FileText, Search, Send, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import type { ColumnDef } from "@tanstack/react-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";
import {
  pharmacyService,
  type PharmacyH1Entry,
  type PharmacyRecallNotifyResult,
  type PharmacyRecallTrace,
} from "@/services/pharmacy.service";

/**
 * §12's two compliance surfaces, both of which had data and no screen.
 *
 * The H1 register is what an inspector asks for, and it exists whether anybody
 * looks at it or not — the statutory row is written at the point of sale. This
 * is the way to read it back, filtered by date, and to hand it over.
 *
 * The recall trace answers a different question, urgently: a manufacturer has
 * pulled a batch, who got it? A sales-only answer would be wrong, because a
 * therapy room can consume a vial on a patient who was never billed for that
 * item directly — so internal consumption is listed alongside, not folded in.
 */

type Tab = "h1" | "recall";

const monthStart = () => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), 1)
    .toISOString()
    .slice(0, 10);
};

const today = () => new Date().toISOString().slice(0, 10);

function toCsv(rows: PharmacyH1Entry[]): string {
  const header = [
    "Serial",
    "Date",
    "Invoice",
    "Patient",
    "Mobile",
    "Prescriber",
    "Reg No",
    "Medicine",
    "Schedule",
    "Batch",
    "Expiry",
    "Qty",
    "Dispensed by",
  ];
  const escape = (value: unknown) => {
    const text = value === null || value === undefined ? "" : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = rows.map((row) =>
    [
      row.serialNo,
      row.entryDate,
      row.invoiceNumber ?? row.saleCode ?? "",
      row.patientName,
      row.patientMobile ?? "",
      row.prescriberName ?? "",
      row.prescriberRegistrationNo ?? "",
      row.medicineName,
      row.schedule,
      row.batchNo ?? "",
      row.expiryDate ?? "",
      row.quantity,
      row.dispensedByName ?? "",
    ]
      .map(escape)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}

export function CompliancePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canNotifyRecall = can("pharmacy.inventory", "expiry") || can("pharmacy.dispensing", "issue");
  const { openPatientDetail } = usePatientDetailModal();

  const [tab, setTab] = useState<Tab>("h1");
  const [dateFrom, setDateFrom] = useState(monthStart);
  const [dateTo, setDateTo] = useState(today);
  const [entries, setEntries] = useState<PharmacyH1Entry[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  const [batchNo, setBatchNo] = useState("");
  const [trace, setTrace] = useState<PharmacyRecallTrace | null>(null);
  const [isTracing, setIsTracing] = useState(false);
  const [isNotifying, setIsNotifying] = useState(false);
  const [notifyResult, setNotifyResult] =
    useState<PharmacyRecallNotifyResult | null>(null);

  const loadRegister = useCallback(async () => {
    setIsLoading(true);
    try {
      setEntries(await pharmacyService.listH1Register({ dateFrom, dateTo }));
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to load the H1 register",
      );
    } finally {
      setIsLoading(false);
    }
  }, [dateFrom, dateTo]);

  useEffect(() => {
    if (tab === "h1") void loadRegister();
  }, [tab, loadRegister]);

  const handleExport = () => {
    if (entries.length === 0) {
      toast.error("Nothing to export for this period");
      return;
    }
    const blob = new Blob([toCsv(entries)], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `schedule-h1-register-${dateFrom}-to-${dateTo}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast.success(`${entries.length} entries exported`);
  };

  const handleTrace = async () => {
    if (!batchNo.trim()) {
      toast.error("Enter a batch number to trace");
      return;
    }
    setIsTracing(true);
    setNotifyResult(null);
    try {
      const result = await pharmacyService.traceRecall({
        batchNo: batchNo.trim(),
      });
      setTrace(result);
      const reached =
        result.summary.dispensedToPatients + result.summary.consumedInternally;
      toast.success(
        reached === 0
          ? `Batch ${batchNo.trim()} has not left the shelf`
          : `Batch ${batchNo.trim()} reached ${reached} unit(s)`,
      );
    } catch (error) {
      setTrace(null);
      toast.error(
        error instanceof Error ? error.message : "Failed to trace the batch",
      );
    } finally {
      setIsTracing(false);
    }
  };

  /**
   * §12's one-click recall.
   *
   * Confirmed before sending, because this reaches real people's phones and
   * there is no unsending it. The count in the prompt is the traced patient
   * count, so nobody presses it expecting a dry run.
   */
  const handleNotify = async () => {
    if (!trace || trace.patients.length === 0) return;
    const confirmed = window.confirm(
      `Send a recall notice to ${trace.patients.length} patient(s) who received batch ${
        batchNo.trim()
      }? This goes out on WhatsApp, SMS or email immediately.`,
    );
    if (!confirmed) return;

    setIsNotifying(true);
    try {
      const result = await pharmacyService.notifyRecall({
        batchNo: batchNo.trim(),
      });
      setNotifyResult(result);
      toast.success(
        result.unreachable.length === 0
          ? `Recall notice sent to ${result.sent} patient(s)`
          : `Sent to ${result.sent}; ${result.unreachable.length} need a phone call`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to send the recall notice",
      );
    } finally {
      setIsNotifying(false);
    }
  };

  const h1Columns = useMemo<ColumnDef<PharmacyH1Entry>[]>(
    () => [
      {
        accessorKey: "serialNo",
        header: "#",
        cell: ({ row }) => (
          <span className="text-sm text-gray-500 dark:text-zinc-400">
            {row.original.serialNo}
          </span>
        ),
      },
      {
        accessorKey: "entryDate",
        header: "Date",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.entryDate}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.invoiceNumber ?? row.original.saleCode ?? "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.patientName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.patientMobile ?? "—"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "prescriberName",
        header: "Prescriber",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.prescriberName ?? "—"}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.prescriberRegistrationNo ?? "no reg. no"}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "medicineName",
        header: "Medicine",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {row.original.medicineName}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              {row.original.batchNo ?? "—"}
              {row.original.expiryDate ? ` · exp ${row.original.expiryDate}` : ""}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "schedule",
        header: "Sch",
        cell: ({ row }) => (
          <Badge className="bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300">
            {row.original.schedule}
          </Badge>
        ),
      },
      {
        accessorKey: "quantity",
        header: "Qty",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.quantity}
          </span>
        ),
      },
    ],
    [],
  );

  const filterPanel =
    tab === "h1" ? (
      <div className="flex flex-col md:flex-row gap-3">
        <div>
          <Input
            type="date"
            value={dateFrom}
            onChange={(event) => setDateFrom(event.target.value)}
            className="h-9 text-sm w-full md:w-[170px]"
          />
        </div>
        <div>
          <Input
            type="date"
            value={dateTo}
            onChange={(event) => setDateTo(event.target.value)}
            className="h-9 text-sm w-full md:w-[170px]"
          />
        </div>
      </div>
    ) : undefined;

  return (
    <>
      <PageHeader
        title="Compliance"
        breadcrumbs={[
          {
            label: "Pharmacy",
            onClick: () => navigateTo("/pharmacy/medicines"),
          },
          { label: "Compliance" },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        actions={
          tab === "h1"
            ? [
                {
                  label: "Export CSV",
                  icon: FileText,
                  onClick: handleExport,
                  variant: "outline",
                },
              ]
            : []
        }
      />

      <div className="p-4 space-y-4">
        <div className="flex gap-2">
          {(["h1", "recall"] as Tab[]).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => setTab(value)}
              className={`px-3 py-1.5 rounded-lg text-xs transition-colors ${
                tab === value
                  ? "text-white"
                  : "bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-300 hover:bg-gray-200 dark:hover:bg-zinc-700"
              }`}
              style={
                tab === value
                  ? { backgroundColor: "var(--brand-primary)" }
                  : undefined
              }
            >
              {value === "h1" ? "Schedule H1 Register" : "Batch Recall"}
            </button>
          ))}
        </div>

        {tab === "h1" ? (
          <>
            <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Written automatically whenever a Schedule H1 or X item is
                dispensed, and retained for three years. The serial number is
                the register&rsquo;s own, not the invoice&rsquo;s.
              </p>
            </div>

            <DataTable
              columns={h1Columns}
              data={entries}
              loading={isLoading}
              emptyState={
                <div className="py-10 text-center">
                  <FileText className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                  <p className="text-sm text-gray-500 dark:text-zinc-400">
                    No Schedule H1 entries in this period.
                  </p>
                </div>
              }
            />
          </>
        ) : (
          <div className="space-y-4">
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4 space-y-3">
              <div>
                <Label className="mb-2 block text-xs font-medium">
                  Batch number
                </Label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                    <Input
                      value={batchNo}
                      onChange={(event) => setBatchNo(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") void handleTrace();
                      }}
                      placeholder="The batch the manufacturer has recalled"
                      className="pl-9 h-9 text-sm"
                    />
                  </div>
                  <Button
                    onClick={() => void handleTrace()}
                    disabled={isTracing}
                  >
                    {isTracing ? "Tracing..." : "Trace"}
                  </Button>
                </div>
              </div>
            </div>

            {trace ? (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <StatCard
                    label="Dispensed to patients"
                    value={trace.summary.dispensedToPatients}
                  />
                  <StatCard
                    label="Used internally"
                    value={trace.summary.consumedInternally}
                  />
                  <StatCard
                    label="Still on hand"
                    value={trace.summary.stillOnHand}
                    color={
                      trace.summary.stillOnHand > 0 ? "#b91c1c" : undefined
                    }
                  />
                  <StatCard label="Batches" value={trace.batches.length} />
                </div>

                {trace.summary.stillOnHand > 0 ? (
                  <div className="px-4 py-3 rounded-lg border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30">
                    <p className="text-xs text-red-800 dark:text-red-300 flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-px" />
                      <span>
                        {trace.summary.stillOnHand} unit(s) of this batch are
                        still sellable. Quarantine them from Batches &amp;
                        Expiry before working through the patient list.
                      </span>
                    </p>
                  </div>
                ) : null}

                {canNotifyRecall && trace.patients.length > 0 ? (
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 dark:border-zinc-800 px-4 py-3">
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      Send every affected patient a notice in their own
                      language. Anyone who has not consented to be messaged is
                      reported back for a phone call rather than skipped
                      silently.
                    </p>
                    <Button
                      onClick={() => void handleNotify()}
                      disabled={isNotifying}
                      className="shrink-0"
                    >
                      <Send className="w-4 h-4 mr-1.5" />
                      {isNotifying
                        ? "Sending..."
                        : `Notify ${trace.patients.length}`}
                    </Button>
                  </div>
                ) : null}

                {notifyResult ? (
                  <div className="px-4 py-3 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
                    <p className="text-xs text-gray-700 dark:text-zinc-200">
                      Notice sent to {notifyResult.sent} patient(s).
                    </p>
                    {notifyResult.unreachable.length > 0 ? (
                      <div className="mt-2 space-y-1">
                        <p className="text-xs text-amber-700 dark:text-amber-400">
                          These could not be reached &mdash; telephone them:
                        </p>
                        {notifyResult.unreachable.map((row, index) => (
                          <p
                            key={`${row.patientId ?? "walkin"}-${index}`}
                            className="text-xs text-gray-600 dark:text-zinc-300"
                          >
                            {row.patientName ?? "Unnamed"} ·{" "}
                            {row.mobile ?? "no number on file"} · {row.reason}
                          </p>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <RecallSection
                  title={`Patients who received it (${trace.patients.length})`}
                  empty="Nobody was dispensed this batch."
                >
                  {trace.patients.map((row) => (
                    <div
                      key={`${row.saleId}-${row.qty}`}
                      className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-900 last:border-0"
                    >
                      <div>
                        {row.patientId ? (
                          <button
                            type="button"
                            className="text-sm text-gray-900 dark:text-white hover:underline"
                            onClick={() =>
                              row.patientId &&
                              openPatientDetail(
                                row.patientId,
                                row.patientName ?? undefined,
                              )
                            }
                          >
                            {row.patientName ?? "Unnamed"}
                          </button>
                        ) : (
                          <span className="text-sm text-gray-900 dark:text-white">
                            {row.patientName ?? "Walk-in"}
                          </span>
                        )}
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {row.mobile ?? "no mobile on file"} ·{" "}
                          {row.invoiceNumber ?? "—"} · {row.soldOn ?? "—"}
                        </p>
                      </div>
                      <span className="text-sm text-gray-600 dark:text-zinc-300">
                        {row.qty}
                      </span>
                    </div>
                  ))}
                </RecallSection>

                <RecallSection
                  title={`Used in the clinic (${trace.internalUse.length})`}
                  empty="No department consumed this batch."
                >
                  {trace.internalUse.map((row) => (
                    <div
                      key={row.consumptionId}
                      className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-zinc-900 last:border-0"
                    >
                      <div>
                        <p className="text-sm text-gray-900 dark:text-white">
                          {row.departmentStore ?? "Department"}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-zinc-400">
                          {new Date(row.consumedAt).toLocaleDateString("en-IN")}
                          {row.procedureRecordId ? " · procedure record" : ""}
                        </p>
                      </div>
                      <span className="text-sm text-gray-600 dark:text-zinc-300">
                        {row.qty}
                      </span>
                    </div>
                  ))}
                </RecallSection>
              </>
            ) : (
              <div className="py-10 text-center">
                <ShieldAlert className="w-8 h-8 mx-auto mb-2 text-gray-300 dark:text-zinc-700" />
                <p className="text-sm text-gray-500 dark:text-zinc-400">
                  Enter a batch number to see everyone it reached.
                </p>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                  Sales and internal consumption are listed separately &mdash; a
                  recall that only looked at sales would miss what a therapy
                  room used.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function RecallSection({
  title,
  empty,
  children,
}: {
  title: string;
  empty: string;
  children: React.ReactNode;
}) {
  const hasRows = Array.isArray(children) ? children.length > 0 : Boolean(children);
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800">
      <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
        <p className="text-xs font-medium text-gray-700 dark:text-zinc-200">
          {title}
        </p>
      </div>
      <div className="px-4">
        {hasRows ? (
          children
        ) : (
          <p className="py-4 text-xs text-gray-500 dark:text-zinc-400">
            {empty}
          </p>
        )}
      </div>
    </div>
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
