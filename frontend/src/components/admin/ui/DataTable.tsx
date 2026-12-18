"use client";

import {
  ColumnDef,
  PaginationState,
  Updater,
  functionalUpdate,
  flexRender,
  getCoreRowModel,
  useReactTable,
  getPaginationRowModel,
  getSortedRowModel,
  getFilteredRowModel,
  ColumnFiltersState,
  SortingState,
  VisibilityState,
  Table,
} from "@tanstack/react-table";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ReactNode, useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  Loader2,
} from "lucide-react";

interface DataTableProps<TData, TValue> {
  columns: ColumnDef<TData, TValue>[];
  data: TData[];
  onRowClick?: (item: TData) => void;
  mobileCard?: (item: TData) => ReactNode;
  emptyState?: ReactNode;
  onTableReady?: (table: Table<TData>) => void;
  footerContent?: ReactNode;
  searchPlaceholder?: string;
  manualPagination?: boolean;
  pageIndex?: number;
  pageSize?: number;
  pageCount?: number;
  totalRows?: number;
  onPageChange?: (pageIndex: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  manualSorting?: boolean;
  onSortingChange?: (sorting: SortingState) => void;
  loading?: boolean;
  loadingText?: string;
}

export function DataTable<TData, TValue>({
  columns,
  data,
  onRowClick,
  mobileCard,
  emptyState,
  onTableReady,
  footerContent,
  searchPlaceholder,
  manualPagination = false,
  pageIndex,
  pageSize,
  pageCount,
  totalRows,
  onPageChange,
  onPageSizeChange,
  manualSorting = false,
  onSortingChange,
  loading = false,
  loadingText = "Refreshing...",
}: DataTableProps<TData, TValue>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [columnFilters, setColumnFilters] = useState<ColumnFiltersState>([]);
  const [columnVisibility, setColumnVisibility] = useState<VisibilityState>({});
  const [globalFilter, setGlobalFilter] = useState("");
  const [pagination, setPagination] = useState({
    pageIndex: 0,
    pageSize: 10,
  });

  const resolvedPagination: PaginationState = manualPagination
    ? {
        pageIndex: pageIndex ?? 0,
        pageSize: pageSize ?? 10,
      }
    : pagination;

  const handlePaginationChange = (updater: Updater<PaginationState>) => {
    if (!manualPagination) {
      setPagination(updater);
      return;
    }

    const next = functionalUpdate(updater, resolvedPagination);
    if (next.pageIndex !== resolvedPagination.pageIndex) {
      onPageChange?.(next.pageIndex);
    }
    if (next.pageSize !== resolvedPagination.pageSize) {
      onPageSizeChange?.(next.pageSize);
      onPageChange?.(0);
    }
  };

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getPaginationRowModel: manualPagination ? undefined : getPaginationRowModel(),
    getSortedRowModel: manualSorting ? undefined : getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    onSortingChange: (updater) => {
      const nextSorting = functionalUpdate(updater, sorting);
      setSorting(nextSorting);
      onSortingChange?.(nextSorting);
    },
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: handlePaginationChange,
    manualPagination,
    manualSorting,
    pageCount: manualPagination ? pageCount : undefined,
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      globalFilter,
      pagination: resolvedPagination,
    },
  });

  useEffect(() => {
    if (onTableReady) {
      onTableReady(table);
    }
  }, [table, onTableReady]);

  return (
    <Card className="relative overflow-hidden">
      {searchPlaceholder && (
        <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
          <div className="relative max-w-sm">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-500 dark:text-zinc-400" />
            <Input
              placeholder={searchPlaceholder}
              value={globalFilter}
              onChange={(event) => setGlobalFilter(event.target.value)}
              className="pl-9"
            />
          </div>
        </div>
      )}
      {/* Desktop Table View - Hidden on Mobile */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            {table.getHeaderGroups().map((headerGroup) => (
              <tr
                key={headerGroup.id}
                className="border-b border-gray-200 dark:border-zinc-800"
              >
                {headerGroup.headers.map((header, index) => {
                  const meta = header.column.columnDef.meta as
                    | { headerClassName?: string }
                    | undefined;
                  const isLastColumn = index === headerGroup.headers.length - 1;
                  const stickyClass = isLastColumn
                    ? "sticky right-0 bg-gray-50 dark:bg-zinc-900 border-l border-gray-200 dark:border-zinc-800"
                    : "";
                  return (
                    <th
                      key={header.id}
                      className={`text-left py-2.5 px-3 text-sm font-semibold text-gray-700 dark:text-zinc-300 whitespace-nowrap ${meta?.headerClassName || ""} ${stickyClass}`}
                    >
                      {header.isPlaceholder ? null : (
                        <div className="flex items-center gap-2">
                          {header.column.getCanSort() ? (
                            <button
                              className="flex items-center gap-1 text-sm font-semibold leading-none hover:text-gray-900 dark:hover:text-white transition-colors [&_*]:font-inherit [&_*]:text-inherit"
                              onClick={header.column.getToggleSortingHandler()}
                            >
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext(),
                              )}
                              {{
                                asc: <ArrowUp className="w-3 h-3" />,
                                desc: <ArrowDown className="w-3 h-3" />,
                              }[header.column.getIsSorted() as string] ?? (
                                <ArrowUpDown className="w-3 h-3 opacity-40" />
                              )}
                            </button>
                          ) : (
                            flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )
                          )}
                        </div>
                      )}
                    </th>
                  );
                })}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.length > 0 ? (
              table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className={`border-b border-gray-200 dark:border-zinc-800 last:border-b-0 hover:bg-gray-50 dark:hover:bg-zinc-900/50 transition-colors ${onRowClick ? "cursor-pointer" : ""}`}
                  onClick={() => onRowClick?.(row.original)}
                >
                  {row.getVisibleCells().map((cell, index) => {
                    const meta = cell.column.columnDef.meta as
                      | { className?: string }
                      | undefined;
                    const isLastColumn =
                      index === row.getVisibleCells().length - 1;
                    const stickyClass = isLastColumn
                      ? "sticky right-0 bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800"
                      : "";
                    return (
                      <td
                        key={cell.id}
                        className={`py-2.5 px-3 text-sm ${meta?.className || ""} ${stickyClass}`}
                      >
                        {flexRender(
                          cell.column.columnDef.cell,
                          cell.getContext(),
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={columns.length}
                  className="text-center py-12 text-gray-600 dark:text-zinc-400"
                >
                  {emptyState || "No data found"}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Mobile Card View - Hidden on Desktop */}
      {mobileCard && (
        <div className="md:hidden space-y-3 p-3">
          {table.getRowModel().rows.length > 0 ? (
            table
              .getRowModel()
              .rows.map((row) => (
                <div key={row.id}>{mobileCard(row.original)}</div>
              ))
          ) : (
            <div className="text-center py-12">
              {emptyState || (
                <p className="text-gray-600 dark:text-zinc-400">
                  No data found
                </p>
              )}
            </div>
          )}
        </div>
      )}

      {/* Mobile Pagination - Hidden on Desktop */}
      <div className="md:hidden px-3 py-3 border-t border-gray-200 dark:border-zinc-800">
        <div className="flex items-center justify-between gap-3">
          {/* Page info */}
          <div className="text-sm text-gray-600 dark:text-zinc-400">
            Page {table.getState().pagination.pageIndex + 1} of{" "}
            {table.getPageCount()}
          </div>

          {/* Pagination buttons */}
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
              className="h-8 px-3"
            >
              <ChevronLeft className="w-4 h-4 mr-1" />
              Prev
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.nextPage()}
              disabled={!table.getCanNextPage()}
              className="h-8 px-3"
            >
              Next
              <ChevronRight className="w-4 h-4 ml-1" />
            </Button>
          </div>
        </div>
      </div>

      {/* Pagination */}
      <div className="hidden md:block px-4 py-3 border-t border-gray-200 dark:border-zinc-800">
        <div className="flex flex-col md:flex-row items-center justify-between gap-3">
          {/* Row count info */}
          <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-zinc-400">
            {footerContent ? (
              footerContent
            ) : (
              <span>
                {manualPagination
                  ? `${data.length} of ${totalRows ?? data.length} row(s)`
                  : `${table.getFilteredRowModel().rows.length} of ${data.length} row(s)`}{" "}
              </span>
            )}
          </div>

          <div className="flex flex-col md:flex-row items-center gap-3">
            {/* Rows per page */}
            <div className="flex items-center gap-2">
              <span className="text-sm text-gray-600 dark:text-zinc-400">
                Rows per page
              </span>
              <Select
                value={`${table.getState().pagination.pageSize}`}
                onValueChange={(value) => {
                  table.setPageSize(Number(value));
                }}
              >
                <SelectTrigger className="h-8 w-[70px]">
                  <SelectValue
                    placeholder={table.getState().pagination.pageSize}
                  />
                </SelectTrigger>
                <SelectContent side="top">
                  {[5, 10, 20, 30, 50].map((pageSize) => (
                    <SelectItem key={pageSize} value={`${pageSize}`}>
                      {pageSize}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Page info */}
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Page {table.getState().pagination.pageIndex + 1} of{" "}
              {table.getPageCount()}
            </div>

            {/* Pagination buttons */}
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                onClick={() => table.setPageIndex(0)}
                disabled={!table.getCanPreviousPage()}
                className="h-8 w-8 p-0"
              >
                <ChevronsLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => table.previousPage()}
                disabled={!table.getCanPreviousPage()}
                className="h-8 w-8 p-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => table.nextPage()}
                disabled={!table.getCanNextPage()}
                className="h-8 w-8 p-0"
              >
                <ChevronRight className="w-4 h-4" />
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => table.setPageIndex(table.getPageCount() - 1)}
                disabled={!table.getCanNextPage()}
                className="h-8 w-8 p-0"
              >
                <ChevronsRight className="w-4 h-4" />
              </Button>
            </div>
          </div>
        </div>
      </div>

      {loading && (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-white/70 dark:bg-black/70 backdrop-blur-[1px]">
          <div className="flex items-center gap-2 rounded-md border border-gray-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-3 py-2 text-sm text-gray-700 dark:text-zinc-200 shadow-sm">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span>{loadingText}</span>
          </div>
        </div>
      )}
    </Card>
  );
}
