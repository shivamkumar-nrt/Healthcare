/**
 * The words the auto-posting status line and screen use, as pure functions so
 * they are tested rather than eyeballed.
 */

import type { AutoPostingRunResult, AutoPostingStatus } from './api/autoPostingApi';

/** 1 April of the Indian financial year `iso` falls in — the books' year. */
export function financialYearStartIso(iso: string): string {
  const [year, month] = iso.split('-').map(Number);
  const startYear = month >= 4 ? year : year - 1;
  return `${startYear}-04-01`;
}

function plural(value: number, noun: string): string {
  return `${value.toLocaleString('en-IN')} ${noun}${value === 1 ? '' : 's'}`;
}

/** The one-line summary shown above the cash, bank and day books. */
export function autoPostingSummary(status: AutoPostingStatus | null): string {
  if (!status) {
    return 'POS bills, tenders, returns, supplier bills and supplier payments post to the books automatically.';
  }
  if (!status.chartReady) {
    return 'The books have not been set up yet, so nothing has posted automatically.';
  }
  if (status.totalMissing > 0) {
    return `${plural(status.totalMissing, 'document')} since ${status.from} ${
      status.totalMissing === 1 ? 'is' : 'are'
    } not in the books yet.`;
  }
  return `Every POS bill, return, supplier bill and payment since ${status.from} is in the books.`;
}

/** What a finished run (or preview) did, for the toast and the result card. */
export function runSummary(result: AutoPostingRunResult): string {
  const verb = result.dryRun ? 'would post' : 'posted';
  const head =
    result.vouchersPosted === 0 && result.failedCount === 0
      ? result.dryRun
        ? 'Nothing is missing: a run would post no vouchers.'
        : 'Nothing was missing: no vouchers posted.'
      : `${plural(result.documentsChecked, 'document')} checked, ${verb} ${plural(
          result.vouchersPosted,
          'voucher',
        )}.`;
  const failed = result.failedCount
    ? ` ${plural(result.failedCount, 'document')} could not be posted.`
    : '';
  const more = result.moreRemaining ? ' More are waiting — run again to continue.' : '';
  return `${head}${failed}${more}`;
}
