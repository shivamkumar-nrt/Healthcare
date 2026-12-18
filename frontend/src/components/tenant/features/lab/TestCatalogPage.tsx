"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useEffect, useState, useMemo } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  Edit,
  Download,
  FlaskConical,
  ExternalLink,
  Clock,
  TestTubes,
  IndianRupee,
  Zap,
  Home,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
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
import { labService, LabTest } from "@/services/lab.service";
import { useAuth } from "@/contexts/AuthContext";

export function TestCatalogPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  // lab.controller.ts: test create/update/status and the export are all
  // tenant:diagnostics.laboratory:orders.
  const canManageTests = can("diagnostics.laboratory", "orders");

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [tests, setTests] = useState<LabTest[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [table, setTable] = useState<Table<LabTest> | null>(null);
  const [quickViewTest, setQuickViewTest] = useState<LabTest | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadTests = async () => {
      const startedAt = Date.now();
      try {
        const [testResponse, categoryResponse] = await Promise.all([
          labService.listTests({ limit: 200 }),
          labService.listCategories(),
        ]);
        setTests(testResponse.data);
        setCategories(categoryResponse);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to load tests");
      } finally {
        const remaining = LAB_SHIMMER_MIN_VISIBLE_MS - (Date.now() - startedAt);
        window.setTimeout(() => setLoading(false), Math.max(0, remaining));
      }
    };

    void loadTests();
  }, []);

  const handleQuickView = (test: LabTest) => {
    setQuickViewTest(test);
    setIsQuickViewOpen(true);
  };

  const handleExport = async () => {
    try {
      await labService.downloadTestsExport({
        search: searchQuery,
        category: categoryFilter,
        type: typeFilter,
        limit: 10000,
      });
      toast.success("Tests exported!");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to export tests");
    }
  };

  const filteredTests = useMemo(() => {
    return tests.filter((t) => {
      const q = searchQuery.toLowerCase();
      const matchesSearch =
        !searchQuery ||
        t.name.toLowerCase().includes(q) ||
        t.shortName.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q);
      const matchesCat = categoryFilter === "all" || t.category === categoryFilter;
      const matchesType =
        typeFilter === "all" ||
        (typeFilter === "panel" && t.isPanel) ||
        (typeFilter === "individual" && !t.isPanel);
      return matchesSearch && matchesCat && matchesType;
    });
  }, [searchQuery, categoryFilter, typeFilter, tests]);

  const formatCurrency = (n: number) =>
    "₹" + n.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 0 });

  const stats = useMemo(() => {
    const total = tests.length;
    const active = tests.filter((t) => t.isActive).length;
    const panels = tests.filter((t) => t.isPanel).length;
    const avgPrice = total > 0 ? Math.round(tests.reduce((s, t) => s + t.price, 0) / total) : 0;
    return { total, active, panels, avgPrice };
  }, [tests]);

  const columns: ColumnDef<LabTest, any>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Test Name",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <div>
              <button
                onClick={(e) => { e.stopPropagation(); navigateTo(`/lab/tests/${t.id}`); }}
                className="text-sm text-gray-900 dark:text-white hover:underline"
                style={{ fontWeight: 600 }}
              >
                {t.name}
              </button>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{t.shortName}</span>
                {t.isPanel && (
                  <Badge
                    variant="outline"
                    className="text-[0.5625rem] border-0 px-1.5 py-0"
                    style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 10%, transparent)", color: "var(--brand-primary)", fontWeight: 600 }}
                  >
                    Panel
                  </Badge>
                )}
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{row.original.category}</span>
        ),
      },
      {
        accessorKey: "sampleType",
        header: "Sample",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-300">{row.original.sampleType}</span>
        ),
      },
      {
        accessorKey: "tatHours",
        header: "TAT",
        cell: ({ row }) => {
          const h = row.original.tatHours;
          return (
            <span className="text-xs text-gray-600 dark:text-zinc-300">
              {h < 24 ? `${h}h` : `${h / 24}d`}
            </span>
          );
        },
      },
      {
        accessorKey: "price",
        header: "Price",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {formatCurrency(row.original.price)}
          </span>
        ),
      },
      {
        accessorKey: "parameters",
        header: "Parameters",
        cell: ({ row }) => {
          const t = row.original;
          if (t.isPanel) {
            return <span className="text-xs text-gray-500 dark:text-zinc-400">{t.panelTests?.length || 0} tests</span>;
          }
          return <span className="text-xs text-gray-500 dark:text-zinc-400">{t.parameters.length}</span>;
        },
      },
      {
        accessorKey: "isActive",
        header: "Status",
        cell: ({ row }) => {
          const active = row.original.isActive;
          return (
            <Badge
              variant="outline"
              className="text-[0.6875rem] border-0 px-2"
              style={{
                backgroundColor: active ? "rgba(16,185,129,0.12)" : "rgba(107,114,128,0.12)",
                color: active ? "#10b981" : "#6b7280",
                fontWeight: 500,
              }}
            >
              {active ? "Active" : "Inactive"}
            </Badge>
          );
        },
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => {
          const t = row.original;
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                  <MoreHorizontal className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-48">
                <DropdownMenuItem onClick={() => handleQuickView(t)}>
                  <Eye className="w-3.5 h-3.5 mr-2" /> Quick View
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigateTo(`/lab/tests/${t.id}`)}>
                  <ExternalLink className="w-3.5 h-3.5 mr-2" /> Full Details
                </DropdownMenuItem>
                {canManageTests && (
                  <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigateTo(`/lab/tests/${t.id}/edit`)}>
                  <Edit className="w-3.5 h-3.5 mr-2" /> Edit
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={async () => {
                    try {
                      const updated = await labService.updateTestStatus(t.id, !t.isActive);
                      setTests((current) =>
                        current.map((entry) => (entry.id === updated.id ? updated : entry)),
                      );
                      toast.success(updated.isActive ? `${t.shortName} activated` : `${t.shortName} deactivated`);
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : "Failed to update test status");
                    }
                  }}
                >
                  <Zap className="w-3.5 h-3.5 mr-2" /> {t.isActive ? "Deactivate" : "Activate"}
                </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [navigateTo, canManageTests]
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search test name, code..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full md:w-[180px] h-9 text-sm">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            {categories.map((c) => (
              <SelectItem key={c} value={c}>{c}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="individual">Individual</SelectItem>
            <SelectItem value="panel">Panel</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Test Catalog"
        breadcrumbs={[
          { label: "Lab & Diagnostics", onClick: () => navigateTo("/lab/dashboard") },
          { label: "Report Settings", onClick: () => navigateTo("/lab/report-settings") },
          { label: "Test Catalog" },
        ]}
        actions={[
          ...(canManageTests
            ? [
                { label: "Export", icon: Download, onClick: handleExport, variant: "outline" as const },
                { label: "Add Test", icon: Plus, onClick: () => navigateTo("/lab/tests/create"), variant: "primary" as const },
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
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <StatCard label="Total Tests" value={stats.total.toString()} />
          <StatCard label="Active" value={stats.active.toString()} color="#10b981" />
          <StatCard label="Panels" value={stats.panels.toString()} color="var(--brand-primary)" />
          <StatCard label="Avg Price" value={formatCurrency(stats.avgPrice)} />
        </div>

        <DataTable
          columns={columns}
          data={filteredTests}
          onTableReady={setTable}
          onRowClick={handleQuickView}
          mobileCard={(t) => (
            <Card
              className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
              onClick={() => handleQuickView(t)}
            >
              <div className="flex items-start justify-between gap-2 mb-1.5">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{t.name}</p>
                  <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{t.shortName} · {t.category}</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {t.isPanel && (
                    <Badge className="text-[0.5625rem] border-0 px-1 py-0" style={{ backgroundColor: "color-mix(in srgb, var(--brand-primary) 12%, transparent)", color: "var(--brand-primary)", fontWeight: 500 }}>Panel</Badge>
                  )}
                  <Badge
                    className="text-[0.625rem] border-0 px-1.5 py-0"
                    style={{
                      backgroundColor: t.isActive ? "rgba(16,185,129,0.12)" : "rgba(107,114,128,0.12)",
                      color: t.isActive ? "#10b981" : "#6b7280", fontWeight: 500,
                    }}
                  >
                    {t.isActive ? "Active" : "Inactive"}
                  </Badge>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                <span style={{ fontWeight: 600, color: "var(--brand-primary)" }}>{formatCurrency(t.price)}</span>
                <span>{t.sampleType} · TAT: {t.tatHours < 24 ? `${t.tatHours}h` : `${t.tatHours / 24}d`}</span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="text-center py-12">
              <FlaskConical className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400">No tests found</p>
            </div>
          }
        />
      </div>
      )}

      {/* ═══════════ Quick View Sheet ═══════════ */}
      <Sheet open={isQuickViewOpen} onOpenChange={setIsQuickViewOpen}>
        <SheetContent className="w-full sm:max-w-md !gap-0 !p-0 overflow-hidden">
          {!quickViewTest && (
            <SheetHeader variant="brand">
              <SheetTitle>Test quick view</SheetTitle>
            </SheetHeader>
          )}

          {quickViewTest && (() => {
            const t = quickViewTest;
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
                        <SheetTitle className="truncate">
                          {t.name}
                        </SheetTitle>
                        <SheetDescription>{t.shortName} · {t.category}</SheetDescription>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {t.isPanel && (
                        <Badge variant="outline" className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`} style={{ color: "var(--brand-primary)", fontWeight: 600 }}>
                          Panel
                        </Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={`text-[0.625rem] border-0 ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
                        style={{
                          color: t.isActive ? "#10b981" : "#6b7280",
                          fontWeight: 500,
                        }}
                      >
                        {t.isActive ? "Active" : "Inactive"}
                      </Badge>
                    </div>
                  </div>
                </SheetHeader>

                {/* Scrollable Body */}
                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {/* Price */}
                  <div className="text-center p-4 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                    <div className="text-2xl" style={{ fontWeight: 700, color: "var(--brand-primary)" }}>
                      {formatCurrency(t.price)}
                    </div>
                    <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider mt-1" style={{ fontWeight: 500 }}>
                      MRP
                    </div>
                  </div>

                  {/* Stats Grid */}
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { label: "Cost", value: formatCurrency(t.cost) },
                      { label: "TAT", value: t.tatHours < 24 ? `${t.tatHours}h` : `${t.tatHours / 24}d` },
                      { label: t.isPanel ? "Tests" : "Params", value: t.isPanel ? `${t.panelTests?.length || 0}` : `${t.parameters.length}` },
                    ].map((s) => (
                      <div key={s.label} className="text-center p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-100 dark:border-zinc-800">
                        <div className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{s.value}</div>
                        <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{s.label}</div>
                      </div>
                    ))}
                  </div>

                  {/* Details */}
                  <div className="space-y-2">
                    <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>Details</h4>
                    {[
                      { icon: TestTubes, label: "Sample Type", value: `${t.sampleType} — ${t.sampleVolume}` },
                      { icon: FlaskConical, label: "Container", value: t.containerType },
                      { icon: Clock, label: "Department", value: t.department },
                      { icon: Home, label: "Home Collection", value: t.homeCollection ? "Available" : "Not Available" },
                    ].map((item) => (
                      <div key={item.label} className="flex items-start gap-2.5 p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                        <item.icon className="w-3.5 h-3.5 text-gray-400 mt-0.5 shrink-0" />
                        <div>
                          <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{item.label}</p>
                          <p className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{item.value}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Flags */}
                  <div className="flex gap-2 flex-wrap">
                    {t.fastingRequired && (
                      <Badge variant="outline" className="text-[0.625rem] border-0" style={{ backgroundColor: "rgba(245,158,11,0.1)", color: "#f59e0b", fontWeight: 500 }}>
                        Fasting Required
                      </Badge>
                    )}
                    {t.homeCollection && (
                      <Badge variant="outline" className="text-[0.625rem] border-0" style={{ backgroundColor: "rgba(16,185,129,0.1)", color: "#10b981", fontWeight: 500 }}>
                        Home Collection
                      </Badge>
                    )}
                    <Badge variant="outline" className="text-[0.625rem] border-gray-200 dark:border-zinc-700">
                      {t.reportFormat}
                    </Badge>
                  </div>

                  {/* Panel Tests */}
                  {t.isPanel && t.panelTests && (
                    <div className="space-y-2">
                      <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                        Included Tests ({t.panelTests.length})
                      </h4>
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                        {t.panelTests.map((tid) => {
                          const pt = tests.find((lt) => lt.id === tid);
                          if (!pt) return null;
                          return (
                            <div key={tid} className="flex items-center justify-between px-3 py-2.5 border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                              <div className="min-w-0">
                                <p className="text-xs text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{pt.name}</p>
                                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{pt.shortName}</p>
                              </div>
                              <span className="text-xs text-gray-500 dark:text-zinc-400 shrink-0 ml-3">{formatCurrency(pt.price)}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Parameters */}
                  {!t.isPanel && t.parameters.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>
                        Parameters ({t.parameters.length})
                      </h4>
                      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden">
                        {t.parameters.map((p, idx) => (
                          <div key={idx} className="flex items-center justify-between px-3 py-2 border-b border-gray-100 dark:border-zinc-800/50 last:border-0">
                            <div className="min-w-0">
                              <p className="text-xs text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{p.name}</p>
                              {p.unit && <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{p.unit}</p>}
                            </div>
                            <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 shrink-0 ml-3">{p.refRangeMale}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Instructions */}
                  {t.instructions && (
                    <div className="space-y-2">
                      <h4 className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500" style={{ fontWeight: 600 }}>Instructions</h4>
                      <div className="p-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900">
                        <p className="text-xs text-gray-700 dark:text-zinc-300 leading-relaxed">{t.instructions}</p>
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
                        navigateTo(`/lab/tests/${t.id}`);
                      }}
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Full Details
                    </Button>
                    {canManageTests && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="flex-1 gap-1.5"
                      onClick={() => {
                        setIsQuickViewOpen(false);
                        navigateTo(`/lab/tests/${t.id}/edit`);
                      }}
                    >
                      <Edit className="w-3.5 h-3.5" /> Edit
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




