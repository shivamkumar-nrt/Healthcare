"use client";

import {
  Search,
  MoreHorizontal,
  Eye,
  Download,
  LogIn,
  LogOut,
  Edit,
  Trash2,
  Plus,
  Settings,
  Monitor,
  Smartphone,
  Copy,
  Key,
} from "lucide-react";
import React, { useState, useMemo } from "react"; // React hooks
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
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { usePathname } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  auditLogService,
  type AuditLogResponse,
  type AuditLogRow,
  type AuditLogView,
} from "@/services/audit-log.service";
import { useAuth } from "@/contexts/AuthContext";
import {
  EMPTY_AUDIT_LOG_RESPONSE,
  canViewLoginHistory,
  normalizeAuditLogResponse,
} from "./audit-log.helpers";
import { displayRef, joinRefs, stripInternalRefs } from "@/lib/display-ref";
import { auditChangeRows, auditDetailHeading, type AuditDetailView } from "./audit-detail.helpers";

// ─── Types ───────────────────────────────────────────────────
type AuditEntry = AuditLogRow;

// ─── Helpers ─────────────────────────────────────────────────
const formatDate = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
};
const formatTime = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true });
};
const formatDuration = (mins?: number) => {
  if (!mins) return "—";
  if (mins < 60) return `${mins}m`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
};

const actionTypeIcons: Record<string, React.ReactNode> = {
  create: <Plus className="w-3.5 h-3.5 text-emerald-500" />,
  read: <Eye className="w-3.5 h-3.5 text-blue-500" />,
  update: <Edit className="w-3.5 h-3.5 text-amber-500" />,
  delete: <Trash2 className="w-3.5 h-3.5 text-red-500" />,
  login: <LogIn className="w-3.5 h-3.5 text-green-500" />,
  logout: <LogOut className="w-3.5 h-3.5 text-gray-500" />,
  export: <Download className="w-3.5 h-3.5 text-purple-500" />,
  settings: <Settings className="w-3.5 h-3.5 text-orange-500" />,
  auth: <Key className="w-3.5 h-3.5 text-cyan-500" />,
};

const severityColors: Record<string, string> = {
  Low: "bg-gray-100 text-gray-700 dark:bg-zinc-800 dark:text-zinc-300",
  Medium: "bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300",
  High: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
  Critical: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300",
};

const statusColors: Record<string, string> = {
  Success: "bg-emerald-50 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300",
  Failed: "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300",
  Warning: "bg-amber-50 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300",
};

const deviceIcons: Record<string, React.ReactNode> = {
  Desktop: <Monitor className="w-3.5 h-3.5" />,
  Mobile: <Smartphone className="w-3.5 h-3.5" />,
  Tablet: <Smartphone className="w-3.5 h-3.5" />,
};

// ─── Component ───────────────────────────────────────────────
export function AuditLogPage() {
  const pathname = usePathname() ?? "";
  const { isHeaderPinned, setIsHeaderPinned, activeTab } = useTenantDashboardContext();
  const [auditData, setAuditData] = useState<AuditLogResponse>(
    EMPTY_AUDIT_LOG_RESPONSE,
  );

  // Determine which tab view based on route
  const currentView = useMemo(() => {
    if (pathname.includes("login-history")) return "login-history";
    if (pathname.includes("data-changes")) return "data-changes";
    return "activity";
  }, [pathname]);

  const { permissionSlugs, permissionsLoading } = useAuth();
  const loginHistoryDenied =
    currentView === "login-history" &&
    (permissionsLoading || !canViewLoginHistory(permissionSlugs));

  const loadAuditLogs = React.useCallback(async () => {
    // Other users' sign-ins are not shown on a dashboard permission alone.
    if (loginHistoryDenied) {
      setAuditData(EMPTY_AUDIT_LOG_RESPONSE);
      return;
    }
    try {
      const data = await auditLogService.listLogs({
        view: currentView as AuditLogView,
      });
      setAuditData(normalizeAuditLogResponse(data));
    } catch (error) {
      setAuditData(EMPTY_AUDIT_LOG_RESPONSE);
      toast.error(error instanceof Error ? error.message : "Failed to load audit logs");
    }
  }, [currentView, loginHistoryDenied]);

  React.useEffect(() => {
    void loadAuditLogs();
  }, [loadAuditLogs]);

  // Filter state
  const [searchQuery, setSearchQuery] = useState("");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [actionFilter, setActionFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [severityFilter, setSeverityFilter] = useState("all");
  const [userFilter, setUserFilter] = useState("all");

  // Detail sheet
  const [selectedEntry, setSelectedEntry] = useState<AuditEntry | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  // Filter entries based on current view
  const viewFilteredEntries = useMemo(() => {
    switch (currentView) {
      case "login-history":
        return auditData.rows.filter((e) => e.actionType === "login" || e.actionType === "logout" || (e.actionType === "auth" && e.module === "Auth"));
      case "data-changes":
        return auditData.rows.filter((e) => e.oldValue || e.newValue);
      default:
        return auditData.rows;
    }
  }, [auditData.rows, currentView]);

  // Apply filters
  const filtered = useMemo(() => {
    let result = viewFilteredEntries;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      result = result.filter(
        (e) =>
          e.id.toLowerCase().includes(q) ||
          e.userName.toLowerCase().includes(q) ||
          e.action.toLowerCase().includes(q) ||
          e.details.toLowerCase().includes(q) ||
          e.resource.toLowerCase().includes(q) ||
          e.ipAddress.includes(q)
      );
    }
    if (moduleFilter !== "all") result = result.filter((e) => e.module === moduleFilter);
    if (actionFilter !== "all") result = result.filter((e) => e.actionType === actionFilter);
    if (statusFilter !== "all") result = result.filter((e) => e.status === statusFilter);
    if (severityFilter !== "all") result = result.filter((e) => e.severity === severityFilter);
    if (userFilter !== "all") result = result.filter((e) => e.userId === userFilter);
    return result;
  }, [viewFilteredEntries, searchQuery, moduleFilter, actionFilter, statusFilter, severityFilter, userFilter]);

  // Stats
  const stats = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    const todayEntries = viewFilteredEntries.filter((e) => e.timestamp.startsWith(today));
    const critical = viewFilteredEntries.filter((e) => e.severity === "Critical" || e.severity === "High");
    const failed = viewFilteredEntries.filter((e) => e.status === "Failed");
    const uniqueUsers = new Set(viewFilteredEntries.map((e) => e.userId)).size;
    return {
      total: viewFilteredEntries.length,
      today: todayEntries.length,
      critical: critical.length,
      failed: failed.length,
      uniqueUsers,
    };
  }, [viewFilteredEntries]);

  const statCards = useMemo(() => {
    if (currentView === "login-history") {
      return [
        { label: "Total Sessions", value: stats.total },
        { label: "Today's Logins", value: stats.today, color: "#10b981" },
        { label: "Failed Attempts", value: stats.failed, color: "#ef4444" },
        { label: "Unique Users", value: stats.uniqueUsers, color: "#8b5cf6" },
      ];
    }
    if (currentView === "data-changes") {
      return [
        { label: "Total Changes", value: stats.total },
        { label: "Today", value: stats.today, color: "var(--brand-primary)" },
        { label: "High Severity", value: stats.critical, color: "#f59e0b" },
        { label: "Unique Users", value: stats.uniqueUsers, color: "#8b5cf6" },
      ];
    }
    return [
      { label: "Total Events", value: stats.total },
      { label: "Today", value: stats.today, color: "var(--brand-primary)" },
      { label: "Critical / High", value: stats.critical, color: "#f59e0b" },
      { label: "Failed Actions", value: stats.failed, color: "#ef4444" },
      { label: "Unique Users", value: stats.uniqueUsers, color: "#8b5cf6" },
    ];
  }, [currentView, stats]);

  const handleExport = React.useCallback(() => {
    if (loginHistoryDenied) return;
    window.open(
      auditLogService.getExportUrl({ view: currentView as AuditLogView }),
      "_blank",
      "noopener,noreferrer",
    );
  }, [currentView, loginHistoryDenied]);

  const handleExportEntry = React.useCallback((entry: AuditEntry) => {
    window.open(
      auditLogService.getExportUrl({
        view: currentView as AuditLogView,
        search: entry.id,
      }),
      "_blank",
      "noopener,noreferrer",
    );
  }, [currentView]);

  // ─── Columns ───────────────────────────────────────────────
  const columns: ColumnDef<AuditEntry>[] = useMemo(() => {
    const base: ColumnDef<AuditEntry>[] = [
      {
        accessorKey: "timestamp",
        header: "Timestamp",
        cell: ({ row }) => (
          <div className="min-w-[130px]">
            <div className="text-sm text-gray-900 dark:text-white">{formatDate(row.original.timestamp)}</div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">{formatTime(row.original.timestamp)}</div>
          </div>
        ),
      },
      {
        accessorKey: "userName",
        header: "User",
        cell: ({ row }) => (
          <div className="min-w-[140px]">
            <div className="text-sm text-gray-900 dark:text-white">{row.original.userName}</div>
            <div className="text-xs text-gray-500 dark:text-zinc-400">{row.original.userRole}</div>
          </div>
        ),
      },
      {
        accessorKey: "action",
        header: "Action",
        cell: ({ row }) => (
          <div className="flex items-center gap-2 min-w-[180px]">
            {actionTypeIcons[row.original.actionType]}
            <div>
              <div className="text-sm text-gray-900 dark:text-white">{row.original.action}</div>
              <div className="text-xs text-gray-500 dark:text-zinc-400 line-clamp-1 max-w-[220px]">{row.original.details}</div>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "module",
        header: "Module",
        cell: ({ row }) => (
          <div className="min-w-[80px]">
            <Badge variant="outline" className="text-xs">{row.original.module}</Badge>
          </div>
        ),
      },
    ];

    if (currentView === "login-history") {
      base.push(
        {
          accessorKey: "device",
          header: "Device",
          cell: ({ row }) => (
            <div className="flex items-center gap-1.5 min-w-[100px]">
              {deviceIcons[row.original.device]}
              <div>
                <div className="text-sm text-gray-900 dark:text-white">{row.original.device}</div>
                <div className="text-xs text-gray-500 dark:text-zinc-400">{row.original.browser}</div>
              </div>
            </div>
          ),
        },
        {
          accessorKey: "ipAddress",
          header: "IP / Location",
          cell: ({ row }) => (
            <div className="min-w-[110px]">
              <div className="text-sm text-gray-900 dark:text-white font-mono">{row.original.ipAddress}</div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">{row.original.location}</div>
            </div>
          ),
        },
        {
          accessorKey: "duration",
          header: "Duration",
          cell: ({ row }) => (
            <span className="text-sm text-gray-600 dark:text-zinc-400">{formatDuration(row.original.duration)}</span>
          ),
        }
      );
    } else if (currentView === "data-changes") {
      base.push(
        {
          accessorKey: "resource",
          header: "Resource",
          cell: ({ row }) => (
            <div className="min-w-[90px]">
              <div className="text-sm text-gray-900 dark:text-white">{row.original.resource}</div>
              <div className="text-xs text-gray-500 dark:text-zinc-400">{displayRef(row.original.resourceId)}</div>
            </div>
          ),
        },
        {
          id: "changes",
          header: "Changes",
          cell: ({ row }) => {
            const fields = row.original.newValue ? Object.keys(row.original.newValue).length : 0;
            return (
              <span className="text-sm text-gray-600 dark:text-zinc-400">
                {fields} field{fields !== 1 ? "s" : ""} changed
              </span>
            );
          },
        }
      );
    } else {
      base.push(
        {
          accessorKey: "ipAddress",
          header: "IP Address",
          cell: ({ row }) => (
            <span className="text-sm font-mono text-gray-600 dark:text-zinc-400">{row.original.ipAddress}</span>
          ),
        }
      );
    }

    // Common trailing columns
    base.push(
      {
        accessorKey: "severity",
        header: "Severity",
        cell: ({ row }) => (
          <Badge className={`text-xs ${severityColors[row.original.severity]}`}>{row.original.severity}</Badge>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge className={`text-xs ${statusColors[row.original.status]}`}>{row.original.status}</Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48 bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
              <DropdownMenuItem
                onClick={() => { setSelectedEntry(row.original); setIsDetailOpen(true); }}
                className="cursor-pointer"
              >
                <Eye className="w-4 h-4 mr-2" /> View Details
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  navigator.clipboard.writeText(row.original.id);
                  toast.success("Event ID copied");
                }}
                className="cursor-pointer"
              >
                <Copy className="w-4 h-4 mr-2" /> Copy Event ID
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleExportEntry(row.original)}
                className="cursor-pointer"
              >
                <Download className="w-4 h-4 mr-2" /> Export Entry
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        enableSorting: false,
        enableHiding: false,
      }
    );

    return base;
  }, [currentView, handleExportEntry]);

  // ─── Filter Panel ──────────────────────────────────────────
  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1 relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <Input
            placeholder="Search by user, action, details, IP..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
        {currentView === "activity" && (
          <Select value={moduleFilter} onValueChange={setModuleFilter}>
            <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
              <SelectValue placeholder="Module" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Modules</SelectItem>
              {auditData.filterOptions.modules.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {currentView !== "login-history" && (
          <Select value={actionFilter} onValueChange={setActionFilter}>
            <SelectTrigger className="w-full md:w-[150px] h-9 text-sm">
              <SelectValue placeholder="Action" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Actions</SelectItem>
              <SelectItem value="create">Create</SelectItem>
              <SelectItem value="read">Read</SelectItem>
              <SelectItem value="update">Update</SelectItem>
              <SelectItem value="delete">Delete</SelectItem>
              <SelectItem value="export">Export</SelectItem>
              <SelectItem value="settings">Settings</SelectItem>
            </SelectContent>
          </Select>
        )}
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[130px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="Success">Success</SelectItem>
            <SelectItem value="Failed">Failed</SelectItem>
            <SelectItem value="Warning">Warning</SelectItem>
          </SelectContent>
        </Select>
        <Select value={severityFilter} onValueChange={setSeverityFilter}>
          <SelectTrigger className="w-full md:w-[130px] h-9 text-sm">
            <SelectValue placeholder="Severity" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Severity</SelectItem>
            <SelectItem value="Low">Low</SelectItem>
            <SelectItem value="Medium">Medium</SelectItem>
            <SelectItem value="High">High</SelectItem>
            <SelectItem value="Critical">Critical</SelectItem>
          </SelectContent>
        </Select>
        <Select value={userFilter} onValueChange={setUserFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="User" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Users</SelectItem>
            {auditData.filterOptions.users.map((u) => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  // ─── Detail Sheet ──────────────────────────────────────────
  const detailHeading = selectedEntry
    ? auditDetailHeading(currentView as AuditDetailView, selectedEntry)
    : null;
  const detailSheet = selectedEntry && (
    <Sheet open={isDetailOpen} onOpenChange={setIsDetailOpen}>
      <SheetContent side="right" className="w-full sm:max-w-lg bg-white dark:bg-black border-gray-200 dark:border-zinc-800 overflow-y-auto gap-0 p-0">
        <SheetHeader variant="brand" className="sticky top-0 z-10">
          <SheetTitle>{detailHeading?.title}</SheetTitle>
          <SheetDescription>{detailHeading?.description}</SheetDescription>
        </SheetHeader>

        <div className="space-y-4 px-6 py-6">
          {/* Event Summary */}
          <div className={detailSectionClass}>
            <h4 className={detailHeadingClass}>Event</h4>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <DetailField label="Action" value={selectedEntry.action} />
              <DetailField label="Module" value={selectedEntry.module} />
              <DetailField label="Resource" value={joinRefs([selectedEntry.resource, selectedEntry.resourceId])} />
              <DetailField label="Type" value={selectedEntry.actionType.charAt(0).toUpperCase() + selectedEntry.actionType.slice(1)} />
            </div>
            <DetailField label="Details" value={stripInternalRefs(selectedEntry.details)} fullWidth />
            <div className="flex flex-wrap gap-2 pt-1">
              <Badge className={`text-xs ${severityColors[selectedEntry.severity]}`}>{selectedEntry.severity} Severity</Badge>
              <Badge className={`text-xs ${statusColors[selectedEntry.status]}`}>{selectedEntry.status}</Badge>
            </div>
          </div>

          {/* User Info */}
          <div className={detailSectionClass}>
            <h4 className={detailHeadingClass}>User</h4>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <DetailField label="Name" value={selectedEntry.userName} />
              <DetailField label="Role" value={selectedEntry.userRole} />
            </div>
          </div>

          {/* Session / Device */}
          <div className={detailSectionClass}>
            <h4 className={detailHeadingClass}>Session</h4>
            <div className="grid grid-cols-2 gap-x-4 gap-y-3">
              <DetailField label="Timestamp" value={`${formatDate(selectedEntry.timestamp)} ${formatTime(selectedEntry.timestamp)}`} />
              <DetailField label="IP Address" value={selectedEntry.ipAddress} />
              <DetailField label="Device" value={selectedEntry.device} />
              <DetailField label="Browser" value={selectedEntry.browser} />
              <DetailField label="Location" value={selectedEntry.location} />
              {selectedEntry.duration !== undefined && (
                <DetailField label="Session Duration" value={formatDuration(selectedEntry.duration)} />
              )}
            </div>
          </div>

          {/* Data Changes (Before / After) */}
          {(selectedEntry.oldValue || selectedEntry.newValue) && (
            <div className="space-y-3">
              <h4 className={detailHeadingClass}>Data Changes</h4>
              <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
                <div className="grid grid-cols-3 gap-0 bg-gray-50 dark:bg-zinc-900 text-xs text-gray-500 dark:text-zinc-400 uppercase">
                  <div className="px-3 py-2 border-r border-gray-200 dark:border-zinc-800">Field</div>
                  <div className="px-3 py-2 border-r border-gray-200 dark:border-zinc-800">Before</div>
                  <div className="px-3 py-2">After</div>
                </div>
                {auditChangeRows(selectedEntry.oldValue, selectedEntry.newValue).map(
                  ({ key, label, before, after, changed }) => (
                      <div
                        key={key}
                        className={`grid grid-cols-3 gap-0 text-sm border-t border-gray-200 dark:border-zinc-800 ${
                          changed ? "bg-amber-50/50 dark:bg-amber-900/10" : ""
                        }`}
                      >
                        <div className="px-3 py-2 border-r border-gray-200 dark:border-zinc-800 text-gray-700 dark:text-zinc-300 capitalize">
                          {label}
                        </div>
                        <div className="px-3 py-2 border-r border-gray-200 dark:border-zinc-800 text-red-600 dark:text-red-400 break-all">
                          {before}
                        </div>
                        <div className="px-3 py-2 text-emerald-600 dark:text-emerald-400 break-all">
                          {after}
                        </div>
                      </div>
                  ),
                )}
              </div>
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );

  // ─── Render ────────────────────────────────────────────────
  const pageTitle = currentView === "login-history" ? "Login History" : currentView === "data-changes" ? "Data Changes" : "Activity Log";

  return (
    <>
      <PageHeader
        title={activeTab?.label || pageTitle}
        breadcrumbs={[
          { label: "Audit Log" },
          { label: activeTab?.label || pageTitle },
        ]}
        actions={[
          {
            label: "Export",
            icon: Download,
            onClick: handleExport,
            variant: "outline",
          },
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        {/* Stat Cards */}
        <div className={`grid gap-3 ${statCards.length === 5 ? "grid-cols-2 sm:grid-cols-3 lg:grid-cols-5" : "grid-cols-2 sm:grid-cols-4"}`}>
          {statCards.map((s) => (
            <div key={s.label} className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
              <div className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 600, color: s.color }}>{s.value}</div>
              <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider" style={{ fontWeight: 500 }}>{s.label}</div>
            </div>
          ))}
        </div>

        {/* Data Table */}
        <DataTable
          columns={columns}
          data={filtered}
          mobileCard={(entry) => {
            const icon = actionTypeIcons[entry.actionType];
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => { setSelectedEntry(entry); setIsDetailOpen(true); }}
              >
                <div className="flex items-start justify-between gap-2 mb-1.5">
                  <div className="flex items-center gap-2.5 min-w-0 flex-1">
                    <div className="w-7 h-7 rounded-full bg-gray-100 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                      {icon}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>{entry.action}</p>
                      <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 truncate">{entry.userName} · {entry.module}</p>
                    </div>
                  </div>
                  <Badge className={`text-[0.5625rem] shrink-0 px-1.5 py-0 ${statusColors[entry.status]}`}>{entry.status}</Badge>
                </div>
                <div className="flex items-center justify-between gap-2 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                  <div className="flex items-center gap-2">
                    <Badge className={`text-[0.5625rem] px-1 py-0 ${severityColors[entry.severity]}`}>{entry.severity}</Badge>
                    <span>{entry.resource}</span>
                  </div>
                  <span>{new Date(entry.timestamp).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: true })}</span>
                </div>
              </Card>
            );
          }}
        />
      </div>

      {detailSheet}
    </>
  );
}

// ─── Detail Field Helper ─────────────────────────────────────
const detailSectionClass =
  "space-y-3 rounded-lg border border-gray-200 bg-gray-50/60 p-4 dark:border-zinc-800 dark:bg-zinc-900/40";
const detailHeadingClass =
  "text-xs font-semibold text-gray-500 dark:text-zinc-400 uppercase tracking-wider";

function DetailField({ label, value, fullWidth }: { label: string; value: string; fullWidth?: boolean }) {
  return (
    <div className={`min-w-0 ${fullWidth ? "col-span-2" : ""}`}>
      <p className="text-xs text-gray-500 dark:text-zinc-400 mb-0.5">{label}</p>
      <p className="text-sm text-gray-900 dark:text-white break-words [overflow-wrap:anywhere]">{value || "—"}</p>
    </div>
  );
}




