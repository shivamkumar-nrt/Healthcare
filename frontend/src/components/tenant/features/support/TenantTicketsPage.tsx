"use client";

/* eslint-disable @typescript-eslint/no-explicit-any */
import { useEffect, useMemo, useState } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  Search,
  Plus,
  Eye,
  MoreHorizontal,
  Headphones,
  MessageSquare,
  Download,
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
import { ColumnDef, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/tenant/dashboard/components/DataTable";
import { toast } from "sonner";
import {
  supportTicketsService,
  type SupportTicket,
} from "@/services/support-tickets.service";

const STATUS_STYLES: Record<string, { label: string; color: string; bg: string }> = {
  open: { label: "Open", color: "#3b82f6", bg: "rgba(59,130,246,0.12)" },
  in_progress: { label: "In Progress", color: "#f59e0b", bg: "rgba(245,158,11,0.12)" },
  awaiting_reply: { label: "Awaiting Reply", color: "#8b5cf6", bg: "rgba(139,92,246,0.12)" },
  resolved: { label: "Resolved", color: "#10b981", bg: "rgba(16,185,129,0.12)" },
  closed: { label: "Closed", color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
};

const PRIORITY_STYLES: Record<string, { label: string; color: string; bg: string }> = {
  low: { label: "Low", color: "#6b7280", bg: "rgba(107,114,128,0.12)" },
  medium: { label: "Medium", color: "#3b82f6", bg: "rgba(59,130,246,0.12)" },
  high: { label: "High", color: "#f97316", bg: "rgba(249,115,22,0.12)" },
  urgent: { label: "Urgent", color: "#ef4444", bg: "rgba(239,68,68,0.12)" },
};

const CATEGORY_LABELS: Record<string, string> = {
  technical: "Technical",
  billing: "Billing",
  general: "General",
  feature_request: "Feature Request",
};

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function TenantTicketsPage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { can } = useAuth();
  const canCreateTicket = can("support_ticket", "create");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [, setTable] = useState<Table<SupportTicket> | null>(null);

  useEffect(() => {
    let active = true;
    supportTicketsService
      .getTickets(
        {
          search: searchQuery,
          status: statusFilter,
          priority: priorityFilter,
          category: categoryFilter,
        },
        { page: 1, pageSize: 100 },
      )
      .then((response) => {
        if (active) setTickets(response.data);
      })
      .catch((error) => toast.error(error.message || "Unable to load tickets"))
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [searchQuery, statusFilter, priorityFilter, categoryFilter]);

  const handleExport = async () => {
    try {
      await supportTicketsService.exportTickets();
      toast.success("Support tickets export downloaded");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to export tickets");
    }
  };

  const columns: ColumnDef<SupportTicket, any>[] = useMemo(
    () => [
      {
        accessorKey: "ticketNumber",
        header: "Ticket ID",
        cell: ({ row }) => (
          <span className="text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
            {row.original.ticketNumber}
          </span>
        ),
      },
      {
        accessorKey: "subject",
        header: "Subject",
        cell: ({ row }) => (
          <div className="min-w-0">
            <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>
              {row.original.subject}
            </p>
          </div>
        ),
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-400">
            {CATEGORY_LABELS[row.original.category] ?? row.original.category}
          </span>
        ),
      },
      {
        accessorKey: "priority",
        header: "Priority",
        cell: ({ row }) => {
          const s = PRIORITY_STYLES[row.original.priority] ?? PRIORITY_STYLES.medium;
          return (
            <Badge className="text-[0.6875rem] border-0 px-2" style={{ backgroundColor: s.bg, color: s.color, fontWeight: 500 }}>
              {s.label}
            </Badge>
          );
        },
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const s = STATUS_STYLES[row.original.status] ?? STATUS_STYLES.open;
          return (
            <Badge className="text-[0.6875rem] border-0 px-2" style={{ backgroundColor: s.bg, color: s.color, fontWeight: 500 }}>
              {s.label}
            </Badge>
          );
        },
      },
      {
        accessorKey: "messagesCount",
        header: "Messages",
        cell: ({ row }) => (
          <span className="text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1">
            <MessageSquare className="w-3 h-3" /> {row.original.messagesCount}
          </span>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Created",
        cell: ({ row }) => (
          <span className="text-xs text-gray-500 dark:text-zinc-400">{formatDate(row.original.createdAt)}</span>
        ),
      },
      {
        accessorKey: "updatedAt",
        header: "Updated",
        cell: ({ row }) => (
          <span className="text-xs text-gray-500 dark:text-zinc-400">{formatDate(row.original.updatedAt)}</span>
        ),
      },
      {
        id: "actions",
        header: "",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                <MoreHorizontal className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onClick={() => navigateTo(`/support/tickets/${row.original.id}`)}>
                <Eye className="w-3.5 h-3.5 mr-2" /> View Ticket
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ),
      },
    ],
    [navigateTo],
  );

  const filterPanel = (
    <Card className="p-4">
      <div className="flex flex-col md:flex-row gap-3">
        <div className="flex-1">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <Input
              placeholder="Search by subject or ticket ID..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 h-9 text-sm"
            />
          </div>
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="open">Open</SelectItem>
            <SelectItem value="in_progress">In Progress</SelectItem>
            <SelectItem value="awaiting_reply">Awaiting Reply</SelectItem>
            <SelectItem value="resolved">Resolved</SelectItem>
            <SelectItem value="closed">Closed</SelectItem>
          </SelectContent>
        </Select>
        <Select value={priorityFilter} onValueChange={setPriorityFilter}>
          <SelectTrigger className="w-full md:w-[140px] h-9 text-sm">
            <SelectValue placeholder="Priority" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Priority</SelectItem>
            <SelectItem value="low">Low</SelectItem>
            <SelectItem value="medium">Medium</SelectItem>
            <SelectItem value="high">High</SelectItem>
            <SelectItem value="urgent">Urgent</SelectItem>
          </SelectContent>
        </Select>
        <Select value={categoryFilter} onValueChange={setCategoryFilter}>
          <SelectTrigger className="w-full md:w-[160px] h-9 text-sm">
            <SelectValue placeholder="Category" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Categories</SelectItem>
            <SelectItem value="technical">Technical</SelectItem>
            <SelectItem value="billing">Billing</SelectItem>
            <SelectItem value="general">General</SelectItem>
            <SelectItem value="feature_request">Feature Request</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </Card>
  );

  return (
    <>
      <PageHeader
        title="Support Tickets"
        breadcrumbs={[{ label: "Support" }, { label: "Tickets" }]}
        actions={[
          { label: "Export", icon: Download, onClick: handleExport, variant: "outline" },
          ...(canCreateTicket
            ? [{ label: "New Ticket", icon: Plus, onClick: () => navigateTo("/support/tickets/create"), variant: "primary" as const }]
            : []),
        ]}
        layout="breadcrumb-left"
        filterPanel={filterPanel}
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 space-y-4">
        <DataTable
          columns={columns}
          data={tickets}
          onTableReady={setTable}
          onRowClick={(row) => navigateTo(`/support/tickets/${row.id}`)}
          mobileCard={(ticket) => {
            const st = STATUS_STYLES[ticket.status] ?? STATUS_STYLES.open;
            const pr = PRIORITY_STYLES[ticket.priority] ?? PRIORITY_STYLES.medium;
            return (
              <Card
                className="p-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors"
                onClick={() => navigateTo(`/support/tickets/${ticket.id}`)}
              >
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>
                      {ticket.subject}
                    </p>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
                        {ticket.ticketNumber}
                      </span>
                      <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                        {CATEGORY_LABELS[ticket.category] ?? ticket.category}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Badge className="text-[0.625rem] border-0 px-1.5 py-0" style={{ backgroundColor: st.bg, color: st.color, fontWeight: 500 }}>
                      {st.label}
                    </Badge>
                    <Badge className="text-[0.625rem] border-0 px-1.5 py-0" style={{ backgroundColor: pr.bg, color: pr.color, fontWeight: 500 }}>
                      {pr.label}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-[0.625rem] text-gray-400 dark:text-zinc-500">
                    <span className="flex items-center gap-0.5">
                      <MessageSquare className="w-3 h-3" /> {ticket.messagesCount}
                    </span>
                    <span>{formatDate(ticket.updatedAt)}</span>
                  </div>
                </div>
              </Card>
            );
          }}
          emptyState={
            <div className="text-center py-12">
              <Headphones className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
              <p className="text-sm text-gray-500 dark:text-zinc-400 mb-1">
                {isLoading ? "Loading tickets..." : "No tickets found"}
              </p>
              <p className="text-xs text-gray-400 dark:text-zinc-500 mb-4">
                Try adjusting your filters or create a new ticket.
              </p>
              {canCreateTicket && (
                <Button size="sm" onClick={() => navigateTo("/support/tickets/create")} className="gap-1.5">
                  <Plus className="w-3.5 h-3.5" /> New Ticket
                </Button>
              )}
            </div>
          }
        />
      </div>
    </>
  );
}
