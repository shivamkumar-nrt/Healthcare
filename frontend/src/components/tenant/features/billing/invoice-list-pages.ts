/** 5,000 invoices at the API's 100 a page; beyond it the list stops growing. */
export const INVOICE_LIST_MAX_PAGES = 50;

type InvoicePage<T> = { data: T[]; meta?: { totalPages?: number } };

/**
 * Reads every page. The search, doctor and date filters and the summary cards
 * work on the rows in the browser, so stopping at the first 100 hid older
 * invoices and understated the totals.
 */
export async function fetchAllInvoicePages<T>(
  fetchPage: (page: number) => Promise<InvoicePage<T>>,
): Promise<T[]> {
  const first = await fetchPage(1);
  const lastPage = Math.min(first.meta?.totalPages ?? 1, INVOICE_LIST_MAX_PAGES);
  const rows = [...first.data];
  for (let page = 2; page <= lastPage; page += 1) {
    rows.push(...(await fetchPage(page)).data);
  }
  return rows;
}

/** The newest page, as re-read every few seconds, over the rows already held. */
export function mergeFirstInvoicePage<T extends { id: string }>(
  current: T[],
  firstPage: T[],
): T[] {
  const refreshed = new Set(firstPage.map((invoice) => invoice.id));
  return [
    ...firstPage,
    ...current.filter((invoice) => !refreshed.has(invoice.id)),
  ];
}
