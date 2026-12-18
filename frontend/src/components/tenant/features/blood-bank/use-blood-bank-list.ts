"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { SortingState } from "@tanstack/react-table";
import { toast } from "sonner";
import type { PaginatedData } from "@/types/api";
import {
  buildListQuery,
  toSortBy,
  type ListQueryInput,
} from "./blood-bank.helpers";

interface UseBloodBankListOptions<T> {
  /** Receives the nestjs-paginate query string; must hit a server-paginated endpoint. */
  fetcher: (query: string) => Promise<PaginatedData<T>>;
  defaultSort?: string;
  initialPageSize?: number;
  filters?: ListQueryInput["filters"];
  ranges?: ListQueryInput["ranges"];
  errorMessage?: string;
  /**
   * Defaults to nestjs-paginate `filter.*` syntax. Pass `buildPlainListQuery`
   * for endpoints whose query DTO takes plain keys.
   */
  queryBuilder?: (input: ListQueryInput) => string;
}

/**
 * Server-driven list state for every Blood Bank table: search (debounced),
 * filters, sorting and paging are all sent to the API, and the page resets to 1
 * whenever the criteria change. A response that arrives after a newer request
 * was started is dropped, so fast typing cannot show stale rows.
 */
export function useBloodBankList<T>({
  fetcher,
  defaultSort = "createdAt:DESC",
  initialPageSize = 10,
  filters,
  ranges,
  errorMessage = "Failed to load data",
  queryBuilder = buildListQuery,
}: UseBloodBankListOptions<T>) {
  const [rows, setRows] = useState<T[]>([]);
  const [totalRows, setTotalRows] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const requestId = useRef(0);

  // Filter objects are rebuilt every render; compare by content instead.
  const filtersKey = JSON.stringify(filters ?? {});
  const rangesKey = JSON.stringify(ranges ?? {});

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, sorting, filtersKey, rangesKey, pageSize]);

  const query = useMemo(
    () =>
      queryBuilder({
        page,
        limit: pageSize,
        search: debouncedSearch,
        sortBy: toSortBy(sorting, defaultSort),
        filters: JSON.parse(filtersKey) as ListQueryInput["filters"],
        ranges: JSON.parse(rangesKey) as ListQueryInput["ranges"],
      }),
    [
      page,
      pageSize,
      debouncedSearch,
      sorting,
      defaultSort,
      filtersKey,
      rangesKey,
      queryBuilder,
    ],
  );

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);
    try {
      const response = await fetcher(query);
      if (current !== requestId.current) return;
      setRows(response.data);
      setTotalRows(response.meta.totalItems ?? response.data.length);
      setTotalPages(response.meta.totalPages ?? 1);
    } catch (error) {
      if (current !== requestId.current) return;
      toast.error(error instanceof Error ? error.message : errorMessage);
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [fetcher, query, errorMessage]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetCriteria = useCallback(() => {
    setSearch("");
    setDebouncedSearch("");
    setSorting([]);
    setPage(1);
  }, []);

  return {
    rows,
    totalRows,
    totalPages,
    loading,
    search,
    setSearch,
    sorting,
    setSorting,
    page,
    setPage,
    pageSize,
    setPageSize,
    reload: load,
    resetCriteria,
  };
}
