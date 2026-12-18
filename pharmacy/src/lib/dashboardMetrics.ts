/**
 * The arithmetic behind the 23-11-2026 dashboard and its More Shortcuts panel:
 * day-on-day change, shares of a whole for the donuts, and the stock status
 * split. Pure, so `node --test` can check it without a browser.
 */

/** Percent change from `before` to `now`; null when there is nothing to compare with. */
export function changePercent(now: number, before: number): number | null {
  if (!Number.isFinite(now) || !Number.isFinite(before) || before === 0) return null;
  return ((now - before) / Math.abs(before)) * 100;
}

/** "↑ 12.5%", "↓ 3.0%", "0.0%"; empty when there is no comparison. */
export function changeLabel(change: number | null): string {
  if (change === null) return '';
  const rounded = Math.round(change * 10) / 10;
  if (rounded === 0) return '0.0%';
  return `${rounded > 0 ? '↑' : '↓'} ${Math.abs(rounded).toFixed(1)}%`;
}

/**
 * The line under a sales figure that is net of returns: "Sold ₹4,000 ·
 * Returned ₹1,000" beside the ₹3,000 shown, or null when nothing came back.
 * Sold is less any bill-edit adjustment, so Sold − Returned is the net.
 */
export function returnedNote(
  kpis: { grossSales: number; adjustmentTotal?: number; returnTotal?: number },
  format: (amount: number) => string,
): string | null {
  const returned = Number(kpis.returnTotal ?? 0);
  if (!(returned > 0)) return null;
  const sold = Number(kpis.grossSales ?? 0) - Number(kpis.adjustmentTotal ?? 0);
  return `Sold ${format(sold)} · Returned ${format(returned)}`;
}

export interface Share {
  label: string;
  value: number;
  /** 0–100, of the positive total; rounded for display by the caller. */
  percent: number;
}

/**
 * Each part's share of the whole, largest first. Zero and negative parts are
 * left out: a donut cannot draw them, and a refund-only method is not a share.
 */
export function shares(parts: ReadonlyArray<{ label: string; value: number }>): Share[] {
  const positive = parts.filter((part) => Number.isFinite(part.value) && part.value > 0);
  const total = positive.reduce((sum, part) => sum + part.value, 0);
  if (total <= 0) return [];
  return positive
    .map((part) => ({ label: part.label, value: part.value, percent: (part.value / total) * 100 }))
    .sort((a, b) => b.value - a.value);
}

export interface StockStatusInput {
  inStock: number;
  lowStock: number;
  outOfStock: number;
  nearExpiry: number;
  expired?: number;
}

/**
 * Items by stock state. The server gives each item one status, so the parts
 * never overlap; expired stock is folded into "Expiring", the shelf it needs
 * clearing from either way.
 */
export function stockStatusParts(summary: StockStatusInput): Array<{ label: string; value: number }> {
  const n = (value: number | undefined) => Math.max(0, Number(value) || 0);
  return [
    { label: 'In stock', value: n(summary.inStock) },
    { label: 'Low stock', value: n(summary.lowStock) },
    { label: 'Out of stock', value: n(summary.outOfStock) },
    { label: 'Expiring', value: n(summary.nearExpiry) + n(summary.expired) },
  ];
}

/** Sales by day for the trend chart, one point per day of the range, gaps as 0. */
export function dailySeries(
  trend: ReadonlyArray<{ date: string; netSales: number }>,
  days: readonly string[],
): Array<{ date: string; value: number }> {
  const byDay = new Map<string, number>();
  for (const point of trend) {
    const day = point.date.slice(0, 10);
    byDay.set(day, (byDay.get(day) ?? 0) + (Number(point.netSales) || 0));
  }
  return days.map((date) => ({ date, value: byDay.get(date) ?? 0 }));
}

/** The last `count` calendar days ending today, oldest first, as `YYYY-MM-DD`. */
export function lastDays(count: number, today: Date = new Date()): string[] {
  const out: string[] = [];
  for (let back = count - 1; back >= 0; back -= 1) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - back);
    out.push(
      `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`,
    );
  }
  return out;
}
