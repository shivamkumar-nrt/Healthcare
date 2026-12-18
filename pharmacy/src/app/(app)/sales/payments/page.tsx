'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { AlertTriangle, CalendarCheck, Clock, IndianRupee, ListOrdered, Wallet } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { salesDeliveryApi, type DayEndSettlement } from '@/lib/api/salesDeliveryApi';
import { tenderTotals } from '@/lib/salesDelivery';
import { count, money, moneyWhole, todayIso } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { Notice, inputClass } from '@/components/ui/form';
import { errorText, KpiTile, PageHeader, TabBar } from '../invoices/_parts';
import DuesTab from './_dues';
import ClosuresTab from './_closures';
import RegisterTab from './_register';

type Tab = 'REGISTER' | 'COLLECTIONS' | 'DUES' | 'CLOSURES';

type TenderRow = DayEndSettlement['methods'][number] & { isTotal?: boolean };

/**
 * Payments: the money side of the counter, in four views.
 *
 * - Register - every tender in a window, one row each, filterable by tender,
 *   type and operator, with totals and a CSV (`pos/payments`).
 * - Collections - what came in on a day, tender by tender, and what that
 *   means the drawer and the bank should hold (the day-end report).
 * - Dues - bills that still owe money, last changed first, with the collect
 *   action the POS uses.
 * - Cash closures - the count against that expectation, one row per day.
 *
 * Each view needs a different grant, so each tab appears only for a role that
 * can use it rather than as a tab that opens onto a refusal.
 */
export default function SalesPaymentsPage() {
  const { currentUser, hasAccess } = useRBAC();

  // Day end, the payments register and the closure register accept either
  // grant (`reports/day-end`, `pos/payments`, `cash-closures`); the bill list
  // is the sales-records one.
  const canSeeBooks = hasAccess('CAN_RECORD_PAYMENTS') || hasAccess('CAN_VIEW_ACCOUNTING');
  const canSeeBills = hasAccess('CAN_VIEW_PATIENT_LOGS');

  const tabs = useMemo(
    () =>
      [
        canSeeBooks && { value: 'REGISTER' as const, label: 'Register', icon: ListOrdered },
        canSeeBooks && { value: 'COLLECTIONS' as const, label: 'Collections', icon: Wallet },
        canSeeBills && { value: 'DUES' as const, label: 'Dues', icon: Clock },
        canSeeBooks && { value: 'CLOSURES' as const, label: 'Cash closures', icon: CalendarCheck },
      ].filter((tab): tab is { value: Tab; label: string; icon: typeof Wallet } => Boolean(tab)),
    [canSeeBooks, canSeeBills],
  );
  const [picked, setPicked] = useState<Tab | null>(null);
  const tab = tabs.find((entry) => entry.value === picked)?.value ?? tabs[0]?.value ?? null;

  if (!tab) {
    return (
      <PermissionNote>
        {permissionHelp('see payments', currentUser?.role, [
          'tenant:pharmacy.billing:payment',
          'tenant:pharmacy.accounting:read',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        icon={IndianRupee}
        title="Payments"
        subtitle="What came in, what is still owed, and whether the drawer matched."
        actions={<TabBar tabs={tabs} value={tab} onChange={setPicked} />}
      />
      {tab === 'REGISTER' && <RegisterTab />}
      {tab === 'COLLECTIONS' && <CollectionsTab />}
      {tab === 'DUES' && <DuesTab />}
      {tab === 'CLOSURES' && <ClosuresTab />}
    </div>
  );
}

/**
 * One day's takings by tender. Tenders are dated by when the money moved, so
 * a due collected today on last week's bill is in today's figures.
 */
function CollectionsTab() {
  const { activePharmacyId } = useRBAC();
  const [date, setDate] = useState(todayIso());
  const [report, setReport] = useState<DayEndSettlement | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    try {
      setReport(await salesDeliveryApi.dayEnd({ date, pharmacyId: activePharmacyId }));
      setError(null);
    } catch (err) {
      setReport(null);
      setError(errorText(err, 'The day-end figures could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [date, activePharmacyId]);

  useDebouncedLoadEffect(load, [load], 200);

  const totals = tenderTotals(report);

  // The tenders, then their total as a last row in the same columns.
  const tableRows = useMemo<TenderRow[]>(() => {
    const methods = report?.methods ?? [];
    if (error || methods.length === 0) return [];
    const sum = tenderTotals(report);
    return [
      ...methods,
      { method: 'Total', collected: sum.collected, refunded: sum.refunded, net: sum.net, isTotal: true },
    ];
  }, [report, error]);

  // A day's figures by tender, worked out rather than stored: no Date modified.
  const columns = useMemo<ColumnDef<TenderRow>[]>(
    () => [
      {
        id: 'method',
        header: 'Tender',
        meta: { className: 'text-xs font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => row.method,
      },
      {
        id: 'collected',
        header: 'Collected',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => money(row.collected),
      },
      {
        id: 'refunded',
        header: 'Refunded',
        meta: { align: 'right', className: 'text-xs tabular-nums text-danger-emphasis' },
        cell: ({ row: { original: row } }) => (row.refunded > 0 ? `-${money(row.refunded)}` : '—'),
      },
      {
        id: 'net',
        header: 'Net',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => (
          <span className={row.isTotal ? 'text-primary-emphasis' : 'text-foreground'}>{money(row.net)}</span>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiTile
          label="Billed"
          value={report ? moneyWhole(report.billedAmount) : '—'}
          tone="text-primary-emphasis"
          hint={report ? `${count(report.billCount)} bills` : undefined}
        />
        <KpiTile label="Collected (net)" value={report ? moneyWhole(totals.net) : '—'} tone="text-success-emphasis" />
        <KpiTile
          label="Left owing that day"
          value={report ? moneyWhole(report.dueAmount) : '—'}
          tone="text-warning-emphasis"
        />
        <KpiTile
          label="Settled from advance"
          value={report ? moneyWhole(report.walletSettled) : '—'}
          hint="Not in any cash figure"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-3">
          <DataTableToolbar
            filters={
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Day
                <input
                  type="date"
                  value={date}
                  max={todayIso()}
                  onChange={(event) => setDate(event.target.value || todayIso())}
                  aria-label="Day"
                  className={`${inputClass} h-9 w-40 text-[13px] tabular-nums`}
                />
              </div>
            }
            isFiltered={date !== todayIso()}
            onReset={() => setDate(todayIso())}
            onRefresh={() => void load()}
            isRefreshing={isLoading}
          />

          <DataTable
            columns={columns}
            data={tableRows}
            getRowId={(row) => (row.isTotal ? 'total' : row.method)}
            rowClassName={(row) => (row.isTotal ? 'bg-background font-bold' : '')}
            loading={isLoading}
            noun="rows"
            emptyState={
              error ? (
                <span className="inline-flex items-center gap-2 text-danger-emphasis">
                  <AlertTriangle className="w-4 h-4" /> {error}
                </span>
              ) : (
                'Nothing was taken on this day.'
              )
            }
          />
        </div>

        <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-3">
          <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">Where it should be</h3>
          <dl className="space-y-2 tabular-nums">
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">In the drawer (cash)</dt>
              <dd className="font-bold text-foreground">{report ? money(report.expectedCash) : '—'}</dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt className="text-muted-foreground">In the bank (card, UPI)</dt>
              <dd className="font-bold text-foreground">{report ? money(report.expectedBanked) : '—'}</dd>
            </div>
            <div className="flex justify-between gap-2 border-t border-border pt-2">
              <dt className="text-foreground font-semibold">Total</dt>
              <dd className="font-black text-primary-emphasis">{report ? money(report.expectedTotal) : '—'}</dd>
            </div>
          </dl>
          {report && report.adjustmentCount > 0 && (
            <Notice tone="info">
              {count(report.adjustmentCount)} bill edit{report.adjustmentCount === 1 ? '' : 's'} on this day;
              money handed back on them is netted off its tender.
            </Notice>
          )}
          <p className="text-[11px] text-muted-foreground">
            The drawer figure excludes the opening float; Cash closures adds it when the day is counted.
          </p>
        </div>
      </div>
    </div>
  );
}
