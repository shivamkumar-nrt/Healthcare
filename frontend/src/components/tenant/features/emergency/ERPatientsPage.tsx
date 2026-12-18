"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
// @ts-nocheck
import { useState, useMemo } from "react";
import {
  Search,
  MoreHorizontal,
  Eye,
  Plus,
  Clock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Activity,
  Siren,
  LogOut,
  BedDouble,
  Ban,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { erPatientsData, triageLevelConfig, type ERPatient } from "@/components/tenant/features/emergency/data/emergency";

const statusConfig: Record<string, { bg: string; text: string; icon: any }> = {
  Waiting: { bg: "bg-red-500/10 border-red-200 dark:border-red-800", text: "text-red-500 dark:text-red-400", icon: Clock },
  "Under Treatment": { bg: "bg-amber-500/10 border-amber-200 dark:border-amber-800", text: "text-amber-600 dark:text-amber-400", icon: Activity },
  Stabilized: { bg: "bg-green-500/10 border-green-200 dark:border-green-800", text: "text-green-600 dark:text-green-400", icon: CheckCircle },
  Admitted: { bg: "bg-blue-500/10 border-blue-200 dark:border-blue-800", text: "text-blue-600 dark:text-blue-400", icon: BedDouble },
  Discharged: { bg: "bg-gray-500/10 border-gray-200 dark:border-zinc-700", text: "text-gray-500 dark:text-zinc-400", icon: LogOut },
  LAMA: { bg: "bg-orange-500/10 border-orange-200 dark:border-orange-800", text: "text-orange-600 dark:text-orange-400", icon: Ban },
  Expired: { bg: "bg-red-500/10 border-red-200 dark:border-red-800", text: "text-red-700 dark:text-red-300", icon: XCircle },
  "Referred Out": { bg: "bg-purple-500/10 border-purple-200 dark:border-purple-800", text: "text-purple-600 dark:text-purple-400", icon: LogOut },
};

export function ERPatientsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  const filteredData = useMemo(() => {
    return erPatientsData.filter((p) => {
      const matchesSearch = !searchQuery ||
        p.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.registrationNumber.toLowerCase().includes(searchQuery.toLowerCase());
      const matchesStatus = statusFilter === "all" || p.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [searchQuery, statusFilter]);

  const columns: ColumnDef<ERPatient, any>[] = [
    {
      id: "triage",
      header: "",
      cell: ({ row }) => (
        <div className="w-3 h-3 rounded-full" style={{ backgroundColor: triageLevelConfig[row.original.triageLevel].color }} />
      ),
      meta: { headerClassName: "w-8" },
    },
    {
      accessorKey: "registrationNumber",
      header: "Reg #",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{row.original.registrationNumber}</span>
          {row.original.mlcCase && <Badge variant="outline" className="text-[0.5625rem] px-1 py-0 bg-red-500/10 text-red-500 border-red-200 dark:border-red-800 ml-1.5">MLC</Badge>}
        </div>
      ),
    },
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{row.original.patientName}</span>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{row.original.age}y / {row.original.gender} &middot; {row.original.modeOfArrival}</p>
        </div>
      ),
    },
    {
      accessorKey: "chiefComplaint",
      header: "Chief Complaint",
      cell: ({ row }) => <span className="text-sm text-gray-600 dark:text-zinc-400 max-w-[200px] truncate block">{row.original.chiefComplaint}</span>,
    },
    {
      accessorKey: "assignedDoctor",
      header: "Doctor",
      cell: ({ row }) => <span className="text-sm text-gray-600 dark:text-zinc-400">{row.original.assignedDoctor}</span>,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const config = statusConfig[row.original.status];
        const Icon = config?.icon || Clock;
        return (
          <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${config?.bg || ""} ${config?.text || ""}`}>
            <Icon className="w-3 h-3 mr-1" />{row.original.status}
          </Badge>
        );
      },
    },
    {
      accessorKey: "arrivalTime",
      header: "Arrival",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {new Date(row.original.arrivalTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
          </span>
          <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
            {new Date(row.original.arrivalTime).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}
          </p>
        </div>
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
            >
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
            <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300"
              onClick={(e) => { e.stopPropagation(); navigateTo(`/emergency/patients/${row.original.id}`); }}>
              <Eye className="w-4 h-4 mr-2" /> View Details
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search patients..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9 h-9 text-sm" />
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

  const mobileCard = (p: ERPatient) => {
    const tConfig = triageLevelConfig[p.triageLevel];
    const sConfig = statusConfig[p.status];
    const SIcon = sConfig?.icon || Clock;
    return (
      <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 cursor-pointer"
        onClick={() => navigateTo(`/emergency/patients/${p.id}`)}>
        <div className="flex items-start justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: tConfig.color }} />
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{p.patientName}</span>
          </div>
          <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${sConfig?.bg || ""} ${sConfig?.text || ""}`}>
            <SIcon className="w-3 h-3 mr-1" />{p.status}
          </Badge>
        </div>
        <p className="text-xs text-gray-600 dark:text-zinc-400 mb-2 truncate">{p.chiefComplaint}</p>
        <div className="flex items-center justify-between text-[0.6875rem]">
          <span className="text-gray-500">{p.assignedDoctor}</span>
          <span className="text-gray-500">{new Date(p.arrivalTime).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}</span>
        </div>
      </div>
    );
  };

  return (
    <>
      <PageHeader
        title="ER Patients"
        actions={[
          { label: "New Registration", icon: Siren, onClick: () => navigateTo("/emergency/register"), variant: "primary" },
        ]}
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable columns={columns} data={filteredData} mobileCard={mobileCard}
          onRowClick={(p) => navigateTo(`/emergency/patients/${p.id}`)}
          emptyState={
            <div className="text-center py-12">
              <Activity className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
              <p className="text-gray-600 dark:text-zinc-400">No ER patients found</p>
            </div>
          }
        />
      </div>
    </>
  );
}






