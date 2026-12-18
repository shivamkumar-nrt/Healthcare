"use client";

 
// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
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
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Search,
  MoreHorizontal,
  Eye,
  Phone,
  ArrowUpRight,
  ArrowDownLeft,
  Play,
  FileText,
  Download,
  Link2,
  Receipt,
} from "lucide-react";
import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  callCenterService,
  type CallCenterCall,
} from "@/services/call-center.service";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";

const statusConfig: Record<string, { label: string; bg: string; color: string }> = {
  completed: { label: "Connected", bg: "#dcfce7", color: "#166534" },
  missed: { label: "Missed", bg: "#fee2e2", color: "#991b1b" },
  failed: { label: "Busy", bg: "#fef3c7", color: "#92400e" },
  ringing: { label: "No Answer", bg: "#fee2e2", color: "#991b1b" },
  queued: { label: "Voicemail", bg: "#ede9fe", color: "#5b21b6" },
};

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return minutes > 0 ? `${minutes}m ${remainingSeconds}s` : `${remainingSeconds}s`;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function CallLogsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const { can } = useAuth();
  const canCreateCall = can("call_center", "create");
  const canExportCalls = can("call_center", "export");

  const [searchQuery, setSearchQuery] = useState("");
  const [directionFilter, setDirectionFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [agentFilter, setAgentFilter] = useState("all");
  const [mediaFilter, setMediaFilter] = useState("all");
  const [calls, setCalls] = useState<CallCenterCall[]>([]);

  useEffect(() => {
    callCenterService
      .getCalls({
        search: searchQuery,
        direction: directionFilter,
        status: statusFilter,
      })
      .then((response) => setCalls(response.data))
      .catch((error) => toast.error(error.message || "Unable to load call logs"));
  }, [searchQuery, directionFilter, statusFilter]);

  const agents = useMemo(
    () => [...new Set(calls.map((c) => c.agentName || "Unassigned"))].sort(),
    [calls],
  );

  const filteredData = useMemo(() => {
    return calls.filter((call) => {
      const matchesAgent =
        agentFilter === "all" || (call.agentName || "Unassigned") === agentFilter;
      const matchesMedia =
        mediaFilter === "all" ||
        (mediaFilter === "recording" && call.recordingUrl) ||
        (mediaFilter === "transcription" && call.transcript.length > 0) ||
        (mediaFilter === "none" && !call.recordingUrl && call.transcript.length === 0);
      return matchesAgent && matchesMedia;
    });
  }, [calls, agentFilter, mediaFilter]);

  const handleViewFull = (callId: string) => {
    navigateTo(`/call-center/calls/${callId}`);
  };

  const handleCallAgain = async (phone: string) => {
    try {
      const call = await callCenterService.createCall({
        direction: "outbound",
        contactName: phone,
        contactPhone: phone,
        status: "queued",
        notes: "Manual outbound call requested from Call Logs.",
      });
      toast.success(`Call ${call.callNumber} queued`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to queue call");
    }
  };

  const columns: ColumnDef<CallCenterCall, unknown>[] = [
    {
      accessorKey: "direction",
      header: "",
      size: 40,
      cell: ({ row }) => {
        const dir = row.original.direction;
        return (
          <div className="w-7 h-7 rounded-full flex items-center justify-center" style={{ backgroundColor: dir === "inbound" ? "#dbeafe" : "#dcfce7" }}>
            {dir === "inbound" ? <ArrowDownLeft className="w-3.5 h-3.5 text-blue-600" /> : <ArrowUpRight className="w-3.5 h-3.5 text-green-600" />}
          </div>
        );
      },
    },
    {
      accessorKey: "contactName",
      header: "Patient / Contact",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{row.original.contactName}</span>
          <p className="text-xs text-gray-500 dark:text-zinc-500">{row.original.contactPhone}</p>
        </div>
      ),
    },
    {
      accessorKey: "agentName",
      header: "Agent",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-700 dark:text-zinc-300">{row.original.agentName || "Unassigned"}</span>
          <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">Team</p>
        </div>
      ),
    },
    {
      accessorKey: "durationSeconds",
      header: "Duration",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">{formatDuration(row.original.durationSeconds)}</span>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => {
        const s = statusConfig[row.original.status];
        return (
          <Badge className="text-[0.625rem] px-2 py-0.5 border-0" style={{ backgroundColor: s?.bg, color: s?.color }}>
            {s?.label || row.original.status}
          </Badge>
        );
      },
    },
    {
      id: "media",
      header: "Media",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          {row.original.recordingUrl && (
            <a className="text-gray-400 hover:text-[var(--brand-primary)] transition-colors" title="Has recording" href={row.original.recordingUrl} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              <Play className="w-4 h-4" />
            </a>
          )}
          {row.original.transcript.length > 0 && (
            <button className="text-gray-400 hover:text-[var(--brand-primary)] transition-colors" title="Has transcription" onClick={(e) => { e.stopPropagation(); handleViewFull(row.original.id); }}>
              <FileText className="w-4 h-4" />
            </button>
          )}
          {!row.original.recordingUrl && row.original.transcript.length === 0 && (
            <span className="text-xs text-gray-300 dark:text-zinc-600">-</span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "startedAt",
      header: "Date / Time",
      cell: ({ row }) => (
        <div>
          <span className="text-sm text-gray-600 dark:text-zinc-400">{formatTime(row.original.startedAt)}</span>
          <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{formatDate(row.original.startedAt)}</p>
        </div>
      ),
    },
    {
      id: "actions",
      header: "",
      size: 40,
      cell: ({ row }) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-7 w-7 text-gray-400 dark:text-zinc-500" onClick={(e) => e.stopPropagation()}>
              <MoreHorizontal className="w-4 h-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
            <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); handleViewFull(row.original.id); }}>
              <Eye className="w-4 h-4 mr-2" />
              Quick View
            </DropdownMenuItem>
            <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); handleViewFull(row.original.id); }}>
              <Receipt className="w-4 h-4 mr-2" />
              View Details
            </DropdownMenuItem>
            {row.original.recordingUrl && (
              <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => e.stopPropagation()}>
                <Download className="w-4 h-4 mr-2" />
                <a href={row.original.recordingUrl} target="_blank" rel="noreferrer">Download Recording</a>
              </DropdownMenuItem>
            )}
            {(canCreateCall || row.original.patientId) && (
              <DropdownMenuSeparator className="bg-gray-200 dark:bg-zinc-800" />
            )}
            {canCreateCall && (
              <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); void handleCallAgain(row.original.contactPhone); }}>
                <Phone className="w-4 h-4 mr-2" />
                Call Again
              </DropdownMenuItem>
            )}
            {row.original.patientId && (
              <DropdownMenuItem className="text-sm text-gray-700 dark:text-zinc-300" onClick={(e) => { e.stopPropagation(); if (row.original.patientId) { openPatientDetail(row.original.patientId, row.original.contactName); } }}>
                <Link2 className="w-4 h-4 mr-2" />
                View Patient Profile
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input placeholder="Search name, phone, transcript keywords..." value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} className="pl-9 h-9 text-sm" />
        </div>
        <Select value={directionFilter} onValueChange={setDirectionFilter}>
          <SelectTrigger className="w-full md:w-[140px] h-9 text-sm"><SelectValue placeholder="Direction" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Directions</SelectItem>
            <SelectItem value="inbound">Inbound</SelectItem>
            <SelectItem value="outbound">Outbound</SelectItem>
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[140px] h-9 text-sm"><SelectValue placeholder="Status" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="completed">Connected</SelectItem>
            <SelectItem value="missed">Missed</SelectItem>
            <SelectItem value="failed">Busy</SelectItem>
            <SelectItem value="ringing">No Answer</SelectItem>
          </SelectContent>
        </Select>
        <Select value={agentFilter} onValueChange={setAgentFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm"><SelectValue placeholder="Agent" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Agents</SelectItem>
            {agents.map((a) => <SelectItem key={a} value={a}>{a}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={mediaFilter} onValueChange={setMediaFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm"><SelectValue placeholder="Media" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Media</SelectItem>
            <SelectItem value="recording">Has Recording</SelectItem>
            <SelectItem value="transcription">Has Transcription</SelectItem>
            <SelectItem value="none">No Media</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  const handleExport = async () => {
    try {
      await callCenterService.exportCalls();
      toast.success("Call logs export downloaded");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to export call logs");
    }
  };

  return (
    <>
      <PageHeader
        title="Call Logs"
        breadcrumbs={[{ label: "Call Center" }, { label: "Call Logs" }]}
        actions={[...(canExportCalls ? [{ label: "Export", icon: Download, onClick: handleExport, variant: "outline" as const }] : [])]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        description={`${filteredData.length} call${filteredData.length !== 1 ? "s" : ""} found`}
      />

      <div className="p-4">
        <DataTable
          columns={columns}
          data={filteredData}
          onRowClick={(call) => handleViewFull(call.id)}
          emptyState={
            <div className="text-center py-12">
              <Phone className="w-10 h-10 text-gray-300 dark:text-zinc-600 mx-auto mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>No call logs found</p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">Try adjusting your filters or search query</p>
            </div>
          }
        />
      </div>
    </>
  );
}
