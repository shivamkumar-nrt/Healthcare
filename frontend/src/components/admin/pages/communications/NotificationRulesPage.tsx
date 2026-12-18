"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useState } from "react";
import {
  Search,
  Plus,
  MoreVertical,
  Edit,
  Trash2,
  Bell,
  Play,
  Pause,
  Settings2,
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
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import notificationRulesData from "@/data/notification-rules.json";
import { ColumnDef, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/admin/ui/DataTable";

interface NotificationRule {
  id: number;
  name: string;
  event: string;
  channels: string[];
  status: string;
  recipients: string;
  priority: string;
  triggered: number;
  lastTriggered: string;
}

export function NotificationRulesPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canRuleCreate = can("notification_rule", "create");
  const canRuleUpdate = can("notification_rule", ["update", "edit"]);
  const canRuleDelete = can("notification_rule", "delete");

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");
  const [table, setTable] = useState<Table<NotificationRule> | null>(null);

  // Filter rules based on search and filters
  const filteredRules = notificationRulesData.filter((rule) => {
    const matchesSearch =
      rule.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      rule.event.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesStatus =
      statusFilter === "all" || rule.status === statusFilter;
    const matchesPriority =
      priorityFilter === "all" || rule.priority === priorityFilter;
    return matchesSearch && matchesStatus && matchesPriority;
  });

  const getPriorityBadgeStyle = (priority: string) => {
    switch (priority) {
      case "critical":
        return "bg-red-500/10 text-red-500 hover:bg-red-500/20 border-red-500/20";
      case "high":
        return "bg-orange-500/10 text-orange-500 hover:bg-orange-500/20 border-orange-500/20";
      case "medium":
        return "bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20 border-yellow-500/20";
      case "low":
        return "bg-blue-500/10 text-blue-500 hover:bg-blue-500/20 border-blue-500/20";
      default:
        return "bg-zinc-800 text-zinc-300 border-zinc-700";
    }
  };

  const columns: ColumnDef<NotificationRule>[] = [
    {
      accessorKey: "name",
      header: "Rule Name",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)] flex items-center justify-center text-white flex-shrink-0">
            <Bell className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.name}
            </p>
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              {row.original.event}
            </p>
          </div>
        </div>
      ),
    },
    {
      accessorKey: "channels",
      header: "Channels",
      cell: ({ row }) => (
        <div className="flex gap-1 flex-wrap">
          {row.original.channels.map((channel, index) => (
            <Badge
              key={index}
              variant="secondary"
              className="bg-zinc-800 text-zinc-300 border-zinc-700 text-xs"
            >
              {channel}
            </Badge>
          ))}
        </div>
      ),
    },
    {
      accessorKey: "priority",
      header: "Priority",
      cell: ({ row }) => (
        <Badge
          variant="secondary"
          className={getPriorityBadgeStyle(row.original.priority)}
        >
          {row.original.priority}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Badge
          variant={row.original.status === "active" ? "default" : "secondary"}
          className={
            row.original.status === "active"
              ? "bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20"
              : "bg-zinc-800 text-zinc-300 border-zinc-700"
          }
        >
          {row.original.status}
        </Badge>
      ),
    },
    {
      accessorKey: "recipients",
      header: "Recipients",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.recipients}
        </span>
      ),
    },
    {
      accessorKey: "triggered",
      header: "Triggered",
      cell: ({ row }) => (
        <div>
          <p className="text-sm text-gray-900 dark:text-white">
            {row.original.triggered.toLocaleString()}
          </p>
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            {new Date(row.original.lastTriggered).toLocaleDateString()}
          </p>
        </div>
      ),
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) =>
        canRuleUpdate || canRuleDelete ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <MoreVertical className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {canRuleUpdate && (
                <DropdownMenuItem>
                  {row.original.status === "active" ? (
                    <>
                      <Pause className="w-4 h-4 mr-2" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 mr-2" />
                      Activate
                    </>
                  )}
                </DropdownMenuItem>
              )}
              {canRuleUpdate && (
                <DropdownMenuItem>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canRuleDelete && (
                <DropdownMenuItem className="text-red-600 dark:text-red-400">
                  <Trash2 className="w-4 h-4 mr-2" />
                  Delete
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null,
      enableSorting: false,
      enableHiding: false,
    },
  ];

  return (
    <>
      {/* Header */}
      <PageHeader
        title="Notification Rules"
        breadcrumbs={[
          {
            label: "Communications",
            onClick: () => console.log("Navigate to Communications"),
          },
          { label: "Notifications" },
        ]}
        actions={
          canRuleCreate
            ? [
                {
                  label: "Create Rule",
                  icon: Plus,
                  onClick: () => console.log("Create rule"),
                  variant: "primary",
                },
              ]
            : []
        }
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              {/* Search */}
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search rules..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>

              {/* Priority Filter */}
              <Select value={priorityFilter} onValueChange={setPriorityFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Priorities" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Priorities</SelectItem>
                  <SelectItem value="critical">Critical</SelectItem>
                  <SelectItem value="high">High</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="low">Low</SelectItem>
                </SelectContent>
              </Select>

              {/* Status Filter */}
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="paused">Paused</SelectItem>
                </SelectContent>
              </Select>

              {/* Column Visibility */}
              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full md:w-auto"
                    >
                      <Settings2 className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[200px]">
                    {table
                      .getAllColumns()
                      .filter((column) => column.getCanHide())
                      .map((column) => {
                        return (
                          <DropdownMenuCheckboxItem
                            key={column.id}
                            className="capitalize"
                            checked={column.getIsVisible()}
                            onCheckedChange={(value) =>
                              column.toggleVisibility(!!value)
                            }
                          >
                            {column.id}
                          </DropdownMenuCheckboxItem>
                        );
                      })}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </Card>
        }
      />

      {/* Main Content */}
      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={filteredRules}
          onTableReady={setTable}
        />
      </div>
    </>
  );
}
