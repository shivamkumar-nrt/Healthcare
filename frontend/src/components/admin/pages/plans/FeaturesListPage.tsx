"use client";

import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useEffect, useState } from "react";
import {
  Search,
  MoreVertical,
  Eye,
  Edit,
  Settings2,
  Sparkles,
  RefreshCw,
  RotateCcw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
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
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { ColumnDef, SortingState, Table } from "@tanstack/react-table";
import { DataTable } from "@/components/admin/ui/DataTable";
import { QuickViewFeature } from "@/components/admin/pages/plans/QuickViewFeature";
import {
  featuresService,
  type FeatureEntity,
  type FeatureSort,
} from "@/services/features.service";
import { getFeatureCategoryDisplay } from "@/lib/feature-categories";

type Feature = FeatureEntity;

const formatDate = (value?: string | null) =>
  value ? new Date(value).toISOString().slice(0, 10) : "-";

export function FeaturesListPage() {
  const { isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canFeatureUpdate = can("feature", ["update", "edit"]);

  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [table, setTable] = useState<Table<Feature> | null>(null);
  const [features, setFeatures] = useState<Feature[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [categories, setCategories] = useState<string[]>([]);
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [editingFeature, setEditingFeature] = useState<Feature | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [quickViewFeature, setQuickViewFeature] = useState<Feature | null>(
    null,
  );
  const [isQuickViewOpen, setIsQuickViewOpen] = useState(false);

  const resolveSort = useCallback(
    (state: SortingState): FeatureSort | undefined => {
      const activeSort = state[0];
      if (!activeSort) return undefined;
      const direction = activeSort.desc ? "DESC" : "ASC";

      switch (activeSort.id) {
        case "title":
          return { field: "title", direction };
        case "slug":
          return { field: "slug", direction };
        case "category":
          return { field: "category", direction };
        case "isActive":
          return { field: "isActive", direction };
        case "createdAt":
          return { field: "createdAt", direction };
        default:
          return undefined;
      }
    },
    [],
  );

  const fetchFeatures = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      const response = await featuresService.getFeatures(
        {
          search: debouncedSearchQuery,
          category: categoryFilter,
          status: statusFilter as "all" | "active" | "inactive",
        },
        {
          page: currentPage,
          pageSize,
        },
        resolveSort(sorting),
      );

      setFeatures(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);

      if (
        response.meta.currentPage &&
        response.meta.currentPage !== currentPage
      ) {
        setCurrentPage(response.meta.currentPage);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load features");
    } finally {
      setIsLoading(false);
    }
  }, [
    categoryFilter,
    currentPage,
    debouncedSearchQuery,
    pageSize,
    resolveSort,
    sorting,
    statusFilter,
  ]);

  useEffect(() => {
    void fetchFeatures();
  }, [fetchFeatures]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchQuery(searchQuery);
    }, 400);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    setCurrentPage(1);
  }, [categoryFilter, debouncedSearchQuery, sorting, statusFilter]);

  useEffect(() => {
    const fetchCategories = async () => {
      try {
        const response = await featuresService.getCategories();
        setCategories(response);
      } catch {
        setCategories([]);
      }
    };

    void fetchCategories();
  }, []);

  const resetFilters = () => {
    setSearchQuery("");
    setDebouncedSearchQuery("");
    setCategoryFilter("all");
    setStatusFilter("all");
    setSorting([]);
    setCurrentPage(1);
    setPageSize(10);
  };

  const handleQuickView = (feature: Feature) => {
    setQuickViewFeature(feature);
    setIsQuickViewOpen(true);
  };

  const handleOpenEdit = (feature: Feature) => {
    setEditingFeature(feature);
    setEditTitle(feature.title);
    setEditDescription(feature.description || "");
    setIsEditOpen(true);
  };

  const handleSaveEdit = async () => {
    if (!editingFeature) return;

    try {
      setIsSaving(true);
      await featuresService.updateFeature(editingFeature.id, {
        title: editTitle.trim(),
        description: editDescription.trim(),
      });
      setIsEditOpen(false);
      setEditingFeature(null);
      await fetchFeatures();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update feature");
    } finally {
      setIsSaving(false);
    }
  };

  const columns: ColumnDef<Feature>[] = [
    {
      accessorKey: "title",
      header: "Feature Name",
      cell: ({ row }) => (
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
            <Sparkles className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">
              {row.original.title}
            </p>
            <p className="text-xs text-gray-600 dark:text-zinc-400 line-clamp-1">
              {row.original.description || "-"}
            </p>
          </div>
        </div>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "slug",
      header: "Slug",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {row.original.slug}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "category",
      header: "Category",
      cell: ({ row }) => (
        <span className="text-sm text-gray-900 dark:text-white">
          {getFeatureCategoryDisplay(row.original).label}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "isActive",
      header: "Status",
      cell: ({ row }) => {
        const isActive = row.original.isActive;
        return (
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${
              isActive
                ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
                : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
            }`}
          >
            {isActive ? "Active" : "Inactive"}
          </span>
        );
      },
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "createdAt",
      header: "Created",
      cell: ({ row }) => (
        <span className="text-sm text-gray-600 dark:text-zinc-400">
          {formatDate(row.original.createdAt)}
        </span>
      ),
      enableSorting: true,
      enableHiding: true,
    },
    {
      accessorKey: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div onClick={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-600 dark:text-zinc-400"
              >
                <MoreVertical className="w-4 h-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => handleQuickView(row.original)}>
                <Eye className="w-4 h-4 mr-2" />
                View Details
              </DropdownMenuItem>
              {canFeatureUpdate && (
                <DropdownMenuItem onClick={() => handleOpenEdit(row.original)}>
                  <Edit className="w-4 h-4 mr-2" />
                  Edit Feature
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ),
      enableSorting: false,
      enableHiding: false,
    },
  ];

  return (
    <>
      <PageHeader
        title="Features"
        breadcrumbs={[
          { label: "Plans", onClick: () => console.log("Navigate to Plans") },
          { label: "Features" },
        ]}
        actions={[
          {
            label: "Refresh",
            icon: RefreshCw,
            onClick: () => void fetchFeatures(),
            variant: "outline",
            iconOnly: true,
            tooltip: "Refresh features",
            disabled: isLoading,
          },
        ]}
        filterTooltip="Filter features"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
        filterPanel={
          <Card className="p-4">
            <div className="flex flex-col md:flex-row gap-3">
              <div className="flex-1 relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
                <Input
                  placeholder="Search features..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-10"
                />
              </div>

              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category} value={category}>
                      {getFeatureCategoryDisplay({ category }).label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[180px] h-9">
                  <SelectValue placeholder="All Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="inactive">Inactive</SelectItem>
                </SelectContent>
              </Select>

              <Button
                variant="outline"
                className="w-full md:w-auto h-9"
                onClick={resetFilters}
              >
                <RotateCcw className="w-4 h-4 mr-2" />
                Reset
              </Button>

              {table && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className="w-full md:w-auto h-9"
                      title="View columns"
                    >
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
                          onCheckedChange={(value) =>
                            column.toggleVisibility(!!value)
                          }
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
          data={features}
          onRowClick={handleQuickView}
          loading={isLoading}
          loadingText="Refreshing features..."
          onTableReady={(t) => setTable(t)}
          manualPagination
          manualSorting
          pageIndex={currentPage - 1}
          pageSize={pageSize}
          pageCount={totalPages}
          totalRows={totalRows}
          onPageChange={(pageIndex) => setCurrentPage(pageIndex + 1)}
          onPageSizeChange={(size) => setPageSize(size)}
          onSortingChange={setSorting}
          mobileCard={(feature) => (
            <Card className="p-3 cursor-pointer" onClick={() => handleQuickView(feature)}>
              <div className="flex items-start justify-between gap-3 mb-2">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                    <Sparkles className="w-4 h-4 text-primary" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-gray-900 dark:text-white truncate">
                      {feature.title}
                    </div>
                    <div className="text-xs text-gray-600 dark:text-zinc-400 truncate">
                      {feature.slug}
                    </div>
                  </div>
                </div>
                <div onClick={(event) => event.stopPropagation()}>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 flex-shrink-0 text-gray-600 dark:text-zinc-400"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => handleQuickView(feature)}>
                      <Eye className="w-4 h-4 mr-2" />
                      View Details
                    </DropdownMenuItem>
                    {canFeatureUpdate && (
                      <DropdownMenuItem onClick={() => handleOpenEdit(feature)}>
                        <Edit className="w-4 h-4 mr-2" />
                        Edit Feature
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
                </div>
              </div>
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  <span className="text-gray-600 dark:text-zinc-400">
                    {getFeatureCategoryDisplay(feature).label}
                  </span>
                  <span className="text-gray-400">|</span>
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-medium ${
                      feature.isActive
                        ? "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400"
                        : "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400"
                    }`}
                  >
                    {feature.isActive ? "Active" : "Inactive"}
                  </span>
                </div>
                <span className="text-gray-600 dark:text-zinc-400">
                  {formatDate(feature.createdAt)}
                </span>
              </div>
            </Card>
          )}
          emptyState={
            <div className="p-12 text-center">
              <Sparkles className="w-12 h-12 mx-auto mb-3 text-gray-400" />
              <p className="text-gray-600 dark:text-zinc-400">
                {isLoading
                  ? "Loading features..."
                  : error
                    ? `Failed to load features: ${error}`
                    : "No features found"}
              </p>
            </div>
          }
          footerContent={
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Showing {features.length} of {totalRows} features
            </div>
          }
        />
      </div>

      <QuickViewFeature
        feature={quickViewFeature}
        open={isQuickViewOpen}
        onClose={() => setIsQuickViewOpen(false)}
      />

      <Dialog
        open={isEditOpen}
        onOpenChange={(open) => setIsEditOpen(canFeatureUpdate && open)}
      >
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-black border-gray-200 dark:border-zinc-800">
          <DialogHeader>
            <DialogTitle>Edit Feature</DialogTitle>
          </DialogHeader>
          <div className="space-y-5">
            <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900 p-4">
              <p className="text-xs text-gray-600 dark:text-zinc-400">
                Update only the display title and description for this feature.
              </p>
            </div>

            <div className="space-y-2">
              <Label
                htmlFor="feature-title"
                className="text-xs font-medium text-gray-900 dark:text-white"
              >
                Title
              </Label>
              <Input
                id="feature-title"
                value={editTitle}
                disabled={!canFeatureUpdate}
                onChange={(e) => setEditTitle(e.target.value)}
                placeholder="Feature title"
              />
            </div>
            <div className="space-y-2">
              <Label
                htmlFor="feature-description"
                className="text-xs font-medium text-gray-900 dark:text-white"
              >
                Description
              </Label>
              <Textarea
                id="feature-description"
                value={editDescription}
                disabled={!canFeatureUpdate}
                onChange={(e) => setEditDescription(e.target.value)}
                placeholder="Feature description"
                rows={4}
              />
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setIsEditOpen(false)}
                disabled={isSaving}
              >
                Cancel
              </Button>
              <Button
                onClick={() => void handleSaveEdit()}
                disabled={
                  !canFeatureUpdate ||
                  isSaving ||
                  !editTitle.trim() ||
                  !editDescription.trim()
                }
              >
                Save
              </Button>
            </DialogFooter>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
