/**
 * Which rows of a long, fixed-height list to draw.
 *
 * Only the rows in view, plus `overscan` either side, are put in the page;
 * spacers of `padTop` / `padBottom` keep the scroll height and the scrollbar
 * as if every row were there. `scrollTop` is measured from the first row.
 */
export function virtualWindow(input: {
  count: number;
  rowHeight: number;
  scrollTop: number;
  viewportHeight: number;
  overscan?: number;
}): { start: number; end: number; padTop: number; padBottom: number } {
  const { count, rowHeight } = input;
  if (count <= 0 || rowHeight <= 0) return { start: 0, end: 0, padTop: 0, padBottom: 0 };
  const overscan = input.overscan ?? 8;
  const first = Math.floor(Math.max(0, input.scrollTop) / rowHeight);
  const visible = Math.ceil(Math.max(0, input.viewportHeight) / rowHeight) + 1;
  const start = Math.min(count, Math.max(0, first - overscan));
  const end = Math.min(count, first + visible + overscan);
  return {
    start,
    end: Math.max(start, end),
    padTop: start * rowHeight,
    padBottom: (count - Math.max(start, end)) * rowHeight,
  };
}

/**
 * The scroll position that brings row `index` into view, moving as little as
 * possible; null when it is already fully in view.
 */
export function scrollToRow(input: {
  index: number;
  rowHeight: number;
  scrollTop: number;
  viewportHeight: number;
}): number | null {
  const top = input.index * input.rowHeight;
  const bottom = top + input.rowHeight;
  if (top < input.scrollTop) return top;
  if (bottom > input.scrollTop + input.viewportHeight) return bottom - input.viewportHeight;
  return null;
}
