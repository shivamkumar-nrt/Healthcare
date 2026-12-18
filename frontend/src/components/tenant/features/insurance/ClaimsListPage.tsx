"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  XCircle,
  Clock,
  FileText,
  Shield,
  CircleDollarSign,
  RotateCcw,
} from "lucide-react";
import type { ColumnDef, SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { QuickViewClaim } from "@/components/tenant/features/insurance/components/QuickViewClaim";
import { ClaimStatusBadge } from "@/components/tenant/features/insurance/components/ClaimStatusBadge";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  insuranceClaimsService,
  type InsuranceClaim,
  type InsuranceClaimSummary,
} from "@/services/insurance-claims.service";
import {
  CLAIM_STATUS_LABELS,
  CLAIM_STATUSES,
  CLAIM_TYPE_LABELS,
  CLAIM_TYPES,
  formatClaimDate,
  formatClaimType,
  formatRupees,
  formatRupeesCompact,
} from "./insurance-claims.helpers";

/** Table column ids that the API can sort by, mapped to its sort keys. */
const SORT_KEYS: Record<string, string> = {
  claimNumber: "claimNumber",
  insurerName: "insurerName",
  claimedAmount: "claimedAmount",
  status: "status",
  submittedAt: "submittedAt",
};

export function ClaimsListPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();
  const { can } = useAuth();
  const canCreate = can("insurance.claims", "create");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("all");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [pageSize, setPageSize] = useState(10);
  const [currentPage, setCurrentPage] = useState(1);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [rows, setRows] = useState<InsuranceClaim[]>([]);
  const [summary, setSummary] = useState<InsuranceClaimSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [quickViewClaim, setQuickViewClaim] = useState<InsuranceClaim | null>(null);
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 350);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Any filter change starts again from the first page.
  useEffect(() => {
    setCurrentPage(1);
  }, [debouncedSearch, statusFilter, typeFilter, fromDate, toDate, pageSize]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const sort = sorting[0];
      const [page, totals] = await Promise.all([
        insuranceClaimsService.list({
          search: debouncedSearch,
          status: statusFilter,
          claimType: typeFilter === "all" ? undefined : typeFilter,
          fromDate,
          toDate,
          page: currentPage,
          limit: pageSize,
          sortBy:
            sort && SORT_KEYS[sort.id]
              ? `${SORT_KEYS[sort.id]}:${sort.desc ? "DESC" : "ASC"}`
              : "createdAt:DESC",
        }),
        insuranceClaimsService.summary(),
      ]);
      setRows(page.data);
      setTotalRows(page.meta.totalItems ?? page.data.length);
      setTotalPages(Math.max(1, page.meta.totalPages ?? 1));
      setSummary(totals);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load claims");
    } finally {
      setLoading(false);
    }
  }, [currentPage, debouncedSearch, fromDate, pageSize, sorting, statusFilter, toDate, typeFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearch("");
    setStatusFilter("all");
    setTypeFilter("all");
    setFromDate("");
    setToDate("");
    setCurrentPage(1);
  };

  const openQuickView = (claim: InsuranceClaim) => {
    setQuickViewClaim(claim);
    setIsQuickViewOpen(true);
  };

  const columns: ColumnDef<InsuranceClaim>[] = [
    {
      id: "claimNumber",
      accessorKey: "claimNumber",
      header: "Claim #",
      cell: ({ row }) => (
        <div>
          <span className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
            {row.original.claimNumber}
          </span>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{formatClaimType(row.original.claimType)}</p>
        </div>
      ),
    },
    {
      id: "patientName",
      accessorKey: "patientName",
      header: "Patient",
      enableSorting: false,
      cell: ({ row }) => (
        <div>
          <span className="text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
            {row.original.patientName}
          </span>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{row.original.policyNumber}</p>
        </div>
      ),
    },
    {
      id: "insurerName",
      accessorKey: "insurerName",
      header: "Insurer / TPA",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-900 dark:text-white">{row.original.insurerName}</span>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{row.original.tpaName ?? "—"}</p>
        </div>
      ),
    },
    {
      id: "diagnosis",
      accessorKey: "diagnosis",
      header: "Diagnosis",
      enableSorting: false,
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400 max-w-[200px] truncate block">
          {row.original.diagnosis ?? "—"}
        </span>
      ),
    },
    {
      id: "claimedAmount",
      accessorKey: "claimedAmount",
      header: "Claim Amt",
      cell: ({ row }) => (
        <div className="text-right">
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
            {formatRupees(row.original.claimedAmount)}
          </span>
          {row.original.approvedAmount !== null && (
            <p className="text-[0.6875rem] text-green-600 dark:text-green-400">
              Appr: {formatRupees(row.original.approvedAmount)}
            </p>
          )}
        </div>
      ),
    },
    {
      id: "status",
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => <ClaimStatusBadge status={row.original.status} />,
    },
    {
      id: "submittedAt",
      accessorKey: "submittedAt",
      header: "Submitted",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {row.original.submittedAt ? formatClaimDate(row.original.submittedAt) : "Not submitted"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      enableSorting: false,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-gray-400 dark:text-zinc-500"
              onClick={(e) => e.stopPropagation()}
              aria-label={`Actions for ${row.original.claimNumber}`}
            >
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
            <DropdownMenuItem
              className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => {
                e.stopPropagation();
                openQuickView(row.original);
              }}
            >
              <Eye className="w-4 h-4 mr-2" /> Quick View
            </DropdownMenuItem>
            <DropdownMenuItem
              className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => {
                e.stopPropagation();
                navigateTo(`/insurance/claims/${row.original.id}`);
              }}
            >
              <FileText className="w-4 h-4 mr-2" /> View Details
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  const hasActiveFilters =
    Boolean(searchQuery) || statusFilter !== "all" || typeFilter !== "all" || Boolean(fromDate) || Boolean(toDate);

  const filterPanel = (
    <Card className="p-4">
      <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search claim #, patient, insurer..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {CLAIM_STATUSES.map((status) => (
              <SelectItem key={status} value={status}>{CLAIM_STATUS_LABELS[status]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={typeFilter} onValueChange={setTypeFilter}>
          <SelectTrigger className="h-9 text-sm">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            {CLAIM_TYPES.map((type) => (
              <SelectItem key={type} value={type}>{CLAIM_TYPE_LABELS[type]}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Input
            type="date"
            aria-label="Created from"
            value={fromDate}
            max={toDate || undefined}
            onChange={(e) => setFromDate(e.target.value)}
            className="h-9 text-sm"
          />
          <Input
            type="date"
            aria-label="Created to"
            value={toDate}
            min={fromDate || undefined}
            onChange={(e) => setToDate(e.target.value)}
            className="h-9 text-sm"
          />
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9 shrink-0"
            onClick={resetFilters}
            disabled={!hasActiveFilters}
            title="Reset filters"
            aria-label="Reset filters"
          >
            <RotateCcw className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </Card>
  );

  const mobileCard = (claim: InsuranceClaim) => (
    <div
      className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 cursor-pointer hover:border-gray-300 dark:hover:border-zinc-700 transition-colors"
      onClick={() => openQuickView(claim)}
    >
      <div className="flex items-start justify-between mb-3">
        <div>
          <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            {claim.claimNumber}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400">{claim.patientName}</p>
        </div>
        <ClaimStatusBadge status={claim.status} />
      </div>
      <p className="text-xs text-gray-600 dark:text-zinc-400 mb-2 truncate">{claim.diagnosis ?? "—"}</p>
      <div className="flex items-center justify-between text-xs">
        <span className="text-gray-500 dark:text-zinc-500">{claim.insurerName}</span>
        <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          {formatRupees(claim.claimedAmount)}
        </span>
      </div>
    </div>
  );

  const rejectedCount = summary?.rejectedCount ?? 0;

  return (
    <>
      <PageHeader
        title="Insurance Claims"
        actions={
          canCreate
            ? [
                {
                  label: "New Claim",
                  icon: Plus,
                  onClick: () => navigateTo("/insurance/claims/create"),
                  variant: "primary",
                },
              ]
            : []
        }
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={load}
        isReloading={loading}
        reloadTooltip="Refresh"
      />

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        {/* KPI Cards */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
          {[
            { label: "Total Claims", value: String(summary?.totalClaims ?? 0), icon: FileText, sub: "All time" },
            { label: "Pending Amount", value: formatRupeesCompact(summary?.pendingAmount ?? 0), icon: Clock, sub: "In process" },
            { label: "Settled Amount", value: formatRupeesCompact(summary?.settledAmount ?? 0), icon: CircleDollarSign, sub: "Received" },
            { label: "Rejected", value: String(rejectedCount), icon: XCircle, sub: "Claims", isAlert: rejectedCount > 0 },
          ].map((kpi) => (
            <Card key={kpi.label} className={`p-4 bg-white dark:bg-black border-gray-200 dark:border-zinc-800 ${kpi.isAlert ? "border-red-200 dark:border-red-800" : ""}`}>
              <div className="flex items-start justify-between">
                <div>
                  <p className="text-xs text-gray-500 dark:text-zinc-400">{kpi.label}</p>
                  <p className={`text-2xl mt-1 ${kpi.isAlert ? "text-red-500" : "text-gray-900 dark:text-white"}`} style={{ fontWeight: 700 }}>
                    {kpi.value}
                  </p>
                  <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500 mt-0.5">{kpi.sub}</p>
                </div>
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${kpi.isAlert ? "bg-red-100 dark:bg-red-900/20" : "bg-gray-100 dark:bg-zinc-900"}`}>
                  <kpi.icon className={`w-5 h-5 ${kpi.isAlert ? "text-red-500" : "text-gray-600 dark:text-zinc-400"}`} />
                </div>
              </div>
            </Card>
          ))}
        </div>

        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          loadingText="Refreshing claims..."
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={mobileCard}
          onRowClick={openQuickView}
          emptyState={
            <div className="text-center py-12">
              <Shield className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No claims found</p>
            </div>
          }
        />
      </div>

      <QuickViewClaim
        claim={quickViewClaim}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
        onViewFull={(id) => navigateTo(`/insurance/claims/${id}`)}
      />
    </>
  );
}
