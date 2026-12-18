"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useState, useMemo } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  CheckCircle,
  XCircle,
  Clock,
  AlertTriangle,
  Download,
  Shield,
  FileCheck,
  TimerOff,
  Ban,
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
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";

import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { preAuthData, type PreAuthRequest } from "@/components/tenant/features/insurance/data/insurance";

const statusConfig: Record<string, { bg: string; text: string; icon: any }> = {
  Pending: { bg: "bg-amber-500/10 border-amber-200 dark:border-amber-800", text: "text-amber-600 dark:text-amber-400", icon: Clock },
  Approved: { bg: "bg-green-500/10 border-green-200 dark:border-green-800", text: "text-green-600 dark:text-green-400", icon: CheckCircle },
  "Partially Approved": { bg: "bg-teal-500/10 border-teal-200 dark:border-teal-800", text: "text-teal-600 dark:text-teal-400", icon: FileCheck },
  Rejected: { bg: "bg-red-500/10 border-red-200 dark:border-red-800", text: "text-red-500 dark:text-red-400", icon: XCircle },
  Expired: { bg: "bg-gray-500/10 border-gray-200 dark:border-zinc-700", text: "text-gray-500 dark:text-zinc-400", icon: TimerOff },
  Cancelled: { bg: "bg-gray-500/10 border-gray-200 dark:border-zinc-700", text: "text-gray-500 dark:text-zinc-400", icon: Ban },
};

export function PreAuthListPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filteredData = useMemo(() => {
    return preAuthData.filter((pa) => {
      const matchesSearch = !searchQuery ||
        pa.requestNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
        pa.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        pa.procedureName.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === "all" || pa.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [searchQuery, statusFilter]);

  const columns: ColumnDef<PreAuthRequest, any>[] = [
    {
      accessorKey: "requestNumber",
      header: "Request #",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
          {row.original.requestNumber}
        </span>
      ),
    },
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{row.original.patientName}</span>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{row.original.policyNumber}</p>
        </div>
      ),
    },
    {
      accessorKey: "procedureName",
      header: "Procedure",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400 max-w-[200px] truncate block">
          {row.original.procedureName}
        </span>
      ),
    },
    {
      accessorKey: "insuranceProvider",
      header: "Insurer / TPA",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-900 dark:text-white">{row.original.insuranceProvider}</span>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{row.original.tpaName}</p>
        </div>
      ),
    },
    {
      accessorKey: "estimatedCost",
      header: "Est. Cost",
      cell: ({ row }) => (
        <div className="text-right">
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
            {"\u20B9"}{row.original.estimatedCost.toLocaleString("en-IN")}
          </span>
          {row.original.approvedAmount !== null && (
            <p className="text-[0.6875rem] text-green-600 dark:text-green-400">
              Appr: {"\u20B9"}{row.original.approvedAmount.toLocaleString("en-IN")}
            </p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const config = statusConfig[row.original.status];
        const Icon = config?.icon || Clock;
        return (
          <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${config?.bg || ""} ${config?.text || ""}`}>
            <Icon className="w-3 h-3 mr-1" />
            {row.original.status}
          </Badge>
        );
      },
    },
    {
      accessorKey: "validTill",
      header: "Valid Till",
      cell: ({ row }) => {
        const valid = row.original.validTill;
        const isExpired = valid && new Date(valid) < new Date();
        return (
          <span className={`text-sm ${isExpired ? "text-red-500" : "text-gray-600 dark:text-zinc-400"}`}>
            {valid ? new Date(valid).toLocaleDateString("en-IN", { day: "2-digit", month: "short" }) : "\u2014"}
          </span>
        );
      },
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
            >
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
            <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => { e.stopPropagation(); toast.info(`Viewing ${row.original.requestNumber}`); }}>
              <Eye className="w-4 h-4 mr-2" /> View Details
            </DropdownMenuItem>
            <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => { e.stopPropagation(); toast.success("Exported"); }}>
              <Download className="w-4 h-4 mr-2" /> Export
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search pre-auth..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9 h-9 text-sm" />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {Object.keys(statusConfig).map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  const mobileCard = (pa: PreAuthRequest) => {
    const config = statusConfig[pa.status];
    const Icon = config?.icon || Clock;
    return (
      <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950">
        <div className="flex items-start justify-between mb-2">
          <div>
            <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{pa.requestNumber}</p>
            <p className="text-xs text-gray-500 dark:text-zinc-400">{pa.patientName}</p>
          </div>
          <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${config?.bg || ""} ${config?.text || ""}`}>
            <Icon className="w-3 h-3 mr-1" />{pa.status}
          </Badge>
        </div>
        <p className="text-xs text-gray-600 dark:text-zinc-400 mb-2 truncate">{pa.procedureName}</p>
        <div className="flex items-center justify-between text-xs">
          <span className="text-gray-500 dark:text-zinc-500">{pa.insuranceProvider}</span>
          <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{"\u20B9"}{pa.estimatedCost.toLocaleString("en-IN")}</span>
        </div>
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title="Pre-Authorization"
        actions={[
          { label: "New Pre-Auth", icon: Plus, onClick: () => toast.info("Create pre-auth form"), variant: "primary" },
        ]}
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable columns={columns} data={filteredData} mobileCard={mobileCard} emptyState={
          <div className="text-center py-12">
            <Shield className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
            <p className="text-gray-600 dark:text-zinc-400">No pre-auth requests found</p>
          </div>
        } />
      </div>
    </>
  );
}




