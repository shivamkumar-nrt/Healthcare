"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useEffect, useState, useMemo } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Download,
  TestTubes,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Barcode,
  MapPin,
  Thermometer,
  User,
  Calendar,
  ExternalLink,
  Zap,
  Truck,
  FlaskConical,
  Activity,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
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
import { labService, Sample, SampleStatus } from "@/services/lab.service";
import { LAB_REPORT_STAGE_STYLE, LAB_REPORT_STAGES } from "./lab-stage";
import { useAuth } from "@/contexts/AuthContext";
import { displayRef, joinRefs } from "@/lib/display-ref";

const statusConfig: Record<string, { color: string; bg: string }> = {
  "Pending Collection": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  Collected:            { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "In Transit":         { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  "Received at Lab":    { color: "#6366f1", bg: "rgba(99,102,241,0.12)" },
  Processing:           { color: "#f97316", bg: "rgba(249,115,22,0.12)" },
  Completed:            { color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  ...LAB_REPORT_STAGE_STYLE,
  Rejected:             { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

const priorityConfig: Record<string, { color: string; bg: string }> = {
  Routine: { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  Urgent:  { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  STAT:    { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

const statusSteps: SampleStatus[] = [
  "Pending Collection", "Collected", "In Transit", "Received at Lab", "Processing", "Completed", ...LAB_REPORT_STAGES,
];

function StatCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600, color }}>{value}</div>
      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{label}</div>
    </div>
  );
}

export function SampleTrackingPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  // lab.controller.ts: PATCH samples/:id/status and GET samples/export are
  // tenant:diagnostics.laboratory:orders.
  const canManageSamples = can("diagnostics.laboratory", "orders");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [sampleTypeFilter, setSampleTypeFilter] = useState("all");
  const [samples, setSamples] = useState<Sample[]>([]);
  const [table, setTable] = useState<Table<Sample> | null>(null);
  const [quickViewSample, setQuickViewSample] = useState<Sample | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadSamples = async () => {
      const startedAt = Date.now();
      try {
        const response = await labService.listSamples({ limit: 200 });
        setSamples(response.data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load samples");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };
    void loadSamples();
  }, []);

  const handleQuickView = (sample: Sample) => {
    setQuickViewSample(sample);
    setIsQuickViewOpen(true);
  };

  const mutateSampleStatus = async (
    sampleId: string,
    status: SampleStatus,
    options: Record<string, string> = {},
  ) => {
    try {
      const updated = await labService.updateSampleStatus(sampleId, {
        status,
        ...options,
      });
      setSamples((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      if (quickViewSample?.id === updated.id) {
        setQuickViewSample(updated);
      }
      return updated;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update sample");
      return null;
    }
  };

  const handleExport = async () => {
    try {
      await labService.downloadSamplesExport({
        search: searchQuery,
        status: statusFilter,
        priority: priorityFilter,
        sampleType: sampleTypeFilter,
        limit: 10000,
      });
      toast.success("Samples exported!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to export samples");
    }
  };

  const stats = useMemo(() => {
    const total = samples.length;
    const pending = samples.filter((s) => s.status === "Pending Collection").length;
    const inProgress = samples.filter((s) => ["Collected", "In Transit", "Received at Lab", "Processing"].includes(s.status)).length;
    // Completed: results are in. Delivered: the report has reached the patient.
    const completed = samples.filter((s) =>
      ["Completed", "Report Ready", "Report Sent"].includes(s.status),
    ).length;
    // The report stages (Report Ready, Sent) count as completed until delivered.
    const delivered = samples.filter((s) => s.status === "Delivered").length;
    const rejected = samples.filter((s) => s.status === "Rejected").length;
    return { total, pending, inProgress, completed, delivered, rejected };
  }, [samples]);

  const filteredSamples = useMemo(() => {
    return samples
      .filter((s) => {
        const q = searchQuery.toLowerCase();
        const matchesSearch =
          !searchQuery ||
          s.id.toLowerCase().includes(q) ||
          s.patientName.toLowerCase().includes(q) ||
          s.barcode.toLowerCase().includes(q) ||
          s.labOrderId.toLowerCase().includes(q) ||
          s.testNames.some((t) => t.toLowerCase().includes(q));
        const matchesStatus = statusFilter === "all" || s.status === statusFilter;
        const matchesPriority = priorityFilter === "all" || s.priority === priorityFilter;
        const matchesSampleType = sampleTypeFilter === "all" || s.sampleType === sampleTypeFilter;
        return matchesSearch && matchesStatus && matchesPriority && matchesSampleType;
      })
      .sort((a, b) => {
        const pa = a.priority === "STAT" ? 0 : a.priority === "Urgent" ? 1 : 2;
        const pb = b.priority === "STAT" ? 0 : b.priority === "Urgent" ? 1 : 2;
        if (pa !== pb) return pa - pb;
        const ta = a.timeline[a.timeline.length - 1]?.timestamp || "";
        const tb = b.timeline[b.timeline.length - 1]?.timestamp || "";
        return new Date(tb).getTime() - new Date(ta).getTime();
      });
  }, [samples, searchQuery, statusFilter, priorityFilter, sampleTypeFilter]);

  const formatDateTime = (d: string | null) => {
    if (!d) return "—";
    const date = new Date(d);
    return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) +
      " " + date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true });
  };

  const columns: ColumnDef<Sample, any>[] = useMemo(
    () => [
      {
        accessorKey: "id",
        header: "Sample",
        cell: ({ row }) => {
          const s = row.original;
          const pcfg = priorityConfig[s.priority] || priorityConfig.Routine;
          return (
            <div>
              <div className="flex items-center gap-2">
                <button
                  onClick={(e) => { e.stopPropagation(); handleQuickView(s); }}
                  className="text-sm text-gray-900 dark:text-white hover:underline"
                  style={{ fontWeight: 600 }}
                >
                  {displayRef(s.id)}
                </button>
                {s.priority !== "Routine" && (
                  <Badge
                    variant="outline"
                    className="text-[0.5625rem] border-0 px-1.5 py-0"
                    style={{ backgroundColor: pcfg.bg, color: pcfg.color, fontWeight: 600 }}
                  >
                    {s.priority}
                  </Badge>
                )}
              </div>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 font-mono">{s.barcode}</p>
            </div>
          );
        },
      },
      {
        accessorKey: "patientName",
        header: "Patient",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="min-w-0">
              <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{s.patientName}</p>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {s.patientAge ?? "—"}y / {(s.patientGender ?? "—").charAt(0)}{displayRef(s.patientId) ? <> · {displayRef(s.patientId)}</> : null}
              </p>
            </div>
          );
        },
      },
      {
        accessorKey: "sampleType",
        header: "Type",
        cell: ({ row }) => (
          <div>
            <p className="text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{row.original.sampleType}</p>
            <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate max-w-[120px]">{row.original.containerType}</p>
          </div>
        ),
      },
      {
        accessorKey: "testNames",
        header: "Tests",
        cell: ({ row }) => {
          const tests = row.original.testNames;
          return (
            <div className="max-w-[180px]">
              <p className="text-xs text-gray-700 dark:text-zinc-300 truncate" style={{ fontWeight: 500 }}>
                {tests[0]}
              </p>
              {tests.length > 1 && (
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                  +{tests.length - 1} more
                </p>
              )}
            </div>
          );
        },
      },
      {
        accessorKey: "collectionDate",
        header: "Collected",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{formatDateTime(row.original.collectionDate)}</span>
        ),
      },
      {
        accessorKey: "collectionSite",
        header: "Site",
        cell: ({ row }) => (
          <span className="text-xs text-gray-500 dark:text-zinc-400">{row.original.collectionSite}</span>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const s = row.original.status;
          const cfg = statusConfig[s] || statusConfig["Pending Collection"];
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 gap-1 px-2"
              style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 500 }}
            >
              {s}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const s = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => handleQuickView(s)}>
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigateTo(`/lab/orders/${s.labOrderId}`)}>
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> View Lab Order
                </DropdownMenuItem>
                {canManageSamples && s.status === "Pending Collection" && (
                  <DropdownMenuItem onClick={async () => {
                    const updated = await mutateSampleStatus(s.id, "Collected");
                    if (updated) toast.success(`Sample collected for ${s.patientName}`);
                  }}>
                    <TestTubes className="w-3.5 h-3.5 mr-2" /> Collect Sample
                  </DropdownMenuItem>
                )}
                {canManageSamples && s.status === "Collected" && (
                  <DropdownMenuItem onClick={async () => {
                    const updated = await mutateSampleStatus(s.id, "Received at Lab");
                    if (updated) toast.success(`${s.id} marked as received at lab`);
                  }}>
                    <FlaskConical className="w-3.5 h-3.5 mr-2" /> Receive at Lab
                  </DropdownMenuItem>
                )}
                {canManageSamples && s.status === "Received at Lab" && (
                  <DropdownMenuItem onClick={async () => {
                    const updated = await mutateSampleStatus(s.id, "Processing");
                    if (updated) toast.success(`${s.id} processing started`);
                  }}>
                    <Activity className="w-3.5 h-3.5 mr-2" /> Start Processing
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [mutateSampleStatus, navigateTo, quickViewSample, canManageSamples]
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search sample, patient, barcode..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Pending Collection">Pending Collection</SelectItem>
            <SelectItem value="Collected">Collected</SelectItem>
            <SelectItem value="In Transit">In Transit</SelectItem>
            <SelectItem value="Received at Lab">Received at Lab</SelectItem>
            <SelectItem value="Processing">Processing</SelectItem>
            <SelectItem value="Completed">Completed</SelectItem>
            <SelectItem value="Report Ready">Report Ready</SelectItem>
            <SelectItem value="Report Sent">Report Sent</SelectItem>
            <SelectItem value="Delivered">Delivered</SelectItem>
            <SelectItem value="Rejected">Rejected</SelectItem>
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="w-full md:w-[140px] h-9 text-sm">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priority</SelectItem>
            <SelectItem value="Routine">Routine</SelectItem>
            <SelectItem value="Urgent">Urgent</SelectItem>
            <SelectItem value="STAT">STAT</SelectItem>
          </SelectContent>
        </Select>
        <Select value={sampleTypeFilter} onValueChange={setSampleTypeFilter}>
          <SelectTrigger className="w-full md:w-[130px] h-9 text-sm">
            <SelectValue placeholder="Sample" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="Blood">Blood</SelectItem>
            <SelectItem value="Urine">Urine</SelectItem>
            <SelectItem value="N/A">N/A</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Sample Tracking"
        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Samples" },
        ]}
        actions={[
          ...(canManageSamples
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
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard label="Total Samples" value={stats.total.toString()} />
          <StatCard label="Pending" value={stats.pending.toString()} color={stats.pending > 0 ? "#f59e0b" : undefined} />
          <StatCard label="In Progress" value={stats.inProgress.toString()} color={stats.inProgress > 0 ? "var(--brand-primary)" : undefined} />
          <StatCard label="Completed" value={stats.completed.toString()} color={stats.completed > 0 ? "#10b981" : undefined} />
          <StatCard label="Delivered" value={stats.delivered.toString()} color={stats.delivered > 0 ? "#6b7280" : undefined} />
          <StatCard label="Rejected" value={stats.rejected.toString()} color={stats.rejected > 0 ? "#ef4444" : undefined} />
        </div>

        {/* Table */}
        <DataTable
          columns={columns}
          data={filteredSamples}
          onTableReady={setTable}
          onRowClick={handleQuickView}
          mobileCard={(s) => {
            const stCfg = statusConfig[s.status] || statusConfig["Collected"];
            const prCfg = priorityConfig[s.priority];
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => handleQuickView(s)}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{s.patientName}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{s.id} · {s.testNames[0]}{s.testNames.length > 1 ? ` +${s.testNames.length - 1}` : ""}</p>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{ backgroundColor: stCfg.bg, color: stCfg.color, fontWeight: 500 }}
                  >
                    {s.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  <div className="flex items-center gap-2">
                    <Badge
                      className="text-[0.5625rem] border-0 px-1 py-0"
                      style={{ backgroundColor: prCfg.bg, color: prCfg.color, fontWeight: 500 }}
                    >
                      {s.priority}
                    </Badge>
                    <span>{s.sampleType}</span>
                  </div>
                  <span>{s.collectedBy || "—"}</span>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <TestTubes className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">No samples found</p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">Try adjusting your filters</p>
            </div>
          }
        />
      </div>
      )}

      {/* ═══════════ Quick View Sheet ═══════════ */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-md !gap-0 !p-0 overflow-hidden">
          {!quickViewSample && (
            <SheetHeader variant="brand">
              <SheetTitle>Sample tracking quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewSample && (() => {
            const s = quickViewSample;
            const cfg = statusConfig[s.status] || statusConfig["Pending Collection"];
            const pcfg = priorityConfig[s.priority] || priorityConfig.Routine;
            const currentStepIndex = statusSteps.indexOf(s.status as any);

            return (
              <div className="flex flex-col h-full overflow-hidden">
                {/* Header */}
                <SheetHeader variant="brand">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                        <TestTubes className="w-5 h-5 text-white/90" />
                      </div>
                      <div className="min-w-0">
                        <SheetTitle className="truncate">
                          {displayRef(s.id)}
                        </SheetTitle>
                        <SheetDescription>{joinRefs([s.patientName, s.labOrderId])}</SheetDescription>
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className={`text-[0.6875rem] border-0 shrink-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                      style={{ color: cfg.color, fontWeight: 500 }}
                    >
                      {s.status}
                    </Badge>
                  </div>
                </SheetHeader>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {/* Priority + Barcode */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                      <Badge
                        variant="outline"
                        className="text-xs border-0 mb-1"
                        style={{ backgroundColor: pcfg.bg, color: pcfg.color, fontWeight: 600 }}
                      >
                        {s.priority}
                      </Badge>
                      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider mt-1" style={{ fontWeight: 500 }}>
                        Priority
                      </div>
                    </div>
                    <div className="text-center p-3 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                      <div className="text-xs text-gray-900 dark:text-white font-mono" style={{ fontWeight: 600 }}>{s.barcode}</div>
                      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider mt-1" style={{ fontWeight: 500 }}>
                        Barcode
                      </div>
                    </div>
                  </div>

                  {/* Progress Steps */}
                  {s.status !== "Rejected" && (
                    <div className="p-3 rounded-lg border border-gray-100 dark:border-zinc-800">
                      <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider mb-3" style={{ fontWeight: 600 }}>
                        Progress
                      </p>
                      <div className="flex items-center gap-1">
                        {statusSteps.map((step, idx) => {
                          const isCompleted = idx <= currentStepIndex;
                          const isCurrent = idx === currentStepIndex;
                          return (
                            <div key={step} className="flex-1 flex flex-col items-center">
                              <div
                                className="w-full h-1.5 rounded-full"
                                style={{
                                  backgroundColor: isCompleted ? cfg.color : "rgba(107,114,128,0.15)",
                                  opacity: isCurrent ? 1 : isCompleted ? 0.6 : 0.3,
                                }}
                              />
                              <span
                                className="text-[0.5rem] mt-1 text-center leading-tight"
                                style={{ color: isCompleted ? cfg.color : "#9ca3af", fontWeight: isCurrent ? 600 : 400 }}
                              >
                                {step.replace("Pending Collection", "Pending").replace("Received at Lab", "Received")}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Rejection */}
                  {s.status === "Rejected" && s.rejectionReason && (
                    <div className="p-3 rounded-lg border border-red-200 dark:border-red-900/30 bg-red-50 dark:bg-red-900/10">
                      <div className="flex items-start gap-2">
                        <XCircle className="w-4 h-4 text-red-500 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-xs text-red-700 dark:text-red-400" style={{ fontWeight: 600 }}>Sample Rejected</p>
                          <p className="text-xs text-red-600 dark:text-red-300 mt-0.5">{s.rejectionReason}</p>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Details Grid */}
                  <div className="space-y-3">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                      Sample Details
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      <Field icon={<User className="w-3 h-3" />} label="Patient" value={`${s.patientName}, ${s.patientAge ?? "—"}y/${(s.patientGender ?? "—").charAt(0)}`} />
                      <Field icon={<TestTubes className="w-3 h-3" />} label="Sample Type" value={s.sampleType} />
                      <Field icon={<Barcode className="w-3 h-3" />} label="Container" value={s.containerType} />
                      <Field icon={<Thermometer className="w-3 h-3" />} label="Temperature" value={s.temperature} />
                      <Field icon={<FlaskConical className="w-3 h-3" />} label="Volume" value={s.volume} />
                      <Field icon={<MapPin className="w-3 h-3" />} label="Collection Site" value={s.collectionSite} />
                      <Field icon={<User className="w-3 h-3" />} label="Collected By" value={s.collectedBy || "—"} />
                      <Field icon={<Calendar className="w-3 h-3" />} label="Collected" value={formatDateTime(s.collectionDate)} />
                    </div>
                  </div>

                  {/* Tests */}
                  <div className="space-y-2">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                      Tests ({s.testNames.length})
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {s.testNames.map((t) => (
                        <Badge key={t} variant="outline" className="text-[0.6875rem] border-gray-200 dark:border-zinc-700">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  </div>

                  {/* Timeline */}
                  <div className="space-y-2">
                    <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 600 }}>
                      Timeline
                    </p>
                    <div className="space-y-0">
                      {[...s.timeline].reverse().map((event, idx) => {
                        const ecfg = statusConfig[event.status] || statusConfig["Pending Collection"];
                        return (
                          <div key={idx} className="flex gap-3 relative">
                            {/* Line */}
                            {idx < s.timeline.length - 1 && (
                              <div className="absolute left-[9px] top-5 bottom-0 w-px bg-gray-200 dark:bg-zinc-700" />
                            )}
                            {/* Dot */}
                            <div
                              className="w-[18px] h-[18px] rounded-full border-2 shrink-0 mt-0.5 z-10"
                              style={{
                                borderColor: ecfg.color,
                                backgroundColor: idx === 0 ? ecfg.color : "transparent",
                              }}
                            />
                            {/* Content */}
                            <div className="pb-4 flex-1 min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                                  {event.status}
                                </span>
                                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                                  {new Date(event.timestamp).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true })}
                                </span>
                              </div>
                              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{event.performedBy}</p>
                              {event.notes && (
                                <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-0.5 italic">{event.notes}</p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Footer */}
                <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => {
                        setIsQuickViewOpen(false);
                        navigateTo(`/lab/orders/${s.labOrderId}`);
                      }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> View Lab Order
                    </Button>
                    {canManageSamples && s.status === "Pending Collection" && (
                      <Button
                        size="sm"
                        className="flex-1 gap-1.5 text-white"
                        style={{ backgroundColor: "var(--brand-primary)" }}
                        onClick={async () => {
                          const updated = await mutateSampleStatus(s.id, "Collected");
                          if (updated) {
                            toast.success(`Sample collected for ${s.patientName}`);
                            setIsQuickViewOpen(false);
                          }
                        }}
                      >
                        <TestTubes className="w-3.5 h-3.5" /> Collect Sample
                      </Button>
                    )}
                    {canManageSamples && s.status === "Received at Lab" && (
                      <Button
                        size="sm"
                        className="flex-1 gap-1.5 text-white"
                        style={{ backgroundColor: "var(--brand-primary)" }}
                        onClick={async () => {
                          const updated = await mutateSampleStatus(s.id, "Processing");
                          if (updated) {
                            toast.success(`${s.id} processing started`);
                            setIsQuickViewOpen(false);
                          }
                        }}
                      >
                        <Activity className="w-3.5 h-3.5" /> Start Processing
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

function Field({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div>
      <div className="flex items-center gap-1 mb-0.5">
        <span className="text-gray-400 dark:text-zinc-500">{icon}</span>
        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 uppercase tracking-wider" style={{ fontWeight: 500 }}>
          {label}
        </span>
      </div>
      <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{value}</p>
    </div>
  );
}




