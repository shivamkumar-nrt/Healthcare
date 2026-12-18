'use client';

import { useMemo, useState } from 'react';
import { clampPage, DEFAULT_PAGE_SIZE, pageSlice } from './pagination';

/** What defines a list: its search text, filter or tab, folded into one value. */
export type PageResetKey = string | number | boolean | null;

export interface PageState {
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  /** Also returns to page 1: page 4 of 10 rows is not page 4 of 50. */
  setPageSize: (pageSize: number) => void;
}

/**
 * The page and page size of one list.
 *
 * Back to page 1 whenever `resetKey` changes, so a new search starts at its
 * first page rather than on an empty fourth. A reload of the same list - after
 * posting a voucher, say - keeps the page the operator was on.
 *
 * The reset happens during render, from the key seen last time, rather than
 * in an effect: an effect would first paint (and, for a server-paged list,
 * fetch) the stale page and only then correct it.
 */
export function usePageState(
  resetKey: PageResetKey = null,
  initialPageSize: number = DEFAULT_PAGE_SIZE,
): PageState {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);
  const [seenKey, setSeenKey] = useState<PageResetKey>(resetKey);

  if (!Object.is(seenKey, resetKey)) {
    setSeenKey(resetKey);
    setPage(1);
  }

  const setPageSize = (next: number) => {
    setPageSizeState(next);
    setPage(1);
  };

  return { page: Object.is(seenKey, resetKey) ? page : 1, pageSize, setPage, setPageSize };
}

export interface PagedRows<T> extends PageState {
  /** The rows on the page being shown. */
  pageRows: T[];
  /** Every row in the list, across all pages. */
  total: number;
}

/**
 * Pages through a list the browser already holds in full.
 *
 * For an endpoint that answers with every matching row. A list the server
 * pages itself keeps its page in `usePageState` and asks for it instead, so
 * the browser never holds more than one page.
 */
export function usePagedRows<T>(
  rows: readonly T[],
  resetKey: PageResetKey = null,
  initialPageSize: number = DEFAULT_PAGE_SIZE,
): PagedRows<T> {
  const state = usePageState(resetKey, initialPageSize);
  // A list that shrank under the operator (a filter, a row decided and gone)
  // shows its last real page rather than an empty one past the end.
  const page = clampPage(state.page, rows.length, state.pageSize);
  const pageRows = useMemo(
    () => pageSlice(rows, page, state.pageSize),
    [rows, page, state.pageSize],
  );
  return { ...state, page, pageRows, total: rows.length };
}
