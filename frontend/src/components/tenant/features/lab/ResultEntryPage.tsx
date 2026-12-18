"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useEffect, useState, useMemo } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Download,
  FileText,
  Clock,
  CheckCircle,
  AlertTriangle,
  Send,
  Edit,
  ExternalLink,
  ClipboardCheck,
  Zap,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  FlaskConical,
  User,
  Calendar,
  Stethoscope,
  Upload,
  Sparkles,
  Building2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { LAB_SHIMMER_MIN_VISIBLE_MS, LabPageSkeleton } from "@/components/tenant/features/lab/LabPageSkeleton";

import { ColumnDef, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { ExternalLabReportDialog } from "./ExternalLabReportDialog";
import { LAB_OBSERVATIONS_MAX_LENGTH, MarkDeliveredDialog } from "./MarkDeliveredDialog";
import { hasReportedResult, isOutsideReportTest } from "./lab-test-result.helpers";
import { asLabFlag, computeLabFlag, LAB_FLAG_COLOR, LAB_FLAG_LETTER, parseReferenceRange } from "./lab-flag";
import { LAB_REPORT_STAGE_STYLE, labReportStage } from "./lab-stage";
import { labService, LabOrder, LabOrderTest, LabTest } from "@/services/lab.service";
import { useAuth } from "@/contexts/AuthContext";
import { displayRef, joinRefs } from "@/lib/display-ref";

type ResultStatus =
  | "Pending Entry"
  | "Partial"
  | "Entered"
  | "Interim"
  | "Verified"
  | "Delivered";

/** Tests verified so far, for an order reported in parts. */
export function verifiedTestCount(order: Pick<LabOrder, "tests">): number {
  return order.tests.filter((test) => Boolean(test.verifiedAt)).length;
}

function getResultStatus(order: LabOrder): ResultStatus {
  if (order.status === "Delivered") return "Delivered";
  // Some tests verified and reported, the rest still running.
  if (
    order.status !== "Completed" &&
    order.status !== "Report Ready" &&
    order.status !== "Report Sent" &&
    verifiedTestCount(order) > 0
  )
    return "Interim";
  if (order.status === "Pending" || order.status === "Sample Collected") return "Pending Entry";
  const testsWithResults = order.tests.filter(hasReportedResult);
  if (testsWithResults.length === 0) return "Pending Entry";
  if (testsWithResults.length < order.tests.length) return "Partial";
  if (
    order.status === "Completed" ||
    order.status === "Report Ready" ||
    order.status === "Report Sent"
  )
    return "Verified";
  return "Entered";
}

const resultStatusConfig: Record<string, { color: string; bg: string }> = {
  "Pending Entry": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Partial:         { color: "#f97316", bg: "rgba(249,115,22,0.12)" },
  Entered:         { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  Interim:         { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  Verified:        { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  ...LAB_REPORT_STAGE_STYLE,
};

/**
 * What the Result Status badge reads: the result work until the results are
 * final, then the order's report stage - the same words Lab Orders and Sample
 * Tracking use. `getResultStatus` still decides what may be edited.
 */
function resultStatusLabel(order: LabOrder): string {
  const rs = getResultStatus(order);
  return (rs === "Verified" || rs === "Delivered") && labReportStage(order.status)
    ? (labReportStage(order.status) as string)
    : rs;
}

const flagConfig: Record<string, { color: string; icon: typeof Minus }> = {
  Normal:   { color: LAB_FLAG_COLOR.Normal, icon: Minus },
  High:     { color: LAB_FLAG_COLOR.High, icon: ArrowUpRight },
  Low:      { color: LAB_FLAG_COLOR.Low, icon: ArrowDownRight },
  Critical: { color: LAB_FLAG_COLOR.Critical, icon: Zap },
};

const priorityConfig: Record<string, { color: string; bg: string }> = {
  Routine: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Urgent:  { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  STAT:    { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

function StatCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600, color }}>{value}</div>
      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{label}</div>
    </div>
  );
}

export function ResultEntryPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  // lab.controller.ts: saving, verifying, AI extraction and the results export
  // are tenant:diagnostics.laboratory:results; marking an order Delivered is
  // PATCH orders/:id/status (:orders); the report PDF takes either.
  const canEnterResults = can("diagnostics.laboratory", "results");
  const canManageOrders = can("diagnostics.laboratory", "orders");
  const canPrintReport = can("diagnostics.laboratory", ["orders", "results"]);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [testsCatalog, setTestsCatalog] = useState<LabTest[]>([]);
  const [table, setTable] = useState<Table<LabOrder> | null>(null);
  const [resultSheet, setResultSheet] = useState<LabOrder | null>(null);
  const [isResultSheetOpen, setIsResultSheetOpen] = useState(false);
  // Tests the patient had done at an outside lab, from that lab's report.
  const [isExternalReportOpen, setIsExternalReportOpen] = useState(false);
  // Outside reports the patient uploaded that no order uses yet: the lab
  // decides which tests they cover (the bill follows) or runs them itself.
  const [unlinkedUploads, setUnlinkedUploads] = useState(0);
  const [resultValues, setResultValues] = useState<Record<string, Record<string, string>>>({});
  const [aiExtracting, setAiExtracting] = useState(false);
  const [aiFilled, setAiFilled] = useState(false);
  // The open sheet's Lab Observations, and the order being marked delivered.
  const [labObservations, setLabObservations] = useState("");
  const [deliverOrder, setDeliverOrder] = useState<LabOrder | null>(null);
  const [loading, setLoading] = useState(true);

  const resultSheetId = resultSheet?.id ?? null;
  useEffect(() => {
    setUnlinkedUploads(0);
    if (!resultSheetId) return;
    let active = true;
    labService
      .listExternalReports(resultSheetId)
      .then((reports) => {
        if (active) setUnlinkedUploads(reports.filter((report) => !report.labOrderId).length);
      })
      .catch(() => {
        // Without the list the prompt simply stays plain.
      });
    return () => {
      active = false;
    };
  }, [resultSheetId]);

  useEffect(() => {
    const loadData = async () => {
      const startedAt = Date.now();
      try {
        const [resultResponse, testResponse] = await Promise.all([
          labService.listResults({ limit: 200 }),
          labService.listTests({ limit: 200 }),
        ]);
        setOrders(resultResponse.data);
        setTestsCatalog(testResponse.data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load result work queue");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };
    void loadData();
  }, []);

  const handleOpenResults = (order: LabOrder) => {
    setResultSheet(order);
    setIsResultSheetOpen(true);
    // Pre-fill existing results
    const existing: Record<string, Record<string, string>> = {};
    order.tests.forEach((test) => {
      if (test.results) {
        existing[test.testId] = {};
        test.results.forEach((r) => {
          existing[test.testId][r.paramName] = r.value;
        });
      }
    });
    setResultValues(existing);
    setLabObservations(order.labObservations ?? "");
  };

  const updateResultValue = (testId: string, paramName: string, value: string) => {
    setResultValues((prev) => ({
      ...prev,
      [testId]: { ...(prev[testId] || {}), [paramName]: value },
    }));
  };

  // Upload a report file → AI extracts the values → pre-fills the form for the
  // technician to review/correct. AI never auto-saves; the existing Save flow
  // persists the (reviewed) values.
  const handleAiExtract = async (orderId: string, file: File) => {
    try {
      setAiExtracting(true);
      setAiFilled(false);
      const result = await labService.aiExtractResults(orderId, file);
      const extractedCount = result.tests.reduce(
        (sum, test) => sum + test.results.length,
        0,
      );
      if (extractedCount === 0) {
        toast.error("AI could not read any values from this file");
        return;
      }
      setResultValues((prev) => {
        const next = { ...prev };
        result.tests.forEach((test) => {
          next[test.testId] = { ...(next[test.testId] || {}) };
          test.results.forEach((line) => {
            next[test.testId][line.paramName] = line.value;
          });
        });
        return next;
      });
      setAiFilled(true);
      toast.success(
        `AI filled ${extractedCount} value${extractedCount === 1 ? "" : "s"} — review before saving`,
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "AI extraction failed",
      );
    } finally {
      setAiExtracting(false);
    }
  };

  const syncOrder = (updated: LabOrder) => {
    setOrders((current) =>
      current.map((entry) => (entry.id === updated.id ? updated : entry)),
    );
    if (resultSheet?.id === updated.id) {
      setResultSheet(updated);
    }
  };

  const generateReport = (orderId: string) => {
    window.open(
      labService.getOrderReportPdfUrl(orderId),
      "_blank",
      "noopener,noreferrer",
    );
  };

  const handleExport = async () => {
    try {
      await labService.downloadResultsExport({
        search: searchQuery,
        limit: 10000,
      });
      toast.success("Results exported!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to export results");
    }
  };

  const buildResultsPayload = (order: LabOrder) => ({
    tests: order.tests.filter((test) => !isOutsideReportTest(test)).map((test) => ({
      testId: test.testId,
      results: Object.entries(resultValues[test.testId] || {}).map(([paramName, value]) => ({
        paramName,
        value: String(value),
      })),
    })),
    // Only the open sheet's observations, never onto another order.
    ...(order.id === resultSheet?.id ? { labObservations: labObservations.trim() } : {}),
  });

  // Filter orders that need result work (not Pending and not Cancelled)
  const relevantOrders = useMemo(() => {
    return orders.filter(
      (o) => o.status !== "Cancelled"
    );
  }, [orders]);

  const stats = useMemo(() => {
    const total = relevantOrders.length;
    const pending = relevantOrders.filter((o) => getResultStatus(o) === "Pending Entry").length;
    const partial = relevantOrders.filter((o) => getResultStatus(o) === "Partial").length;
    const verified = relevantOrders.filter((o) => getResultStatus(o) === "Verified").length;
    const delivered = relevantOrders.filter((o) => getResultStatus(o) === "Delivered").length;
    return { total, pending, partial, verified, delivered };
  }, [relevantOrders]);

  const filteredOrders = useMemo(() => {
    return relevantOrders
      .filter((o) => {
        const q = searchQuery.toLowerCase();
        const matchesSearch =
          !searchQuery ||
          o.id.toLowerCase().includes(q) ||
          o.patientName.toLowerCase().includes(q) ||
          o.doctorName.toLowerCase().includes(q) ||
          o.tests.some((t) => t.testName.toLowerCase().includes(q));
        const rs = getResultStatus(o);
        const matchesStatus = statusFilter === "all" || rs === statusFilter;
        return matchesSearch && matchesStatus;
      })
      .sort((a, b) => {
        // Prioritize: STAT > Urgent > Routine, then by date
        const pa = a.priority === "STAT" ? 0 : a.priority === "Urgent" ? 1 : 2;
        const pb = b.priority === "STAT" ? 0 : b.priority === "Urgent" ? 1 : 2;
        if (pa !== pb) return pa - pb;
        // Then by result status (Pending Entry first)
        const ra = getResultStatus(a) === "Pending Entry" ? 0 : getResultStatus(a) === "Partial" ? 1 : 2;
        const rb = getResultStatus(b) === "Pending Entry" ? 0 : getResultStatus(b) === "Partial" ? 1 : 2;
        if (ra !== rb) return ra - rb;
        return new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime();
      });
  }, [relevantOrders, searchQuery, statusFilter]);

  const formatDate = (d: string | null) => {
    if (!d) return "—";
    return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  };

  const columns: ColumnDef<LabOrder, any>[] = [
      {
        accessorKey: "id",
        header: "Order",
        cell: ({ row }) => {
          const o = row.original;
          const pcfg = priorityConfig[o.priority] || priorityConfig.Routine;
          return (
            <div>
              <div className="flex items-center gap-2">
                <button
                  onClick={(e) => { e.stopPropagation(); handleOpenResults(o); }}
                  className="text-sm text-gray-900 dark:text-white hover:underline"
                  style={{ fontWeight: 600 }}
                >
                  {displayRef(o.id)}
                </button>
                {o.priority !== "Routine" && (
                  <Badge
                    variant="outline"
                    className="text-[0.5625rem] border-0 px-1.5 py-0"
                    style={{ backgroundColor: pcfg.bg, color: pcfg.color, fontWeight: 600 }}
                  >
                    {o.priority}
                  </Badge>
                )}
              </div>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{formatDate(o.orderDate)}</p>
            </div>
          );
        },
      },
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => {
          const o = row.original;
          return (
            <div className="min-w-0">
              <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{o.patientName}</p>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {o.patientAge ?? "—"}y / {(o.patientGender ?? "—").charAt(0)}{displayRef(o.patientId) ? <> · {displayRef(o.patientId)}</> : null}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "doctorName",
        header: "Doctor",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{row.original.doctorName}</span>
        ),
      },
      {
        accessorKey: "tests",
        header: "Tests",
        cell: ({ row }) => {
          const tests = row.original.tests;
          const withResults = tests.filter(hasReportedResult).length;
          return (
            <div>
              <p className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>
                {tests.map((t) => t.shortName).join(", ")}
              </p>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {withResults}/{tests.length} entered
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Result Status",
        cell: ({ row }) => {
          const label = resultStatusLabel(row.original);
          const cfg = resultStatusConfig[label] || resultStatusConfig["Pending Entry"];
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 gap-1 px-2"
              style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 500 }}
            >
              {label}
            </Badge>
          );
        },
      },
      {
        id: "abnormal",
        header: "Flags",
        cell: ({ row }) => {
          const allResults = row.original.tests.flatMap((t) => t.results || []);
          const abnormal = allResults.filter((r) => r.flag !== "Normal");
          const critical = allResults.filter((r) => r.flag === "Critical");
          if (allResults.length === 0) return <span className="text-xs text-gray-300 dark:text-zinc-600">—</span>;
          if (abnormal.length === 0) return (
            <span className="text-xs text-green-600 dark:text-green-400 flex items-center gap-1">
              <CheckCircle className="w-3 h-3" /> All Normal
            </span>
          );
          return (
            <div className="flex items-center gap-1.5">
              {critical.length > 0 && (
                <Badge variant="outline" className="text-[0.625rem] border-0 px-1.5 py-0" style={{ backgroundColor: "rgba(220,38,38,0.12)", color: "#dc2626", fontWeight: 600 }}>
                  {critical.length} Critical
                </Badge>
              )}
              {abnormal.length - critical.length > 0 && (
                <Badge variant="outline" className="text-[0.625rem] border-0 px-1.5 py-0" style={{ backgroundColor: "rgba(239,68,68,0.08)", color: "#ef4444", fontWeight: 500 }}>
                  {abnormal.length - critical.length} Abnormal
                </Badge>
              )}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const o = row.original;
          const rs = getResultStatus(o);
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                {/* Results are of a collected sample; the API refuses them on
                    a Pending order, so the menu does not offer them. */}
                <DropdownMenuItem
                  disabled={o.status === "Pending" || o.status === "Cancelled"}
                  onClick={() => handleOpenResults(o)}
                >
                  <Edit className="w-3.5 h-3.5 mr-2" />{" "}
                  {o.status === "Pending"
                    ? "Enter Results (collect sample first)"
                    : rs === "Pending Entry"
                      ? "Enter Results"
                      : "View/Edit Results"}
                </DropdownMenuItem>

                <DropdownMenuItem onClick={() => navigateTo(`/lab/orders/${o.id}`)}>
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> View Lab Order
                </DropdownMenuItem>
                {canEnterResults && rs === "Entered" && (
                  <DropdownMenuItem onClick={async () => {
                    try {
                      const updated = await labService.verifyResults(o.id);
                      syncOrder(updated);
                      toast.success(`${o.id} results verified!`);
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : "Failed to verify results");
                    }
                  }}>
                    <ClipboardCheck className="w-3.5 h-3.5 mr-2" /> Verify & Approve
                  </DropdownMenuItem>
                )}
                {canManageOrders && rs === "Verified" && (
                  <DropdownMenuItem onClick={() => setDeliverOrder(o)}>
                    <Send className="w-3.5 h-3.5 mr-2" /> Deliver Report
                  </DropdownMenuItem>
                )}
                {/* Only once results are entered and verified — before that
                    the report would be an empty or unchecked sheet. */}
                {rs === "Verified" || rs === "Delivered" ? (
                  canPrintReport && <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => generateReport(o.id)}>
                      <FileText className="w-3.5 h-3.5 mr-2" /> Generate Report
                    </DropdownMenuItem>
                  </>
                ) : null}

              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ];

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search order, patient, test..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
            <SelectValue placeholder="Result Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Pending Entry">Pending Entry</SelectItem>
            <SelectItem value="Partial">Partial</SelectItem>
            <SelectItem value="Entered">Entered</SelectItem>
            <SelectItem value="Verified">Verified</SelectItem>
            <SelectItem value="Delivered">Delivered</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      {deliverOrder ? (
        <MarkDeliveredDialog
          order={deliverOrder}
          open
          onOpenChange={(open) => {
            if (!open) setDeliverOrder(null);
          }}
          onDelivered={(updated) => {
            syncOrder(updated);
            if (resultSheet?.id === updated.id) {
              setLabObservations(updated.labObservations ?? "");
              setIsResultSheetOpen(false);
            }
          }}
        />
      ) : null}
      <PageHeader
        title="Result Entry"
        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Results" },
        ]}
        actions={[
          ...(canEnterResults
            ? [{ label: "Export", icon: Download, onClick: handleExport, variant: "outline" as const }]
            : []),
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      {loading ? (
        <LabPageSkeleton variant="list" />
      ) : (
      <div className="p-4 space-y-4">
        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          <StatCard label="Total Orders" value={stats.total.toString()} />
          <StatCard label="Pending Entry" value={stats.pending.toString()} color={stats.pending > 0 ? "#f59e0b" : undefined} />
          <StatCard label="Partial" value={stats.partial.toString()} color={stats.partial > 0 ? "#f97316" : undefined} />
          <StatCard label="Verified" value={stats.verified.toString()} color={stats.verified > 0 ? "#10b981" : undefined} />
          <StatCard label="Delivered" value={stats.delivered.toString()} color={stats.delivered > 0 ? "#6b7280" : undefined} />
        </div>

        {/* Table */}
        <DataTable
          columns={columns}
          data={filteredOrders}
          onTableReady={setTable}
          onRowClick={handleOpenResults}
          mobileCard={(o) => {
            const rs = resultStatusLabel(o);
            const rsCfg = resultStatusConfig[rs] || resultStatusConfig["Pending Entry"];
            const prCfg = priorityConfig[o.priority];
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => handleOpenResults(o)}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{o.patientName}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{joinRefs([o.id, `${o.tests.length} test${o.tests.length > 1 ? "s" : ""}`])}</p>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{ backgroundColor: rsCfg.bg, color: rsCfg.color, fontWeight: 500 }}
                  >
                    {rs}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  <div className="flex items-center gap-2">
                    <Badge
                      className="text-[0.5625rem] border-0 px-1 py-0"
                      style={{ backgroundColor: prCfg.bg, color: prCfg.color, fontWeight: 500 }}
                    >
                      {o.priority}
                    </Badge>
                    <span>{o.doctorName}</span>
                  </div>
                  <span>{new Date(o.orderDate + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</span>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <FileText className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">No orders found</p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">Try adjusting your filters</p>
            </div>
          }
        />
      </div>
      )}

      {/* ═══════════ Result Entry Sheet ═══════════ */}
      <Sheet open={isResultSheetOpen} onOpenChange={setIsResultSheetOpen}>
        <SheetContent className="w-full sm:max-w-lg !gap-0 !p-0 overflow-hidden">
          {!resultSheet && (
            <SheetHeader variant="brand">
              <SheetTitle>Enter lab results</SheetTitle>
            </SheetHeader>
          )}

          {resultSheet && (() => {
            const o = resultSheet;
            const rs = getResultStatus(o);
            const rsLabel = resultStatusLabel(o);
            const rscfg = resultStatusConfig[rsLabel] || resultStatusConfig["Pending Entry"];
            const pcfg = priorityConfig[o.priority] || priorityConfig.Routine;

            return (
              <div className="flex flex-col h-full overflow-hidden">
                {/* Header */}
                <SheetHeader variant="brand">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                        <FileText className="w-5 h-5 text-white/90" />
                      </div>
                      <div className="min-w-0">
                        <SheetTitle className="truncate">
                          {joinRefs([o.id, "Results"], " — ")}
                        </SheetTitle>
                        <SheetDescription>
                          {o.patientName} · {o.patientAge ?? "—"}y/{(o.patientGender ?? "—").charAt(0)}
                        </SheetDescription>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {o.priority !== "Routine" && (
                        <Badge
                          variant="outline"
                          className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                          style={{ color: pcfg.color, fontWeight: 600 }}
                        >
                          {o.priority}
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                        style={{ color: rscfg.color, fontWeight: 500 }}
                      >
                        {rsLabel}
                      </Badge>
                    </div>
                  </div>
                </SheetHeader>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {/* Order Info */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400">
                      <Stethoscope className="w-3 h-3 shrink-0" />
                      <span className="truncate">{o.doctorName}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400">
                      <Calendar className="w-3 h-3 shrink-0" />
                      <span>{formatDate(o.orderDate)}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400">
                      <FlaskConical className="w-3 h-3 shrink-0" />
                      <span>{o.tests.length} test{o.tests.length !== 1 ? "s" : ""}</span>
                    </div>
                  </div>

                  {/* No Clinical Notes here: the lab order carries its Lab
                      Instructions only (27-10-2026). */}

                  {/* AI auto-fill from uploaded report */}
                  <div className="rounded-lg border border-dashed border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/5 p-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs text-gray-900 dark:text-white flex items-center gap-1.5" style={{ fontWeight: 600 }}>
                          <Sparkles className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                          Auto-fill from report
                        </p>
                        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">
                          Upload a PDF or photo of the report — AI extracts the values for you to review before saving.
                        </p>
                      </div>
                      {canEnterResults && (
                      <label className="shrink-0">
                        <input
                          type="file"
                          accept="application/pdf,image/png,image/jpeg"
                          className="hidden"
                          disabled={aiExtracting}
                          onChange={(event) => {
                            const file = event.target.files?.[0];
                            if (file) void handleAiExtract(o.id, file);
                            event.target.value = "";
                          }}
                        />
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs cursor-pointer ${aiExtracting ? "bg-gray-200 text-gray-500 dark:bg-zinc-800 dark:text-zinc-500 cursor-not-allowed" : "bg-[var(--brand-primary)] text-white"}`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {aiExtracting ? "Extracting…" : "Upload report"}
                        </span>
                      </label>
                      )}
                    </div>
                    {aiFilled && (
                      <p className="mt-2 text-[0.6875rem] text-[var(--brand-primary)]" style={{ fontWeight: 500 }}>
                        AI-filled — please review and correct the values before saving.
                      </p>
                    )}
                  </div>

                  {/* Some tests done at another lab: attach its report. */}
                  {canEnterResults && rs !== "Delivered" && rs !== "Verified" && (
                    <div
                      className={`rounded-lg border border-dashed p-3 ${
                        unlinkedUploads > 0
                          ? "border-violet-300 bg-violet-50/60 dark:border-violet-800 dark:bg-violet-950/20"
                          : "border-gray-300 dark:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs text-gray-900 dark:text-white flex items-center gap-1.5" style={{ fontWeight: 600 }}>
                            <Building2 className="w-3.5 h-3.5 text-gray-500" />
                            {unlinkedUploads > 0
                              ? `The patient uploaded ${unlinkedUploads === 1 ? "an outside lab report" : `${unlinkedUploads} outside lab reports`}`
                              : "Done, or to be done, at an outside lab?"}
                          </p>
                          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-0.5">
                            {unlinkedUploads > 0
                              ? "Choose which tests it covers — they are marked outside with the report attached and leave the bill; run the rest here."
                              : "Attach the report of tests done outside, or send tests out now and attach the report later — either way they are not billed."}
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant={unlinkedUploads > 0 ? "default" : "outline"}
                          className={`shrink-0 h-7 text-xs gap-1.5 ${
                            unlinkedUploads > 0
                              ? "bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-hover)]"
                              : ""
                          }`}
                          onClick={() => setIsExternalReportOpen(true)}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          {unlinkedUploads > 0 ? "Mark tests outside" : "Outside report"}
                        </Button>
                      </div>
                      <ExternalLabReportDialog
                        order={o}
                        open={isExternalReportOpen}
                        onClose={() => setIsExternalReportOpen(false)}
                        onImported={(updated) => {
                          syncOrder(updated);
                          setUnlinkedUploads((count) => Math.max(0, count - 1));
                          // Show what AI read, ready to check.
                          setResultValues((current) => {
                            const next = { ...current };
                            for (const test of updated.tests) {
                              if (test.source === "EXTERNAL" && test.results?.length) {
                                next[test.testId] = Object.fromEntries(
                                  test.results.map((line) => [line.paramName, line.value]),
                                );
                              }
                            }
                            return next;
                          });
                        }}
                      />
                    </div>
                  )}

                  {/* Test Results */}
                  {o.tests.map((test) => {
                    const testDef = testsCatalog.find((t) => t.id === test.testId);
                    const params = testDef?.parameters || [];
                    const hasResults = test.results && test.results.length > 0;
                    const gender = o.patientGender;
                    // A verified test is what was reported: locked.
                    const testVerified = Boolean(test.verifiedAt);
                    const typedValues = Object.values(resultValues[test.testId] || {}).some(
                      (value) => String(value ?? "").trim() !== "",
                    );
                    const outsideReport = isOutsideReportTest(test);
                    const canVerifyTest =
                      canEnterResults &&
                      !testVerified &&
                      rs !== "Delivered" &&
                      rs !== "Verified" &&
                      (hasResults || typedValues || outsideReport);

                    return (
                      <div key={test.testId} className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                        {/* Test Header */}
                        <div className="flex items-center justify-between px-3 py-2 bg-gray-50 dark:bg-zinc-900/50 border-b border-gray-200 dark:border-zinc-800">
                          <div className="flex items-center gap-2">
                            <div
                              className="w-6 h-6 rounded flex items-center justify-center text-[0.625rem]"
                              style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)", color: "var(--brand-primary)", fontWeight: 700 }}
                            >
                              {test.shortName.charAt(0)}
                            </div>
                            <div>
                              <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{test.testName}</p>
                              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{joinRefs([test.shortName, test.testId])}</p>
                              {test.source === "EXTERNAL" && (
                                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[0.625rem] text-violet-600 dark:text-violet-400" style={{ fontWeight: 500 }}>
                                  <Building2 className="w-3 h-3" />
                                  Outside lab{test.externalLabName ? ` · ${test.externalLabName}` : ""}
                                  {test.externalReportDate ? ` · ${test.externalReportDate}` : ""}
                                  {test.externalReportUrl ? "" : " · awaiting report"}
                                  {" · Not billed"}
                                  {test.externalReportUrl && (
                                    <a href={test.externalReportUrl} target="_blank" rel="noopener noreferrer" className="text-[var(--brand-primary)] hover:underline">
                                      View report
                                    </a>
                                  )}
                                  {!testVerified && canEnterResults && (
                                    <button
                                      title="Run it in the clinic's lab again (it goes back on the bill)"
                                      type="button"
                                      className="text-[0.625rem] text-gray-500 hover:text-red-600 hover:underline"
                                      onClick={async () => {
                                        try {
                                          const updated = await labService.revertExternalTest(o.id, test.testId);
                                          syncOrder(updated);
                                          setResultValues((current) => ({ ...current, [test.testId]: {} }));
                                          toast.success(`${test.testName} moved back to the clinic's lab`);
                                        } catch (error) {
                                          toast.error(error instanceof Error ? error.message : "Could not change the test");
                                        }
                                      }}
                                    >
                                      Undo
                                    </button>
                                  )}
                                </p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            {testVerified ? (
                              <Badge variant="outline" className="text-[0.625rem] border-0 gap-1" style={{ backgroundColor: "rgba(16,185,129,0.12)", color: "#10b981", fontWeight: 600 }}>
                                <CheckCircle className="w-3 h-3" /> Verified
                              </Badge>
                            ) : outsideReport ? (
                              <Badge variant="outline" className="text-[0.625rem] border-0" style={{ backgroundColor: "rgba(139,92,246,0.12)", color: "#7c3aed", fontWeight: 500 }}>
                                Ready to verify
                              </Badge>
                            ) : hasResults ? (
                              <Badge variant="outline" className="text-[0.625rem] border-0" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)", color: "var(--brand-primary)", fontWeight: 500 }}>
                                Entered
                              </Badge>
                            ) : (
                              <Badge variant="outline" className="text-[0.625rem] border-0" style={{ backgroundColor: "rgba(245,158,11,0.12)", color: "#f59e0b", fontWeight: 500 }}>
                                Pending
                              </Badge>
                            )}
                            {/* This test alone: save what is typed, verify it,
                                and send the interim report — the other tests
                                carry on. */}
                            {canVerifyTest && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-[0.625rem] gap-1"
                                onClick={async () => {
                                  try {
                                    const saved = await labService.saveResults(o.id, buildResultsPayload(o));
                                    syncOrder(saved);
                                    const verified = await labService.verifyResults(o.id, [test.testId]);
                                    syncOrder(verified);
                                    const done = verifiedTestCount(verified);
                                    toast.success(
                                      done < verified.tests.length
                                        ? `${test.testName} verified — interim report (${done} of ${verified.tests.length} tests) sent`
                                        : `${test.testName} verified — final report sent`,
                                    );
                                  } catch (error) {
                                    toast.error(error instanceof Error ? error.message : "Failed to verify the test");
                                  }
                                }}
                              >
                                <ClipboardCheck className="w-3 h-3" /> Verify
                              </Button>
                            )}
                          </div>
                        </div>

                        {/* Parameters */}
                        <div className="divide-y divide-gray-100 dark:divide-zinc-800/50">
                          {/* Header Row */}
                          <div className="grid grid-cols-[1fr_80px_50px_80px_60px] gap-2 px-3 py-1.5 text-[0.5625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                            <span>Parameter</span>
                            <span className="text-center">Value</span>
                            <span className="text-center">Unit</span>
                            <span className="text-center">Ref Range</span>
                            <span className="text-center">Flag</span>
                          </div>

                          {params.length > 0 ? params.map((param) => {
                            const existingResult = test.results?.find((r) => r.paramName === param.name);
                            // What was typed, even "": `||` fell back to the saved value
                            // the moment a box was cleared, so it could not be emptied.
                            const typedValue = resultValues[test.testId]?.[param.name];
                            const currentValue = typedValue ?? existingResult?.value ?? "";
                            const refRange = gender === "Male" ? param.refRangeMale : param.refRangeFemale;
                            // No range to judge against: no flag, rather than a "Normal" nobody checked.
                            const flag =
                              currentValue && parseReferenceRange(refRange)
                                ? computeLabFlag(currentValue, refRange)
                                : null;
                            const fcfg = flag ? flagConfig[flag] || flagConfig.Normal : null;
                            const FlagIcon = fcfg?.icon || Minus;

                            return (
                              <div key={param.name} className="grid grid-cols-[1fr_80px_50px_80px_60px] gap-2 px-3 py-1.5 items-center">
                                <span className="text-xs text-gray-700 dark:text-zinc-300 truncate" title={param.name}>
                                  {param.name}
                                </span>
                                <Input
                                  value={currentValue}
                                  onChange={(e) => updateResultValue(test.testId, param.name, e.target.value)}
                                  className="h-7 text-xs text-center px-1"
                                  placeholder="—"
                                  // An outside test's result is that lab's report.
                                  readOnly={rs === "Delivered" || rs === "Verified" || testVerified || outsideReport}
                                  disabled={outsideReport && !currentValue}
                                />
                                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 text-center truncate" title={param.unit}>
                                  {param.unit || "—"}
                                </span>
                                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 text-center truncate" title={refRange}>
                                  {refRange}
                                </span>
                                <div className="flex justify-center">
                                  {flag && fcfg ? (
                                    <Badge
                                      variant="outline"
                                      className="text-[0.5625rem] border-0 px-1 py-0 gap-0.5"
                                      style={{ backgroundColor: `color-mix(in srgb, ${fcfg.color} 9%, transparent)`, color: fcfg.color, fontWeight: 600 }}
                                    >
                                      <FlagIcon className="w-2.5 h-2.5" />
                                      {LAB_FLAG_LETTER[flag]}
                                    </Badge>
                                  ) : (
                                    <span className="text-[0.625rem] text-gray-300 dark:text-zinc-600">—</span>
                                  )}
                                </div>
                              </div>
                            );
                          }) : (
                            // Tests without defined parameters (e.g., panels)
                            hasResults && test.results ? test.results.map((r) => {
                              const fcfg = flagConfig[r.flag] || flagConfig.Normal;
                              const FlagIcon = fcfg.icon;
                              return (
                                <div key={r.paramName} className="grid grid-cols-[1fr_80px_50px_80px_60px] gap-2 px-3 py-1.5 items-center">
                                  <span className="text-xs text-gray-700 dark:text-zinc-300 truncate">{r.paramName}</span>
                                  <span className="text-xs text-center text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{r.value}</span>
                                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 text-center">{r.unit || "—"}</span>
                                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 text-center">{r.refRange}</span>
                                  <div className="flex justify-center">
                                    <Badge
                                      variant="outline"
                                      className="text-[0.5625rem] border-0 px-1 py-0 gap-0.5"
                                      style={{ backgroundColor: `color-mix(in srgb, ${fcfg.color} 9%, transparent)`, color: fcfg.color, fontWeight: 600 }}
                                    >
                                      <FlagIcon className="w-2.5 h-2.5" />
                                      {LAB_FLAG_LETTER[asLabFlag(r.flag)]}
                                    </Badge>
                                  </div>
                                </div>
                              );
                            }) : (
                              <div className="px-3 py-4 text-center text-xs text-gray-400 dark:text-zinc-500 italic">
                                No parameters defined for this test
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    );
                  })}

                  {/* The lab's own observations, saved with the results and
                      printed under them. The Lab Instructions are the
                      doctor's; once verified, they are changed when marking
                      the order delivered (27-10-2026). */}
                  <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-3">
                    <Label htmlFor={`lab-observations-${o.id}`} className="mb-1.5 block text-xs">
                      Lab Observations
                    </Label>
                    <Textarea
                      id={`lab-observations-${o.id}`}
                      value={labObservations}
                      onChange={(event) => setLabObservations(event.target.value)}
                      maxLength={LAB_OBSERVATIONS_MAX_LENGTH}
                      rows={3}
                      readOnly={!canEnterResults || rs === "Delivered" || rs === "Verified"}
                      placeholder="What the lab observed about the sample or the results"
                      className="text-xs"
                    />
                  </div>
                </div>

                {/* Footer */}
                <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
                  <div className="flex items-center gap-2">
                    {canEnterResults && rs !== "Delivered" && rs !== "Verified" && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 gap-1.5"
                          onClick={async () => {
                            try {
                              const updated = await labService.saveResults(o.id, buildResultsPayload(o));
                              syncOrder(updated);
                              toast.success("Results saved as draft");
                              setIsResultSheetOpen(false);
                            } catch (error) {
                              toast.error(error instanceof Error ? error.message : "Failed to save results");
                            }
                          }}
                        >
                          <Edit className="w-3.5 h-3.5" /> Save Draft
                        </Button>
                        <Button
                          size="sm"
                          className="flex-1 gap-1.5 text-white"
                          style={{ backgroundColor: "var(--brand-primary)" }}
                          onClick={async () => {
                            try {
                              const saved = await labService.saveResults(o.id, buildResultsPayload(o));
                              syncOrder(saved);
                              const verified = await labService.verifyResults(o.id);
                              syncOrder(verified);
                              const done = verifiedTestCount(verified);
                              toast.success(
                                done < verified.tests.length
                                  ? `Interim report sent — ${done} of ${verified.tests.length} tests verified`
                                  : `${o.id} verified — final report sent`,
                              );
                              setIsResultSheetOpen(false);
                            } catch (error) {
                              toast.error(error instanceof Error ? error.message : "Failed to submit results");
                            }
                          }}
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" /> Submit & Verify
                        </Button>
                      </>
                    )}
                    {rs === "Verified" && (
                      <>
                        {canPrintReport && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="flex-1 gap-1.5"
                          onClick={() => generateReport(o.id)}
                        >
                          <FileText className="w-3.5 h-3.5" /> Generate Report
                        </Button>
                        )}
                        {canManageOrders && (
                        <Button
                          size="sm"
                          className="flex-1 gap-1.5 text-white"
                          style={{ backgroundColor: "var(--brand-primary)" }}
                          onClick={() => setDeliverOrder(o)}
                        >
                          <Send className="w-3.5 h-3.5" /> Deliver Report
                        </Button>
                        )}
                      </>
                    )}
                    {rs === "Delivered" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1 gap-1.5"
                        onClick={() => {
                          setIsResultSheetOpen(false);
                          navigateTo(`/lab/orders/${o.id}`);
                        }}
                      >
                        <ExternalLink className="w-3.5 h-3.5" /> View Full Report
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })()}
        </SheetContent>
      </Sheet>
    </>
  );
}




