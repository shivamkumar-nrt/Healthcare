'use client';

import React from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Loader2 } from 'lucide-react';
import { count } from '@/lib/format';
import { Select } from '@/components/ui/Select';
import {
  clampPage,
  PAGE_SIZE_OPTIONS,
  pageCount,
  pageRange,
  pageWindow,
} from '@/lib/pagination';

interface PaginationProps {
  page: number;
  pageSize: number;
  /** Every row in the list, not just this page. */
  total: number;
  onPageChange: (page: number) => void;
  /** Omit to hide the rows-per-page picker. */
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
  /** What the rows are, plural: "Showing 1–25 of 312 batches". */
  noun?: string;
  /**
   * `full` sits under a table. `compact` is a single line for side panels,
   * cards and modals, where a row of page buttons would crowd the content.
   */
  variant?: 'full' | 'compact';
  /** For short side lists that usually fit: no footer until there is a page 2. */
  hideWhenSinglePage?: boolean;
  isLoading?: boolean;
  className?: string;
}

const BUTTON =
  'min-w-8 h-8 px-2 inline-flex items-center justify-center rounded-lg border border-border bg-card text-foreground font-bold tabular-nums hover:border-primary disabled:opacity-40 disabled:hover:border-border disabled:cursor-not-allowed transition-colors';
const COMPACT_BUTTON =
  'w-6 h-6 inline-flex items-center justify-center rounded-md border border-border bg-card text-foreground hover:border-primary disabled:opacity-40 disabled:hover:border-border disabled:cursor-not-allowed transition-colors';

/**
 * The footer under every list: where you are, how many there are, and the
 * way to the rest.
 *
 * Draws nothing for an empty list - the table already says it is empty.
 */
export default function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = PAGE_SIZE_OPTIONS,
  noun = 'rows',
  variant = 'full',
  hideWhenSinglePage = false,
  isLoading = false,
  className = '',
}: PaginationProps) {
  if (total <= 0) return null;

  const pages = pageCount(total, pageSize);
  if (hideWhenSinglePage && pages <= 1) return null;

  const current = clampPage(page, total, pageSize);
  const { from, to } = pageRange(current, pageSize, total);
  const go = (target: number) => {
    const next = clampPage(target, total, pageSize);
    if (next !== current) onPageChange(next);
  };
  const isFirst = current <= 1;
  const isLast = current >= pages;

  if (variant === 'compact') {
    return (
      <nav
        aria-label={`${noun} pages`}
        className={`flex items-center justify-between gap-2 pt-2 text-[11px] text-muted-foreground tabular-nums ${className}`}
      >
        <span>
          {count(from)}–{count(to)} of {count(total)}
        </span>
        <div className="flex items-center gap-1.5">
          {isLoading && <Loader2 className="w-3 h-3 animate-spin text-primary-emphasis" />}
          <button
            type="button"
            onClick={() => go(current - 1)}
            disabled={isFirst}
            aria-label="Previous page"
            className={COMPACT_BUTTON}
          >
            <ChevronLeft className="w-3 h-3" />
          </button>
          <span className="text-foreground font-bold">
            {count(current)} / {count(pages)}
          </span>
          <button
            type="button"
            onClick={() => go(current + 1)}
            disabled={isLast}
            aria-label="Next page"
            className={COMPACT_BUTTON}
          >
            <ChevronRight className="w-3 h-3" />
          </button>
        </div>
      </nav>
    );
  }

  const sizes = pageSizeOptions.includes(pageSize)
    ? pageSizeOptions
    : [...pageSizeOptions, pageSize].sort((a, b) => a - b);

  return (
    <nav
      aria-label={`${noun} pages`}
      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-border text-xs text-muted-foreground ${className}`}
    >
      <div className="flex items-center gap-2 tabular-nums">
        {isLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-primary-emphasis" />}
        <span>
          Showing{' '}
          <span className="text-foreground font-bold">
            {count(from)}–{count(to)}
          </span>{' '}
          of <span className="text-foreground font-bold">{count(total)}</span> {noun}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {onPageSizeChange && (
          <div className="flex items-center gap-1.5">
            Rows
            <span className="w-[4.5rem]">
              <Select
                size="sm"
                value={pageSize}
                onChange={(next) => onPageSizeChange(Number(next))}
                options={sizes.map((size) => ({ value: String(size), label: String(size) }))}
                searchable={false}
                minListWidth={72}
                aria-label="Rows per page"
              />
            </span>
          </div>
        )}

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => go(1)}
            disabled={isFirst}
            aria-label="First page"
            className={BUTTON}
          >
            <ChevronsLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => go(current - 1)}
            disabled={isFirst}
            aria-label="Previous page"
            className={BUTTON}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          {pageWindow(current, pages).map((marker, index) =>
            marker === 'gap' ? (
              <span key={`gap-${index}`} className="px-1 text-muted-foreground" aria-hidden>
                …
              </span>
            ) : (
              <button
                key={marker}
                type="button"
                onClick={() => go(marker)}
                aria-label={`Page ${marker}`}
                aria-current={marker === current ? 'page' : undefined}
                className={
                  marker === current
                    ? `${BUTTON} bg-primary text-primary-foreground border-primary hover:border-primary`
                    : BUTTON
                }
              >
                {count(marker)}
              </button>
            ),
          )}
          <button
            type="button"
            onClick={() => go(current + 1)}
            disabled={isLast}
            aria-label="Next page"
            className={BUTTON}
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => go(pages)}
            disabled={isLast}
            aria-label="Last page"
            className={BUTTON}
          >
            <ChevronsRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </nav>
  );
}
