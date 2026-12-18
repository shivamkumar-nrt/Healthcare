"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Search,
  Plus,
  FileText,
  MoreVertical,
  Edit,
  Trash2,
  Eye,
  Settings2,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";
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
import { cmsPagesService, type CmsPageItem } from "@/services/cms-pages.service";
import { confirmAction } from "@/components/ui/confirm-dialog";

const sortableColumns = new Set([
  "title",
  "slug",
  "status",
  "wordCount",
  "viewsCount",
  "updatedAt",
  "createdAt",
]);

type CmsSortableField =
  | "title"
  | "slug"
  | "status"
  | "wordCount"
  | "viewsCount"
  | "updatedAt"
  | "createdAt";

export function CMSPagesPage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canCmsCreate = can("cms_page", "create");
  const canCmsUpdate = can("cms_page", "update");
  const canCmsDelete = can("cms_page", "delete");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<CmsPageItem> | null>(null);
  const [pages, setPages] = useState<CmsPageItem[]>([]);
  const [pageIndex, setPageIndex] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [pageCount, setPageCount] = useState(0);
  const [totalRows, setTotalRows] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sorting, setSorting] = useState<SortingState>([
    { id: "updatedAt", desc: true },
  ]);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 350);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const loadPages = useCallback(async () => {
    try {
      setLoading(true);
      const primarySort = sorting[0];
      const sortField: CmsSortableField =
        primarySort && sortableColumns.has(primarySort.id)
          ? (primarySort.id as CmsSortableField)
          : "updatedAt";
      const sortDirection = primarySort?.desc ? "DESC" : "ASC";

      const response = await cmsPagesService.getPages(
        {
          search: debouncedSearch,
          status: statusFilter,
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

      setPages(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setPageCount(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load pages");
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, pageIndex, pageSize, sorting, statusFilter]);

  useEffect(() => {
    void loadPages();
  }, [loadPages]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (
        !(await confirmAction({
          title: "Delete this page?",
          description: "The page is taken off the site. This cannot be undone.",
          confirmLabel: "Delete",
        }))
      )
        return;
      try {
        await cmsPagesService.deletePage(id);
        toast.success("Page deleted");
        await loadPages();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to delete page");
      }
    },
    [loadPages],
  );

  const columns: ColumnDef<CmsPageItem>[] = useMemo(
    () => [
      {
        accessorKey: "title",
        header: "Page Title",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)] flex items-center justify-center text-white flex-shrink-0">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {row.original.title}
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400">
                /{row.original.slug}
              </p>
            </div>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => (
          <Badge
            variant={row.original.status === "published" ? "default" : "secondary"}
            className={
              row.original.status === "published"
                ? "bg-green-500/10 text-green-500 hover:bg-green-500/20 border-green-500/20"
                : "bg-yellow-500/10 text-yellow-500 hover:bg-yellow-500/20 border-yellow-500/20"
            }
          >
            {row.original.status}
          </Badge>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "wordCount",
        header: "Words",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.wordCount.toLocaleString()}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "viewsCount",
        header: "Views",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.viewsCount.toLocaleString()}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "updatedAt",
        header: "Last Updated",
        cell: ({ row }) => (
          <div>
            <p className="text-sm text-gray-900 dark:text-white">
              {new Date(row.original.updatedAt).toLocaleDateString()}
            </p>
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              by {row.original.updatedByName}
            </p>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        id: "actions",
        header: "Actions",
        cell: ({ row }) => (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="sm">
                <MoreVertical className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem>
                <Eye className="w-4 h-4 mr-2" />
                Preview
              </DropdownMenuItem>
              {canCmsUpdate && (
                <DropdownMenuItem
                  onClick={() => router.push(`/cms/pages/${row.original.id}/edit`)}
                >
                  <Edit className="w-4 h-4 mr-2" />
                  Edit
                </DropdownMenuItem>
              )}
              {canCmsDelete && (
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
        ),
        enableSorting: false,
        enableHiding: false,
      },
    ],
    [canCmsDelete, canCmsUpdate, handleDelete, router],
  );

  return (
    <>
      <PageHeader
        title="Pages"
        breadcrumbs={[
          { label: "CMS", onClick: () => undefined },
          { label: "Pages" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadPages(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh",
            disabled: loading,
          },
          ...(canCmsCreate
            ? [
                {
                  label: "Create Page",
                  icon: Plus,
                  onClick: () => router.push("/cms/create-page"),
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
                  placeholder="Search pages..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPageIndex(0);
                  }}
                  className="pl-10"
                />
              </div>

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
                  <SelectItem value="published">Published</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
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

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={pages}
          onTableReady={setTable}
          manualPagination
          pageIndex={pageIndex}
          pageSize={pageSize}
          pageCount={pageCount}
          totalRows={totalRows}
          onPageChange={setPageIndex}
          onPageSizeChange={setPageSize}
          manualSorting
          onSortingChange={setSorting}
          loading={loading}
        />
      </div>
    </>
  );
}
