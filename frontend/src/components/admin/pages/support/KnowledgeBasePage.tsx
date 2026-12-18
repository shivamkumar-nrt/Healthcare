"use client";

import { useRouter } from "next/navigation";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  MoreHorizontal,
  Eye,
  Edit,
  Trash2,
  BookOpen,
  Search,
  Settings2,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
  knowledgeBaseService,
  type KnowledgeBaseArticleItem,
} from "@/services/knowledge-base.service";
import {
  categoryConfig,
  knowledgeBaseCategories,
  statusConfig,
} from "./knowledge-base.constants";
import { confirmAction } from "@/components/ui/confirm-dialog";

const sortableColumns = new Set([
  "articleNumber",
  "title",
  "category",
  "status",
  "viewsCount",
  "helpfulCount",
  "notHelpfulCount",
  "updatedAt",
  "createdAt",
]);

export function KnowledgeBasePage() {
  const router = useRouter();
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canKnowledgeBaseCreate = can("knowledge_base", "create");
  const canKnowledgeBaseUpdate = can("knowledge_base", "update");
  const canKnowledgeBaseDelete = can("knowledge_base", "delete");

  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [table, setTable] = useState<Table<KnowledgeBaseArticleItem> | null>(null);
  const [articles, setArticles] = useState<KnowledgeBaseArticleItem[]>([]);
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

  const loadArticles = useCallback(async () => {
    try {
      setLoading(true);
      const primarySort = sorting[0];
      const sortField =
        primarySort && sortableColumns.has(primarySort.id)
          ? (primarySort.id as
              | "articleNumber"
              | "title"
              | "category"
              | "status"
              | "viewsCount"
              | "helpfulCount"
              | "notHelpfulCount"
              | "updatedAt"
              | "createdAt")
          : "updatedAt";
      const sortDirection = primarySort?.desc ? "DESC" : "ASC";

      const response = await knowledgeBaseService.getArticles(
        {
          search: debouncedSearch,
          status: statusFilter,
          category: categoryFilter,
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

      setArticles(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setPageCount(response.meta.totalPages ?? 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to load articles");
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, debouncedSearch, pageIndex, pageSize, sorting, statusFilter]);

  useEffect(() => {
    void loadArticles();
  }, [loadArticles]);

  const handleDelete = useCallback(
    async (id: string) => {
      if (
        !(await confirmAction({
          title: "Delete this article?",
          description: "This cannot be undone.",
          confirmLabel: "Delete",
        }))
      )
        return;
      try {
        await knowledgeBaseService.deleteArticle(id);
        toast.success("Article deleted");
        await loadArticles();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Failed to delete article");
      }
    },
    [loadArticles],
  );

  const columns: ColumnDef<KnowledgeBaseArticleItem>[] = useMemo(
    () => [
      {
        accessorKey: "articleNumber",
        header: "Article ID",
        cell: ({ row }) => (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
              <BookOpen className="w-5 h-5 text-[var(--brand-primary)]" />
            </div>
            <span className="font-mono text-sm font-medium text-gray-900 dark:text-white">
              {row.original.articleNumber}
            </span>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "title",
        header: "Title",
        cell: ({ row }) => (
          <div className="max-w-md">
            <p className="font-medium text-sm text-gray-900 dark:text-white truncate">
              {row.original.title}
            </p>
            <p className="text-xs text-gray-500 dark:text-zinc-400 truncate">
              {row.original.excerpt}
            </p>
          </div>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "category",
        header: "Category",
        cell: ({ row }) => {
          const category = row.original.category as keyof typeof categoryConfig;
          const config = categoryConfig[category];
          return (
            <Badge variant="secondary" className={config.className}>
              {config.label}
            </Badge>
          );
        },
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "status",
        header: "Status",
        cell: ({ row }) => {
          const status = row.original.status as keyof typeof statusConfig;
          const config = statusConfig[status];
          return (
            <Badge variant="secondary" className={config.className}>
              {config.label}
            </Badge>
          );
        },
        enableSorting: true,
        enableHiding: true,
      },
      {
        accessorKey: "authorName",
        header: "Author",
        cell: ({ row }) => (
          <span className="text-sm text-gray-900 dark:text-white">
            {row.original.authorName}
          </span>
        ),
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "viewsCount",
        header: "Views",
        cell: ({ row }) => (
          <span className="text-sm text-gray-600 dark:text-zinc-400">
            {row.original.viewsCount.toLocaleString()}
          </span>
        ),
        enableSorting: true,
        enableHiding: true,
      },
      {
        id: "helpfulness",
        header: "Helpful",
        cell: ({ row }) => {
          const total = row.original.helpfulCount + row.original.notHelpfulCount;
          const percentage =
            total > 0 ? Math.round((row.original.helpfulCount / total) * 100) : 0;
          return (
            <div className="text-sm">
              <span className="text-gray-900 dark:text-white font-medium">
                {percentage}%
              </span>
              <span className="text-xs text-gray-500 dark:text-zinc-400 ml-1">
                ({row.original.helpfulCount}/{total})
              </span>
            </div>
          );
        },
        enableSorting: false,
        enableHiding: true,
      },
      {
        accessorKey: "updatedAt",
        header: "Last Updated",
        cell: ({ row }) => (
          <span className="text-xs text-gray-600 dark:text-zinc-400">
            {new Date(row.original.updatedAt).toLocaleDateString()}
          </span>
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
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-600 dark:text-zinc-400"
              >
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                onClick={() => router.push(`/support/knowledge-base/${row.original.id}`)}
              >
                <Eye className="mr-2 h-4 w-4" />
                View Article
              </DropdownMenuItem>
              {canKnowledgeBaseUpdate && (
                <DropdownMenuItem
                  onClick={() =>
                    router.push(`/support/knowledge-base/${row.original.id}/edit`)
                  }
                >
                  <Edit className="mr-2 h-4 w-4" />
                  Edit
                </DropdownMenuItem>
              )}
              {canKnowledgeBaseDelete && (
                <DropdownMenuItem
                  className="text-red-600 dark:text-red-400"
                  onClick={() => void handleDelete(row.original.id)}
                >
                  <Trash2 className="mr-2 h-4 w-4" />
                  Delete Article
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        ),
        enableSorting: false,
        enableHiding: false,
      },
    ],
    [canKnowledgeBaseDelete, canKnowledgeBaseUpdate, handleDelete, router],
  );

  return (
    <>
      <PageHeader
        title="Knowledge Base"
        breadcrumbs={[{ label: "Support" }, { label: "Knowledge Base" }]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void loadArticles(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh",
            disabled: loading,
          },
          ...(canKnowledgeBaseCreate
            ? [
                {
                  label: "Create Article",
                  icon: Plus,
                  onClick: () => router.push("/support/knowledge-base/create"),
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
                  placeholder="Search articles..."
                  value={searchQuery}
                  onChange={(event) => {
                    setSearchQuery(event.target.value);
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
                  <SelectItem value="archived">Archived</SelectItem>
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
                  {knowledgeBaseCategories.map((category) => (
                    <SelectItem key={category} value={category}>
                      {categoryConfig[category].label}
                    </SelectItem>
                  ))}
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

      <div className={`px-4 pb-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <DataTable
          columns={columns}
          data={articles}
          onTableReady={(instance) => setTable(instance)}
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
          mobileCard={(article) => (
            <Card className="p-3">
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-[var(--brand-primary)]/10 flex items-center justify-center flex-shrink-0">
                    <BookOpen className="w-4 h-4 text-[var(--brand-primary)]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white">
                      {article.articleNumber}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {article.title}
                    </div>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 flex-shrink-0 text-gray-600 dark:text-zinc-400"
                  onClick={() => router.push(`/support/knowledge-base/${article.id}`)}
                >
                  <Eye className="w-4 h-4" />
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs mb-2">
                <Badge
                  variant="secondary"
                  className={
                    categoryConfig[article.category as keyof typeof categoryConfig].className
                  }
                >
                  {
                    categoryConfig[article.category as keyof typeof categoryConfig]
                      .label
                  }
                </Badge>
                <Badge
                  variant="secondary"
                  className={statusConfig[article.status as keyof typeof statusConfig].className}
                >
                  {statusConfig[article.status as keyof typeof statusConfig].label}
                </Badge>
              </div>
              <div className="flex items-center justify-between text-xs text-gray-600 dark:text-zinc-400">
                <span>By {article.authorName}</span>
                <span>{article.viewsCount.toLocaleString()} views</span>
              </div>
            </Card>
          )}
        />
      </div>
    </>
  );
}

