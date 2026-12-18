'use client';

import React, { useCallback, useState } from 'react';
import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Eye, Loader2, Send, Workflow } from 'lucide-react';
import { Notice, buttonClass } from '@/components/ui/form';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import {
  DateRange,
  DeniedCard,
  LoadError,
  PageHeader,
  Panel,
  StatTile,
  errorText,
  theadRowClass,
} from '@/components/accounts/AccountsParts';
import {
  autoPostingApi,
  type AutoPostingRunResult,
  type AutoPostingStatus,
} from '@/lib/api/autoPostingApi';
import { financialYearStartIso, runSummary } from '@/lib/autoPosting';
import { ApiError } from '@/lib/http';
import { count, todayIso } from '@/lib/format';
import { permissionHelp } from '@/lib/permissionHelp';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { voucherPermissionHelp } from '@/lib/vouchers';

type SourceRow = AutoPostingStatus['sources'][number];

const SOURCE_COLUMNS: ColumnDef<SourceRow>[] = [
  {
    id: 'label',
    header: 'Document',
    meta: { className: 'text-xs font-semibold' },
    cell: ({ row: { original: row } }) => row.label,
  },
  {
    id: 'documents',
    header: 'Documents',
    meta: { align: 'right', className: 'text-xs tabular-nums' },
    cell: ({ row: { original: row } }) => count(row.documents),
  },
  {
    id: 'posted',
    header: 'Posted',
    meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
    cell: ({ row: { original: row } }) => count(row.posted),
  },
  {
    id: 'missing',
    header: 'Missing',
    meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
    cell: ({ row: { original: row } }) => (
      <span className={row.missing > 0 ? 'text-warning-emphasis' : 'text-muted-foreground'}>
        {count(row.missing)}
      </span>
    ),
  },
];

/** What each document posts — the rules in backend pharmacy.auto-posting.ts. */
const RULES: ReadonlyArray<readonly [string, string, string]> = [
  ['POS bill', 'Sales', 'Customer Dr · Pharmacy Sales, Output GST, Output Cess, Delivery Charges, Round Off Cr'],
  [
    'Tender at billing / due collected',
    'Receipt',
    'Cash, Card Settlement, UPI Settlement or Payment Gateway Dr · Customer Cr',
  ],
  ['Bill edited', 'Sales or Credit Note', 'Only the difference, dated the edit'],
  ['Sales return', 'Credit Note', 'Sales Returns, Output GST Dr · Customer Cr'],
  ['Refund', 'Payment (Journal for wallet)', 'Customer Dr · Cash / bank (or Advance from Patients) Cr'],
  ['Supplier bill', 'Purchase', 'Pharmacy Purchases, Input GST, Freight Dr · Supplier Cr'],
  ['Supplier payment', 'Payment', 'Supplier Dr · Cash or Bank Account Cr'],
  ['Purchase return', 'Debit Note', 'Supplier Dr · Purchase Returns, Input GST Cr'],
  ['Write-off approved', 'Journal', 'Stock Write-off Dr · Pharmacy Purchases Cr'],
  ['Courier COD remitted', 'Receipt', 'Bank Account Dr · each bill’s customer Cr (a shortfall stays due)'],
  [
    'Cash closure with a variance',
    'Journal',
    'Short: Cash Shortage / Overage Dr · Cash in Hand Cr (over: the reverse); reversed if the day is reopened',
  ],
];

/**
 * Auto-posting: how much of a period is in the books, and "Post missing".
 *
 * Bills, tenders, returns and supplier documents post their own vouchers as
 * they are saved. Documents from before the books were opened — or saved
 * while a ledger could not be created — are listed here as missing, and can
 * be previewed (a dry run, rolled back) and then posted.
 */
export default function AutoPostingPage() {
  const { currentUser, hasAccess } = useRBAC();
  // pharmacy-auto-posting.controller.ts: status is
  // `tenant:pharmacy.accounting:read` (CAN_VIEW_ACCOUNTING); run is
  // `tenant:pharmacy.billing:payment` (CAN_RECORD_PAYMENTS), as posting a
  // voucher by hand is. Both are refused to a user not posted to every
  // branch; the API decides that, and its refusal shows the card below.
  const [refused, setRefused] = useState(false);
  const canView = hasAccess('CAN_VIEW_ACCOUNTING') && !refused;
  const canRun = hasAccess('CAN_RECORD_PAYMENTS');
  const toast = useToast();

  const [from, setFrom] = useState(financialYearStartIso(todayIso()));
  const [to, setTo] = useState(todayIso());
  const [status, setStatus] = useState<AutoPostingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [preview, setPreview] = useState<AutoPostingRunResult | null>(null);
  const [lastRun, setLastRun] = useState<AutoPostingRunResult | null>(null);
  const [busy, setBusy] = useState<'preview' | 'run' | null>(null);

  const load = useCallback(async () => {
    if (!canView || !from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setStatus(await autoPostingApi.status({ from, to }));
    } catch (failure) {
      setStatus(null);
      if (failure instanceof ApiError && failure.isForbidden) {
        setRefused(true);
        return;
      }
      setError(errorText(failure, 'The auto-posting status could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canView, from, to]);

  useLoadEffect(load, [load]);

  // A preview belongs to the period it was taken for.
  const previewCurrent = preview && preview.from === from && preview.to === to ? preview : null;

  const runPreview = async () => {
    setBusy('preview');
    const result = await toast.run(() => autoPostingApi.run({ from, to, dryRun: true }), {
      success: (value) => runSummary(value),
      failure: 'The preview could not be run.',
      forbidden: voucherPermissionHelp(currentUser?.role),
    });
    setBusy(null);
    if (result) setPreview(result);
  };

  const runPost = async () => {
    setBusy('run');
    const result = await toast.run(() => autoPostingApi.run({ from, to, dryRun: false }), {
      success: (value) => runSummary(value),
      failure: 'Posting was refused.',
      forbidden: voucherPermissionHelp(currentUser?.role),
    });
    setBusy(null);
    if (result) {
      setLastRun(result);
      setPreview(null);
      void load();
    }
  };

  if (!canView) {
    return (
      <DeniedCard
        title="Your role can't view auto-posting status"
        help={
          hasAccess('CAN_VIEW_ACCOUNTING')
            ? 'Auto-posting covers every branch, so only a user posted to every branch can see or run it. The cash, bank and day books still show everything posted for your branch.'
            : permissionHelp('read the books', currentUser?.role, ['tenant:pharmacy.accounting:read'])
        }
      />
    );
  }

  const missing = status?.totalMissing ?? 0;
  const shown = lastRun ?? previewCurrent;
  const defaultFrom = financialYearStartIso(todayIso());
  const isFiltered = from !== defaultFrom || to !== todayIso();
  const resetFilters = () => {
    setFrom(defaultFrom);
    setTo(todayIso());
  };

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={Workflow}
        tone="info"
        title="Auto-posting"
        subtitle="Bills, tenders, returns and supplier documents post their own vouchers. This shows what is not in the books yet."
        actions={
          <Link href="/accounts/cash-book" className="font-semibold text-primary-emphasis underline">
            Cash book
          </Link>
        }
      />

      {error && <LoadError message={error} onRetry={() => void load()} />}

      {status && !status.chartReady && (
        <Notice tone="warning">
          The books have not been set up yet, so nothing has posted. Posting missing documents creates
          the standard ledgers first.
        </Notice>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <StatTile label="Documents" value={status ? count(status.totalDocuments) : '—'} />
        <StatTile
          label="In the books"
          value={status ? count(status.totalDocuments - status.totalMissing) : '—'}
          tone="text-success-emphasis"
        />
        <StatTile
          label="Missing"
          value={status ? count(missing) : '—'}
          tone={missing > 0 ? 'text-warning-emphasis' : 'text-foreground'}
          hint={missing > 0 ? 'Preview, then post them below.' : undefined}
        />
      </div>

      <section className="space-y-3">
        <div>
          <h3 className="font-bold text-foreground text-sm">By document</h3>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            Posted means the document&apos;s own voucher exists. Tenders post with their bill.
          </p>
        </div>
        <DataTableToolbar
          filters={
            <div className="flex items-center gap-2 text-xs">
              <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
            </div>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
          actions={
            canRun ? (
              <>
                <button
                  type="button"
                  onClick={() => void runPreview()}
                  disabled={busy !== null || isLoading || !status}
                  className={buttonClass.secondary}
                >
                  {busy === 'preview' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />}
                  Preview
                </button>
                <button
                  type="button"
                  onClick={() => void runPost()}
                  disabled={busy !== null || !previewCurrent}
                  title={previewCurrent ? undefined : 'Preview the period first'}
                  className={buttonClass.primary}
                >
                  {busy === 'run' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  {previewCurrent ? `Post ${count(previewCurrent.vouchersPosted)} voucher${previewCurrent.vouchersPosted === 1 ? '' : 's'}` : 'Post missing'}
                </button>
              </>
            ) : undefined
          }
        />
        <DataTable
          columns={SOURCE_COLUMNS}
          data={status?.sources ?? []}
          getRowId={(row) => row.sourceType}
          loading={isLoading}
          noun="document types"
          stickyLastColumn={false}
          emptyState="No documents in this period."
        />
      </section>

      {!canRun && (
        <Notice tone="muted">
          {permissionHelp('post missing documents', currentUser?.role, ['tenant:pharmacy.billing:payment'])}
        </Notice>
      )}

      {shown && (
        <Panel
          title={shown.dryRun ? 'Preview (nothing was written)' : 'Last run'}
          hint={runSummary(shown)}
          flush
        >
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className={theadRowClass}>
                  <th className="py-2.5 px-3 text-left">Document</th>
                  <th className="py-2.5 px-3 text-right">Checked</th>
                  <th className="py-2.5 px-3 text-right">{shown.dryRun ? 'Vouchers to post' : 'Vouchers posted'}</th>
                  <th className="py-2.5 px-3 text-right">Failed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {shown.byType.map((row) => (
                  <tr key={row.sourceType}>
                    <td className="py-2.5 px-3 font-semibold">{row.label}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{count(row.documents)}</td>
                    <td className="py-2.5 px-3 text-right tabular-nums">{count(row.vouchers)}</td>
                    <td
                      className={`py-2.5 px-3 text-right tabular-nums ${
                        row.failed ? 'text-danger-emphasis font-bold' : 'text-muted-foreground'
                      }`}
                    >
                      {count(row.failed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.failures.length > 0 && (
            <div className="border-t border-border p-3 space-y-1">
              {shown.failures.map((failure) => (
                <p key={`${failure.sourceType}-${failure.sourceId}`} className="text-[11px] text-danger-emphasis">
                  {failure.sourceType}: {failure.reason}
                </p>
              ))}
            </div>
          )}
        </Panel>
      )}

      <Panel title="What posts where" hint="Posted vouchers are marked Auto in the registers and cannot be edited or cancelled there — correct the document instead.">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className={theadRowClass}>
                <th className="py-2 px-3 text-left">When</th>
                <th className="py-2 px-3 text-left">Voucher</th>
                <th className="py-2 px-3 text-left">Entry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {RULES.map(([when, voucher, entry]) => (
                <tr key={when}>
                  <td className="py-2 px-3 font-semibold">{when}</td>
                  <td className="py-2 px-3">{voucher}</td>
                  <td className="py-2 px-3 text-muted-foreground">{entry}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </div>
  );
}
