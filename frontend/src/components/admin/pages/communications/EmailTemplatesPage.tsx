"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  Plus,
  MoreVertical,
  Trash2,
  Mail,
  Settings2,
  RefreshCw,
  Power,
  Edit,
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
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/admin/ui/DataTable";
import { toast } from "sonner";
import {
  emailTemplatesService,
  type EmailTemplateEntity,
  type EmailTemplateIdentifierOption,
} from "@/services/email-templates.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

const SORTABLE_FIELDS = new Set([
  "name",
  "identifier",
  "category",
  "status",
  "isActive",
  "updatedAt",
  "createdAt",
]);

export function EmailTemplatesPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canTemplateCreate = can("email_template", "create");
  const canTemplateUpdate = can("email_template", "update");
  const canTemplateDelete = can("email_template", "delete");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [identifierFilter, setIdentifierFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<EmailTemplateEntity> | null>(null);
  const [templates, setTemplates] = useState<EmailTemplateEntity[]>([]);
  const [identifierOptions, setIdentifierOptions] = useState<EmailTemplateIdentifierOption[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "updatedAt", desc: true },
  ]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    const loadIdentifiers = async () => {
      try {
        const identifiers = await emailTemplatesService.getIdentifiers();
        setIdentifierOptions(identifiers);
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Failed to load identifiers",
        );
      }
    };
    void loadIdentifiers();
  }, []);

  const loadTemplates = useCallback(async () => {
    try {
      setLoading(true);
      const primarySort = sorting[0];
      const sortField =
        primarySort && SORTABLE_FIELDS.has(primarySort.id)
          ? (primarySort.id as
              | "name"
              | "identifier"
              | "category"
              | "status"
              | "isActive"
              | "updatedAt"
              | "createdAt")
          : "updatedAt";
      const sortDirection = primarySort?.desc ? "DESC" : "ASC";

      const response = await emailTemplatesService.getTemplates(
        {
          search: debouncedSearch,
          category: categoryFilter,
          status: statusFilter,
          identifier: identifierFilter,
        },
        {
          page: pageIndex + 1,
          pageSize,
        },
        {
          field: sortField,
          direction: sortDirection,
        },
      );

      setTemplates(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setPageCount(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load templates");
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, debouncedSearch, identifierFilter, pageIndex, pageSize, sorting, statusFilter]);

  useEffect(() => {
    void loadTemplates();
  }, [loadTemplates]);

  const handleActivate = useCallback(async (id: string) => {
    try {
      await emailTemplatesService.activateTemplate(id);
      toast.success("Template activated");
      await loadTemplates();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to activate template");
    }
  }, [loadTemplates]);

  const handleDelete = useCallback(async (id: string) => {
    if (
      !(await confirmAction({
        title: "Delete this email template?",
        description: "This cannot be undone.",
        confirmLabel: "Delete",
      }))
    )
      return;
    try {
      await emailTemplatesService.deleteTemplate(id);
      toast.success("Template deleted");
      await loadTemplates();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete template");
    }
  }, [loadTemplates]);

  const handleEdit = useCallback(
    (id: string) => {
      router.push(`/communications/email-templates/${id}/edit`);
    },
    [router],
  );

  const columns: ColumnDef<EmailTemplateEntity>[] = useMemo(
    () => [
      {
        accessorKey: "name",
        header: "Template Name",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)] flex items-center justify-center text-white flex-shrink-0">
              <Mail className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {row.original.name}
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
                {row.original.subject}
              </p>
            </div>
          </div>
        ),
      },
      {
        accessorKey: "identifier",
        header: "Identifier",
        cell: ({ row }) => (
          <span className="text-xs font-mono text-gray-700 dark:text-zinc-300">
            {row.original.identifier}
          </span>
        ),
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => (
          <Badge
            variant="secondary"
            className="bg-zinc-800 text-zinc-300 border-zinc-700"
          >
            {row.original.category}
          </Badge>
        ),
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant={row.original.isActive ? "default" : "secondary"}
            className={
              row.original.isActive
                ? "bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20"
                : "bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20 border-yellow-500/20"
            }
          >
            {row.original.status}
          </Badge>
        ),
      },
      {
        accessorKey: "sentCount",
        header: "Sent",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.sentCount.toLocaleString()}
          </span>
        ),
      },
      {
        accessorKey: "openRate",
        header: "Open Rate",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.openRate}%
          </span>
        ),
      },
      {
        accessorKey: "updatedAt",
        header: "Last Updated",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {new Date(row.original.updatedAt).toLocaleDateString()}
          </span>
        ),
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) =>
          canTemplateUpdate || canTemplateDelete ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="sm">
                  <MoreVertical className="w-4 h-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {canTemplateUpdate && (
                  <DropdownMenuItem onClick={() => void handleActivate(row.original.id)}>
                    <Power className="w-4 h-4 mr-2" />
                    Activate
                  </DropdownMenuItem>
                )}
                {canTemplateUpdate && (
                  <DropdownMenuItem
                    onClick={() => handleEdit(row.original.id)}
                  >
                    <Edit className="w-4 h-4 mr-2" />
                    Edit
                  </DropdownMenuItem>
                )}
                {canTemplateDelete && (
                  <DropdownMenuItem
                    className="text-red-600 dark:text-red-400"
                    onClick={() => void handleDelete(row.original.id)}
                  >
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
    ],
    [canTemplateDelete, canTemplateUpdate, handleActivate, handleDelete, handleEdit],
  );

  return (
    <>
      <PageHeader
        title="Email"
        breadcrumbs={[
          {
            label: "Communications",
            onClick: () => console.log("Navigate to Communications"),
          },
          { label: "Email" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadTemplates(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh templates",
            disabled: loading,
          },
          ...(canTemplateCreate
            ? [
                {
                  label: "Create Template",
                  icon: Plus,
                  onClick: () => router.push("/communications/email-templates/create"),
                  variant: "primary" as const,
                },
              ]
            : []),
        ]}
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search templates..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPageIndex(0);
                  }}
                  className="pl-10"
                />
              </div>

              <Select
                value={identifierFilter}
                onValueChange={(value) => {
                  setIdentifierFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[220px]">
                  <SelectValue placeholder="All Identifiers" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Identifiers</SelectItem>
                  {identifierOptions.map((item) => (
                    <SelectItem key={item.identifier} value={item.identifier}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={categoryFilter}
                onValueChange={(value) => {
                  setCategoryFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  <SelectItem value="transactional">Transactional</SelectItem>
                  <SelectItem value="marketing">Marketing</SelectItem>
                  <SelectItem value="notification">Notification</SelectItem>
                  <SelectItem value="system">System</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(value) => {
                  setStatusFilter(value);
                  setPageIndex(0);
                }}
              >
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="archived">Archived</SelectItem>
                </SelectContent>
              </Select>

              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="outline" size="sm" className="w-full md:w-auto">
                      <Settings2 className="w-4 h-4 mr-2" />
                      View
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-[200px]">
                    {table
                      .getAllColumns()
                      .filter((column) => column.getCanHide())
                      .map((column) => (
                        <DropdownMenuCheckboxItem
                          key={column.id}
                          className="capitalize"
                          checked={column.getIsVisible()}
                          onCheckedChange={(value) => column.toggleVisibility(!!value)}
                        >
                          {column.id}
                        </DropdownMenuCheckboxItem>
                      ))}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </div>
          </Card>
        }
      />

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={templates}
          onTableReady={setTable}
          manualPagination
          manualSorting
          pageIndex={pageIndex}
          pageSize={pageSize}
          pageCount={pageCount}
          totalRows={totalRows}
          onPageChange={setPageIndex}
          onPageSizeChange={(value) => {
            setPageSize(value);
            setPageIndex(0);
          }}
          onSortingChange={(next) => {
            setSorting(next);
            setPageIndex(0);
          }}
          loading={loading}
        />
      </div>
    </>
  );
}
