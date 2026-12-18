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
  AlertTriangle,
  Activity,
  Siren,
  Ambulance,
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
import { toast } from "sonner";
import { erPatientsData, triageLevelConfig, type ERPatient, type TriageLevel } from "@/components/tenant/features/emergency/data/emergency";

export function TriageQueuePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } = useTenantDashboardContext();

  const [searchQuery, setSearchQuery] = useState("");
  const [triageFilter, setTriageFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  // Only active patients, sorted by triage priority
  const triagePriority: Record<TriageLevel, number> = { Red: 0, Orange: 1, Yellow: 2, Green: 3, Blue: 4 };

  const filteredData = useMemo(() => {
    return erPatientsData
      .filter((p) => ["Waiting", "Under Treatment", "Stabilized"].includes(p.status))
      .filter((p) => {
        const matchesSearch = !searchQuery ||
          p.patientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
          p.registrationNumber.toLowerCase().includes(searchQuery.toLowerCase());
        const matchesTriage = triageFilter === "all" || p.triageLevel === triageFilter;
        const matchesStatus = statusFilter === "all" || p.status === statusFilter;
        return matchesSearch && matchesTriage && matchesStatus;
      })
      .sort((a, b) => triagePriority[a.triageLevel] - triagePriority[b.triageLevel]);
  }, [searchQuery, triageFilter, statusFilter]);

  const columns: ColumnDef<ERPatient, any>[] = [
    {
      id: "triage",
      header: "Triage",
      cell: ({ row }) => {
        const config = triageLevelConfig[row.original.triageLevel];
        return (
          <div className="flex items-center gap-2">
            <div className="w-3.5 h-3.5 rounded-full flex-shrink-0" style={{ backgroundColor: config.color }} />
            <span className={`text-xs ${config.textClass}`} style={{ fontWeight: 600 }}>{config.label}</span>
          </div>
        );
      },
    },
    {
      accessorKey: "registrationNumber",
      header: "Reg #",
      cell: ({ row }) => <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{row.original.registrationNumber.split("-").slice(-1)[0]}</span>,
    },
    {
      accessorKey: "patientName",
      header: "Patient",
      cell: ({ row }) => (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{row.original.patientName}</span>
            {row.original.mlcCase && (
              <Badge variant="outline" className="text-[0.5625rem] px-1 py-0 bg-red-500/10 text-red-500 border-red-200 dark:border-red-800">MLC</Badge>
            )}
          </div>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">{row.original.age}y / {row.original.gender} &middot; {row.original.modeOfArrival}</p>
        </div>
      ),
    },
    {
      accessorKey: "chiefComplaint",
      header: "Chief Complaint",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400 max-w-[250px] truncate block">{row.original.chiefComplaint}</span>
      ),
    },
    {
      id: "vitals",
      header: "Vitals",
      cell: ({ row }) => {
        const v = row.original.vitals;
        const lowSpo2 = v.spo2 < 92;
        const lowGcs = v.gcs < 9;
        return (
          <div className="text-[0.6875rem] space-y-0.5">
            <span className="text-gray-600 dark:text-zinc-400">BP: {v.bp} | P: {v.pulse}</span>
            <div className="flex gap-2">
              <span className={lowSpo2 ? "text-red-500 font-semibold" : "text-gray-600 dark:text-zinc-400"}>SpO2: {v.spo2}%</span>
              <span className={lowGcs ? "text-red-500 font-semibold" : "text-gray-600 dark:text-zinc-400"}>GCS: {v.gcs}</span>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "assignedDoctor",
      header: "Doctor",
      cell: ({ row }) => <span className="text-sm text-gray-600 dark:text-zinc-400">{row.original.assignedDoctor}</span>,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${
          row.original.status === "Under Treatment" ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800" :
          row.original.status === "Waiting" ? "bg-red-500/10 text-red-500 border-red-200 dark:border-red-800" :
          "bg-green-500/10 text-green-600 dark:text-green-400 border-green-200 dark:border-green-800"
        }`}>
          {row.original.status}
        </Badge>
      ),
    },
    {
      id: "waitTime",
      header: "Wait Time",
      cell: ({ row }) => {
        const arrival = new Date(row.original.arrivalTime);
        const now = new Date("2026-03-18T13:00:00");
        const mins = Math.floor((now.getTime() - arrival.getTime()) / 60000);
        const hrs = Math.floor(mins / 60);
        const display = hrs > 0 ? `${hrs}h ${mins % 60}m` : `${mins}m`;
        return <span className={`text-sm ${mins > 60 ? "text-red-500" : "text-gray-600 dark:text-zinc-400"}`} style={mins > 60 ? { fontWeight: 600 } : {}}>{display}</span>;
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
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search patients..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9 h-9 text-sm" />
        </div>
        <Select value={triageFilter} onValueChange={setTriageFilter}>
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Triage Level" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Levels</SelectItem>
            {(["Red", "Orange", "Yellow", "Green", "Blue"] as TriageLevel[]).map((l) => (
              <SelectItem key={l} value={l}>{triageLevelConfig[l].label} ({l})</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="h-9 text-sm"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Waiting">Waiting</SelectItem>
            <SelectItem value="Under Treatment">Under Treatment</SelectItem>
            <SelectItem value="Stabilized">Stabilized</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  const mobileCard = (p: ERPatient) => {
    const tConfig = triageLevelConfig[p.triageLevel];
    return (
      <div className="p-3 border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 cursor-pointer"
        onClick={() => navigateTo(`/emergency/patients/${p.id}`)}>
        <div className="flex items-start justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full" style={{ backgroundColor: tConfig.color }} />
            <div>
              <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{p.patientName}</p>
              <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">{p.age}y / {p.gender[0]}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            {p.mlcCase && <Badge variant="outline" className="text-[0.5625rem] px-1 py-0 bg-red-500/10 text-red-500 border-red-200 dark:border-red-800">MLC</Badge>}
            <Badge variant="outline" className={`text-[0.625rem] px-1.5 py-0 ${tConfig.bgClass} ${tConfig.textClass} ${tConfig.borderClass}`}>
              {tConfig.label}
            </Badge>
          </div>
        </div>
        <p className="text-xs text-gray-600 dark:text-zinc-400 mb-2 line-clamp-2">{p.chiefComplaint}</p>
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
        title="Triage Queue"
        actions={[
          { label: "New ER Patient", icon: Siren, onClick: () => navigateTo("/emergency/register"), variant: "primary" },
        ]}
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />
      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable columns={columns} data={filteredData} mobileCard={mobileCard} emptyState={
          <div className="text-center py-12">
            <Activity className="w-12 h-12 text-gray-300 dark:text-zinc-700 mx-auto mb-3" />
            <p className="text-gray-600 dark:text-zinc-400">No patients in triage queue</p>
          </div>
        } />
      </div>
    </>
  );
}






