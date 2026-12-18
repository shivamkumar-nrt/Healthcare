"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useEffect, useState, useMemo } from "react";
import { CancelLabOrderDialog } from "./CancelLabOrderDialog";
import { hasReportedResult } from "./lab-test-result.helpers";
import {
  Search, MoreHorizontal, Eye, Plus, Download, FlaskConical, ExternalLink,
  ClipboardCheck, TestTubes, Ban, Send, Printer, Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { labService, LabOrder, LabOrderStatus } from "@/services/lab.service";
import { asLabFlag, LAB_FLAG_COLOR } from "./lab-flag";
import { LAB_REPORT_STAGE_STYLE } from "./lab-stage";
import { useAuth } from "@/contexts/AuthContext";
import { displayRef, joinRefs } from "@/lib/display-ref";

const orderStatusConfig: Record<LabOrderStatus, { color: string; bg: string }> = {
  "Pending": { color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  "Sample Collected": { color: "var(--brand-primary)", bg: "color-mix(in srgb, var(--brand-primary) 12%, transparent)" },
  "Processing": { color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  "Completed": { color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  ...LAB_REPORT_STAGE_STYLE,
  "Cancelled": { color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

const priorityConfig: Record<string, { color: string; bg: string }> = {
  "Routine": { color: "#6b7280", bg: "rgba(107,114,128,0.08)" },
  "Urgent": { color: "#f59e0b", bg: "rgba(245,158,11,0.1)" },
  "STAT": { color: "#ef4444", bg: "rgba(239,68,68,0.1)" },
};

export function LabOrdersPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  // lab.controller.ts: every order write (create, status, export) is
  // tenant:diagnostics.laboratory:orders; the report PDF also takes results.
  const canManageOrders = can("diagnostics.laboratory", "orders");
  const canPrintReport = can("diagnostics.laboratory", ["orders", "results"]);

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [orders, setOrders] = useState<LabOrder[]>([]);
  const [table, setTable] = useState<Table<LabOrder> | null>(null);
  const [quickViewOrder, setQuickViewOrder] = useState<LabOrder | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  // The order waiting on "Are you sure?" before it is cancelled.
  const [cancelTarget, setCancelTarget] = useState<{
    id: string;
    patientName: string;
  } | null>(null);

  useEffect(() => {
    const loadOrders = async () => {
      const startedAt = Date.now();
      try {
        const response = await labService.listOrders({
          limit: 200,
          sortBy: "createdAt",
          sortOrder: "DESC",
        });
        setOrders(response.data);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load orders");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };

    void loadOrders();
  }, []);

  const handleQuickView = (order: LabOrder) => {
    setQuickViewOrder(order);
    setIsQuickViewOpen(true);
  };

  const mutateOrderStatus = async (orderId: string, status: LabOrderStatus) => {
    try {
      const updated = await labService.updateOrderStatus(orderId, status);
      setOrders((current) =>
        current.map((entry) => (entry.id === updated.id ? updated : entry)),
      );
      if (quickViewOrder?.id === updated.id) {
        setQuickViewOrder(updated);
      }
      return updated;
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update order");
      return null;
    }
  };

  const handleExport = async () => {
    try {
      await labService.downloadOrdersExport({
        search: searchQuery,
        status: statusFilter,
        priority: priorityFilter,
        limit: 10000,
        sortBy: "createdAt",
        sortOrder: "DESC",
      });
      toast.success("Orders exported!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to export orders");
    }
  };

  const filteredOrders = useMemo(() => {
    return orders
      .filter((o) => {
        const q = searchQuery.toLowerCase();
        const matchesSearch =
          !searchQuery ||
          o.id.toLowerCase().includes(q) ||
          o.patientName.toLowerCase().includes(q) ||
          o.doctorName.toLowerCase().includes(q);
        const matchesStatus = statusFilter === "all" || o.status === statusFilter;
        const matchesPriority = priorityFilter === "all" || o.priority === priorityFilter;
        return matchesSearch && matchesStatus && matchesPriority;
      })
      .sort((a, b) => {
        const dateDiff = new Date(b.orderDate).getTime() - new Date(a.orderDate).getTime();
        if (dateDiff !== 0) return dateDiff;
        const aNumber = Number(a.id.match(/\d+$/)?.[0] ?? 0);
        const bNumber = Number(b.id.match(/\d+$/)?.[0] ?? 0);
        if (aNumber !== bNumber) return bNumber - aNumber;
        return b.id.localeCompare(a.id);
      });
  }, [orders, searchQuery, statusFilter, priorityFilter]);

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  const formatDate = (d: string | null) => {
    if (!d) return "—";
    return new Date(d + "T00:00:00").toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  };

  const stats = useMemo(() => {
    const today = orders.filter((o) => o.orderDate === new Date().toISOString().slice(0, 10));
    return {
      total: orders.length,
      pending: orders.filter((o) => o.status === "Pending").length,
      processing: orders.filter((o) => o.status === "Processing" || o.status === "Sample Collected").length,
      completedToday: today.filter((o) => o.status === "Completed" || o.status === "Delivered").length,
      revenueToday: today.reduce((s, o) => s + o.totalAmount, 0),
    };
  }, [orders]);

  const columns: ColumnDef<LabOrder, any>[] = [
      {
        accessorKey: "id",
        header: "Order #",
        cell: ({ row }) => {
          const o = row.original;
          return (
            <div>
              <button
                onClick={(e) => { e.stopPropagation(); navigateTo(`/lab/orders/${o.id}`); }}
                className="text-sm text-gray-900 dark:text-white hover:underline"
                style={{ fontWeight: 600 }}
              >
                {displayRef(o.id)}
              </button>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {o.tests.length} test{o.tests.length !== 1 ? "s" : ""}
              </p>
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
            <div>
              <span className="text-sm text-gray-700 dark:text-zinc-300" style={{ fontWeight: 500 }}>{o.patientName}</span>
              <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{o.patientAge ?? "—"}y / {(o.patientGender ?? "—")[0]}</p>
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
        accessorKey: "orderDate",
        header: "Date",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{formatDate(row.original.orderDate)}</span>
        ),
      },
      {
        accessorKey: "totalAmount",
        header: "Amount",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {formatCurrency(row.original.totalAmount)}
          </span>
        ),
      },
      {
        accessorKey: "priority",
        header: "Priority",
        cell: ({ row }) => {
          const p = row.original.priority;
          const cfg = priorityConfig[p];
          return (
            <Badge variant="outline" className="text-[0.6875rem] border-0 px-2" style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 500 }}>
              {p}
            </Badge>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const s = row.original.status;
          const cfg = orderStatusConfig[s];
          return (
            <Badge variant="outline" className="text-[0.6875rem] border-0 px-2" style={{ backgroundColor: cfg.bg, color: cfg.color, fontWeight: 500 }}>
              {s}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const o = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                <DropdownMenuItem onClick={() => handleQuickView(o)}>
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigateTo(`/lab/orders/${o.id}`)}>
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> Full Details
                </DropdownMenuItem>
                {canManageOrders && o.status === "Pending" && (
                  <DropdownMenuItem onClick={async () => {
                    const updated = await mutateOrderStatus(o.id, "Sample Collected");
                    if (updated) toast.success(`Sample collected for ${o.id}`);
                  }}>
                    <TestTubes className="w-3.5 h-3.5 mr-2" /> Collect Sample
                  </DropdownMenuItem>
                )}
                {canManageOrders && o.status === "Sample Collected" && (
                  <DropdownMenuItem onClick={async () => {
                    const updated = await mutateOrderStatus(o.id, "Processing");
                    if (updated) toast.success(`${o.id} sent to processing`);
                  }}>
                    <FlaskConical className="w-3.5 h-3.5 mr-2" /> Start Processing
                  </DropdownMenuItem>
                )}
                {canManageOrders && o.status === "Completed" && (
                  <DropdownMenuItem onClick={async () => {
                    const updated = await mutateOrderStatus(o.id, "Delivered");
                    if (updated) toast.success(`${o.id} delivered to patient`);
                  }}>
                    <Send className="w-3.5 h-3.5 mr-2" /> Deliver Report
                  </DropdownMenuItem>
                )}
                {canPrintReport && (o.status === "Completed" || o.status === "Delivered") && (
                  <DropdownMenuItem onClick={() => window.open(labService.getOrderReportPdfUrl(o.id), "_blank", "noopener,noreferrer")}>
                    <Printer className="w-3.5 h-3.5 mr-2" /> Print Report
                  </DropdownMenuItem>
                )}
                {canManageOrders && o.status !== "Delivered" && o.status !== "Cancelled" && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onClick={() =>
                        setCancelTarget({ id: o.id, patientName: o.patientName })
                      }
                      className="text-red-600 focus:text-red-600"
                    >
                      <Ban className="w-3.5 h-3.5 mr-2" /> Cancel
                    </DropdownMenuItem>
                  </>
                )}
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
              placeholder="Search order, patient, doctor..."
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
            <SelectItem value="Pending">Pending</SelectItem>
            <SelectItem value="Sample Collected">Sample Collected</SelectItem>
            <SelectItem value="Processing">Processing</SelectItem>
            <SelectItem value="Completed">Completed</SelectItem>
            <SelectItem value="Delivered">Delivered</SelectItem>
            <SelectItem value="Cancelled">Cancelled</SelectItem>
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
      </div>
    </Card>
  );

  return (
    <>
      <CancelLabOrderDialog
        order={cancelTarget}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
        onConfirm={async (orderId) => {
          const updated = await mutateOrderStatus(orderId, "Cancelled");
          if (updated) toast.info(`${orderId} cancelled`);
        }}
      />
      <PageHeader
        title="Lab Orders"

        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Orders" },
        ]}
        actions={[
          ...(canManageOrders
            ? [
                { label: "Export", icon: Download, onClick: handleExport, variant: "outline" as const },
                { label: "New Order", icon: Plus, onClick: () => navigateTo("/lab/orders/create"), variant: "primary" as const },
              ]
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
          <StatCard label="Pending" value={stats.pending.toString()} color={stats.pending > 0 ? "#f59e0b" : undefined} />
          <StatCard label="In Progress" value={stats.processing.toString()} color={stats.processing > 0 ? "#8b5cf6" : undefined} />
          <StatCard label="Completed Today" value={stats.completedToday.toString()} color="#10b981" />
          <StatCard label="Today's Revenue" value={formatCurrency(stats.revenueToday)} color="var(--brand-primary)" />
        </div>

        <DataTable
          columns={columns}
          data={filteredOrders}
          onTableReady={setTable}
          onRowClick={handleQuickView}
          mobileCard={(o) => {
            const stCfg = orderStatusConfig[o.status];
            const prCfg = priorityConfig[o.priority];
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => handleQuickView(o)}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{o.patientName}</p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{joinRefs([o.id, `${o.tests.length} test${o.tests.length > 1 ? "s" : ""}`])}</p>
                  </div>
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0 shrink-0"
                    style={{ backgroundColor: stCfg.bg, color: stCfg.color, fontWeight: 500 }}
                  >
                    {o.status}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    <span>{o.doctorName}</span>
                    <Badge
                      className="text-[0.5625rem] border-0 px-1 py-0"
                      style={{ backgroundColor: prCfg.bg, color: prCfg.color, fontWeight: 500 }}
                    >
                      {o.priority}
                    </Badge>
                    <span>{formatCurrency(o.totalAmount)}</span>
                  </div>
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{formatDate(o.orderDate)}</span>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <FlaskConical className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">No lab orders found</p>
            </div>
          }
        />
      </div>
      )}

      {/* ═══════════ Quick View Sheet ═══════════ */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-md !gap-0 !p-0 overflow-hidden">
          {!quickViewOrder && (
            <SheetHeader variant="brand">
              <SheetTitle>Lab order quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewOrder && (() => {
            const o = quickViewOrder;
            const sCfg = orderStatusConfig[o.status];
            const pCfg = priorityConfig[o.priority];
            const hasResults = o.tests.some(hasReportedResult);
            const abnormalCount = o.tests.reduce((count, t) => {
              if (!t.results) return count;
              return count + t.results.filter((r) => r.flag !== "Normal").length;
            }, 0);

            return (
              <div className="flex flex-col h-full overflow-hidden">
                {/* Header */}
                <SheetHeader variant="brand">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}>
                        <FlaskConical className="w-5 h-5 text-white/90" />
                      </div>
                      <div className="min-w-0">
                        <SheetTitle className="truncate">{displayRef(o.id)}</SheetTitle>
                        <SheetDescription>{o.patientName} · {o.patientAge ?? "—"}y/{(o.patientGender ?? "—")[0]}</SheetDescription>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge variant="outline" className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`} style={{ color: pCfg.color, fontWeight: 500 }}>
                        {o.priority}
                      </Badge>
                      <Badge variant="outline" className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`} style={{ color: sCfg.color, fontWeight: 500 }}>
                        {o.status}
                      </Badge>
                    </div>
                  </div>
                </SheetHeader>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {/* Amount */}
                  <div className="text-center p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                    <div className="text-2xl" style={{ fontWeight: 700, color: "var(--brand-primary)" }}>{formatCurrency(o.totalAmount)}</div>
                    <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider mt-1" style={{ fontWeight: 500 }}>
                      Total Amount
                    </div>
                  </div>

                  {/* Stats Grid */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: "Tests", value: `${o.tests.length}` },
                      { label: "Payment", value: o.paymentStatus },
                      { label: "Abnormal", value: hasResults ? `${abnormalCount}` : "—" },
                    ].map((s) => (
                      <div key={s.label} className="text-center p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                        <div className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{s.value}</div>
                        <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{s.label}</div>
                      </div>
                    ))}
                  </div>

                  {/* Order Info */}
                  <div className="space-y-2">
                    <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>Order Info</h4>
                    {[
                      { label: "Doctor", value: o.doctorName },
                      { label: "Order Date", value: formatDate(o.orderDate) },
                      { label: "Sample ID", value: o.sampleId || "Not collected" },
                      { label: "Collected By", value: o.collectedBy || "—" },
                    ].map((item) => (
                      <div key={item.label} className="flex items-start gap-2.5 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                        <div>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</p>
                          <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Tests */}
                  <div className="space-y-2">
                    <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                      Tests ({o.tests.length})
                    </h4>
                    <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                      {o.tests.map((t, idx) => {
                        const tsCfg = orderStatusConfig[t.status];
                        const tAbnormal = t.results?.filter((r) => r.flag !== "Normal").length || 0;
                        return (
                          <div key={idx} className="px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                            <div className="flex items-center justify-between">
                              <div className="min-w-0">
                                <p className="text-xs text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{t.testName}</p>
                                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{t.shortName} · {formatCurrency(t.price)}</p>
                              </div>
                              <div className="flex items-center gap-1.5 shrink-0 ml-2">
                                {tAbnormal > 0 && (
                                  <Badge variant="outline" className="text-[0.5625rem] border-0 px-1.5 py-0" style={{ backgroundColor: "rgba(239,68,68,0.1)", color: "#ef4444", fontWeight: 600 }}>
                                    {tAbnormal} abnormal
                                  </Badge>
                                )}
                                <Badge variant="outline" className="text-[0.5625rem] border-0 px-1.5 py-0" style={{ backgroundColor: tsCfg.bg, color: tsCfg.color, fontWeight: 500 }}>
                                  {t.status}
                                </Badge>
                              </div>
                            </div>
                            {/* Inline results preview */}
                            {t.results && t.results.length > 0 && (
                              <div className="mt-2 space-y-1">
                                {t.results.slice(0, 3).map((r, ri) => (
                                  <div key={ri} className="flex items-center justify-between text-[0.625rem]">
                                    <span className="text-gray-500 dark:text-zinc-400">{r.paramName}</span>
                                    <span
                                      style={{
                                        fontWeight: 600,
                                        color: LAB_FLAG_COLOR[asLabFlag(r.flag)],
                                      }}
                                    >
                                      {r.value} {r.unit}
                                    </span>
                                  </div>
                                ))}
                                {t.results.length > 3 && (
                                  <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">+{t.results.length - 3} more parameters</p>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Clinical Notes */}
                  {o.clinicalNotes && (
                    <div className="space-y-2">
                      <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>Clinical Notes</h4>
                      <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                        <p className="text-xs text-gray-700 dark:text-zinc-300 leading-relaxed">{o.clinicalNotes}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Footer */}
                <div className="shrink-0 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 py-3">
                  <div className="flex gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => {
                        setIsQuickViewOpen(false);
                        navigateTo(`/lab/orders/${o.id}`);
                      }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Full Details
                    </Button>
                    {canManageOrders && o.status === "Pending" && (
                      <Button
                        size="sm"
                        className="flex-1 gap-1.5"
                        style={{ backgroundColor: "var(--brand-primary)" }}
                        onClick={async () => {
                          const updated = await mutateOrderStatus(o.id, "Sample Collected");
                          if (updated) {
                            toast.success(`Sample collected for ${o.id}`);
                            setIsQuickViewOpen(false);
                          }
                        }}
                      >
                        <TestTubes className="w-3.5 h-3.5" /> Collect Sample
                      </Button>
                    )}
                    {canManageOrders && o.status === "Sample Collected" && (
                      <Button
                        size="sm"
                        className="flex-1 gap-1.5"
                        style={{ backgroundColor: "#8b5cf6" }}
                        onClick={async () => {
                          const updated = await mutateOrderStatus(o.id, "Processing");
                          if (updated) {
                            toast.success(`${o.id} sent to processing`);
                            setIsQuickViewOpen(false);
                          }
                        }}
                      >
                        <FlaskConical className="w-3.5 h-3.5" /> Process
                      </Button>
                    )}
                    {canManageOrders && o.status === "Completed" && (
                      <Button
                        size="sm"
                        className="flex-1 gap-1.5"
                        style={{ backgroundColor: "#10b981" }}
                        onClick={async () => {
                          const updated = await mutateOrderStatus(o.id, "Delivered");
                          if (updated) {
                            toast.success(`${o.id} delivered`);
                            setIsQuickViewOpen(false);
                          }
                        }}
                      >
                        <Send className="w-3.5 h-3.5" /> Deliver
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

function StatCard({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600, color }}>{value}</div>
      <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{label}</div>
    </div>
  );
}




