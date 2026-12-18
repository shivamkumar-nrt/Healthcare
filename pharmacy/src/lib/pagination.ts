/**
 * Page arithmetic, shared by every list in the app.
 *
 * Kept free of React so the rules are tested once: a page number is counted
 * from 1, a page past the end is pulled back to the last real page (a list
 * can shrink between two clicks, and an empty page reads as "no data"), and
 * an empty list still has one page, so the footer never says "page 1 of 0".
 */

export const PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const;

/** Rows per page when a screen does not ask for another size. */
export const DEFAULT_PAGE_SIZE = 25;

/** Never below 1: an empty list is one empty page, not zero pages. */
export function pageCount(total: number, pageSize: number): number {
  const size = Math.max(1, Math.trunc(pageSize) || 1);
  return Math.max(1, Math.ceil(Math.max(0, total) / size));
}

/** The page to show, pulled back inside 1..pageCount. */
export function clampPage(page: number, total: number, pageSize: number): number {
  const wanted = Number.isFinite(page) ? Math.trunc(page) : 1;
  return Math.min(Math.max(1, wanted), pageCount(total, pageSize));
}

/** The rows on one page of a list the browser already holds in full. */
export function pageSlice<T>(rows: readonly T[], page: number, pageSize: number): T[] {
  const size = Math.max(1, Math.trunc(pageSize) || 1);
  const current = clampPage(page, rows.length, size);
  const start = (current - 1) * size;
  return rows.slice(start, start + size);
}

/**
 * The 1-based positions a page covers, for "Showing 26–50 of 312".
 * `from` is 0 when there is nothing to show.
 */
export function pageRange(
  page: number,
  pageSize: number,
  total: number,
): { from: number; to: number } {
  if (total <= 0) return { from: 0, to: 0 };
  const size = Math.max(1, Math.trunc(pageSize) || 1);
  const current = clampPage(page, total, size);
  const from = (current - 1) * size + 1;
  return { from, to: Math.min(total, from + size - 1) };
}

export type PageMarker = number | 'gap';

/**
 * Which page buttons to draw: always the first and last, the current page
 * with `siblings` either side, and a gap wherever pages are skipped. A gap
 * that would hide a single page shows that page instead, so the row never
 * reads "1 … 3".
 */
export function pageWindow(page: number, pages: number, siblings = 1): PageMarker[] {
  const last = Math.max(1, Math.trunc(pages));
  const current = Math.min(Math.max(1, Math.trunc(page)), last);
  const start = Math.max(1, current - siblings);
  const end = Math.min(last, current + siblings);

  const markers: PageMarker[] = [];
  if (start > 1) {
    markers.push(1);
    if (start === 3) markers.push(2);
    else if (start > 3) markers.push('gap');
  }
  for (let value = start; value <= end; value += 1) markers.push(value);
  if (end < last) {
    if (end === last - 2) markers.push(last - 1);
    else if (end < last - 2) markers.push('gap');
    markers.push(last);
  }
  return markers;
}
