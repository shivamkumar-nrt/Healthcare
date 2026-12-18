'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Hash } from 'lucide-react';
import { Notice } from '@/components/ui/form';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { HoverInfo } from '@/components/ui/HoverInfo';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, money, showQty, startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { accountsApi, type Gstr1, type Gstr1HsnRow, type HsnAudit } from '@/lib/api/accountsApi';
import { sortRows } from '@/lib/accountsBooks';
import { hsnReturnRow, sumHeads, totalTax } from '@/lib/accountsGst';
import {
  DateRange,
  DeniedCard,
  LoadError,
  PageHeader,
  Panel,
  StatTile,
  TabBar,
  errorText,
} from '@/components/accounts/AccountsParts';
import { TotalsFooter, moneyColumn, useGstTableSort } from '../_parts';

type Tab = 'summary' | 'audit';

type HsnColumn = 'hsnCode' | 'ratePercent' | 'totalQty' | 'taxableValue' | 'totalValue';
const HSN_DIRECTIONS = {
  hsnCode: 'ASC',
  ratePercent: 'DESC',
  totalQty: 'DESC',
  taxableValue: 'DESC',
  totalValue: 'DESC',
} as const;

type MalformedRow = HsnAudit['malformed'][number];
type MismatchRow = HsnAudit['mismatches'][number];

const NO_HSN: Gstr1HsnRow[] = [];
const NO_MISMATCHES: HsnAudit['mismatches'] = [];
const NO_MALFORMED: HsnAudit['malformed'] = [];

/**
 * HSN: the GSTR-1 HSN-wise summary of outward supply, and the audit of the
 * item master that feeds it.
 *
 * The summary is only as good as the codes on the items. The audit lists the
 * two ways they go wrong: a malformed code, which the portal rejects at
 * filing, and a code whose heading contradicts the rate charged, which files
 * cleanly and is found later.
 */
export default function HsnPage() {
  const { activeBranch, currentUser, hasAccess } = useRBAC();
  // pharmacy.controller.ts L2199: returns/gstr1 (the HSN table) accepts
  // accounting:read, inventory:stock or nav.pharmacy.gst-returns:read -
  // CAN_EXPORT_TAX_REPORTS, the menu's key.
  const canView = hasAccess('CAN_EXPORT_TAX_REPORTS');
  // pharmacy.controller.ts L929: reports/hsn-audit accepts accounting:read or
  // inventory:stock - CAN_VIEW_ACCOUNTING or CAN_MANAGE_STOCK.
  const canAudit = hasAccess('CAN_VIEW_ACCOUNTING') || hasAccess('CAN_MANAGE_STOCK');

  const [tab, setTab] = useState<Tab>('summary');
  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());
  const [gstr1, setGstr1] = useState<Gstr1 | null>(null);
  const [audit, setAudit] = useState<HsnAudit | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuditLoading, setIsAuditLoading] = useState(true);

  const load = useCallback(async () => {
    if (!canView || !from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setGstr1(await accountsApi.gstr1({ dateFrom: from, dateTo: to, branchId: activeBranch.branchId }));
    } catch (failure) {
      setGstr1(null);
      setError(errorText(failure, 'The HSN summary could not be built for this period.'));
    } finally {
      setIsLoading(false);
    }
  }, [canView, from, to, activeBranch.branchId]);

  // The audit reads the item master, not a period: loaded once.
  const loadAudit = useCallback(async () => {
    if (!canAudit) {
      setIsAuditLoading(false);
      return;
    }
    setIsAuditLoading(true);
    setAuditError(null);
    try {
      setAudit(await accountsApi.hsnAudit());
    } catch (failure) {
      setAudit(null);
      setAuditError(errorText(failure, 'The HSN audit could not be run.'));
    } finally {
      setIsAuditLoading(false);
    }
  }, [canAudit]);

  useLoadEffect(load, [load]);
  useLoadEffect(loadAudit, [loadAudit]);

  const hsn = gstr1?.hsn ?? NO_HSN;
  const totals = useMemo(() => sumHeads(hsn), [hsn]);
  const unclassified = hsn.filter((row) => row.hsnCode === 'UNCLASSIFIED');

  const { sort, onSort } = useGstTableSort<HsnColumn>('gst.hsn.summary', { column: 'hsnCode', direction: 'ASC' }, HSN_DIRECTIONS);
  const sorted = useMemo(() => sortRows(hsn, (row) => row[sort.column], sort.direction), [hsn, sort]);
  const hsnPage = usePagedRows(sorted, `${from}|${to}|${activeBranch.branchId ?? ''}|${sort.column}|${sort.direction}`);
  // The return takes the HSN-level figures only; the item list stays on screen.
  const csvRows = useMemo(() => sorted.map(hsnReturnRow), [sorted]);
  const mismatchPage = usePagedRows(audit?.mismatches ?? NO_MISMATCHES, 'mismatches', 10);
  const malformedPage = usePagedRows(audit?.malformed ?? NO_MALFORMED, 'malformed', 10);

  const isFiltered = from !== startOfMonthIso() || to !== todayIso();
  const resetFilters = () => {
    setFrom(startOfMonthIso());
    setTo(todayIso());
  };

  // Return lines worked out from the bills: no stored rows, so no Date modified.
  const hsnColumns = useMemo<ColumnDef<Gstr1HsnRow>[]>(
    () => [
      {
        id: 'hsnCode',
        header: 'HSN',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => (
          <span className={row.hsnCode === 'UNCLASSIFIED' ? 'text-danger-emphasis' : 'text-primary-emphasis'}>
            {row.hsnCode}
          </span>
        ),
      },
      {
        id: 'description',
        header: 'Description',
        meta: { className: 'text-xs text-foreground max-w-56' },
        // One row is every item under a code and rate; the count opens the
        // list of them (it used to open under the row on a click).
        cell: ({ row: { original: row } }) => {
          const items = row.items ?? [];
          return (
            <>
              <div className="truncate" title={row.description ?? undefined}>
                {row.description ?? '—'}
              </div>
              {items.length > 0 && (
                <HoverInfo
                  width={380}
                  className="text-[11px] text-muted-foreground"
                  content={
                    <table className="w-full text-xs tabular-nums">
                      <thead>
                        <tr className="text-muted-foreground">
                          <th className="py-1 pr-2 text-left font-semibold">Item sold under {row.hsnCode}</th>
                          <th className="py-1 px-2 text-right font-semibold">Qty</th>
                          <th className="py-1 px-2 text-right font-semibold">Taxable</th>
                          <th className="py-1 px-2 text-right font-semibold">GST</th>
                          <th className="py-1 pl-2 text-right font-semibold">Total value</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {items.map((item) => (
                          <tr key={item.name}>
                            <td className="py-1 pr-2">{item.name}</td>
                            <td className="py-1 px-2 text-right whitespace-nowrap">{showQty(item.qty, {
                                unitsPerPack: item.unitsPerPurchaseUnit,
                                packLabel: item.purchaseUnitLabel,
                                unitLabel: item.salesUnitLabel,
                              })}</td>
                            <td className="py-1 px-2 text-right">{money(item.taxableValue)}</td>
                            <td className="py-1 px-2 text-right">{money(item.tax)}</td>
                            <td className="py-1 pl-2 text-right">{money(item.totalValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  }
                >
                  {items.length} {items.length === 1 ? 'item' : 'items'}
                </HoverInfo>
              )}
            </>
          );
        },
      },
      {
        id: 'uqc',
        header: 'UQC',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.uqc,
      },
      {
        id: 'totalQty',
        header: 'Qty',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => count(row.totalQty),
      },
      {
        id: 'ratePercent',
        header: 'Rate',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => `${row.ratePercent}%`,
      },
      moneyColumn<Gstr1HsnRow>('totalValue', 'Total value', (row) => row.totalValue, { sortable: true }),
      moneyColumn<Gstr1HsnRow>('taxableValue', 'Taxable', (row) => row.taxableValue, { sortable: true }),
      moneyColumn<Gstr1HsnRow>('cgst', 'CGST', (row) => row.cgst),
      moneyColumn<Gstr1HsnRow>('sgst', 'SGST', (row) => row.sgst),
      moneyColumn<Gstr1HsnRow>('igst', 'IGST', (row) => row.igst),
      moneyColumn<Gstr1HsnRow>('cess', 'Cess', (row) => row.cess),
    ],
    [],
  );

  // Audit findings, worked out from the item master: no Date modified.
  const malformedColumns = useMemo<ColumnDef<MalformedRow>[]>(
    () => [
      {
        id: 'medicineName',
        header: 'Item',
        meta: { className: 'text-xs font-bold text-foreground' },
        cell: ({ row: { original: row } }) => row.medicineName,
      },
      {
        id: 'medicineCode',
        header: 'Code',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.medicineCode,
      },
      {
        id: 'hsnCode',
        header: 'HSN on the item',
        meta: { className: 'text-xs tabular-nums text-danger-emphasis' },
        cell: ({ row: { original: row } }) => row.hsnCode || 'blank',
      },
      {
        id: 'problem',
        header: 'Problem',
        meta: { className: 'text-xs text-foreground', wrap: true },
        cell: ({ row: { original: row } }) => row.problem ?? '—',
      },
    ],
    [],
  );

  const mismatchColumns = useMemo<ColumnDef<MismatchRow>[]>(
    () => [
      {
        id: 'medicineName',
        header: 'Item',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-bold">{row.medicineName}</div>
            <div className="text-[11px] text-muted-foreground">
              {row.medicineCode}
              {row.category ? ` · ${row.category}` : ''}
            </div>
          </>
        ),
      },
      {
        id: 'hsnCode',
        header: 'HSN',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) => row.hsnCode,
      },
      {
        id: 'headingDescription',
        header: 'Heading',
        meta: { className: 'text-xs text-foreground max-w-56 truncate' },
        cell: ({ row: { original: row } }) => <span title={row.headingDescription}>{row.headingDescription}</span>,
      },
      {
        id: 'chargedGstRate',
        header: 'Charged',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: row } }) => `${row.chargedGstRate}%`,
      },
      {
        id: 'expectedGstRate',
        header: 'Heading rate',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => `${row.expectedGstRate}%`,
      },
      {
        id: 'suggestion',
        header: 'What to change',
        meta: { className: 'text-xs text-muted-foreground', wrap: true },
        cell: ({ row: { original: row } }) => row.suggestion,
      },
    ],
    [],
  );

  if (!canView) {
    return (
      <DeniedCard
        title="HSN reporting is not part of your role"
        help={permissionHelp('read GST returns', currentUser?.role, ['tenant:pharmacy.accounting:read'])}
      />
    );
  }

  const problems = audit ? audit.totals.mismatchCount + audit.totals.malformedCount : null;

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={Hash}
        tone="info"
        title="HSN summary"
        subtitle={<>HSN-wise outward supply for GSTR-1 (table 12) &bull; {activeBranch.name}</>}
      />

      <TabBar<Tab>
        tabs={[
          ['summary', 'HSN summary'],
          ['audit', problems ? `HSN audit (${problems})` : 'HSN audit'],
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'summary' && (
        <>
          {error && <LoadError message={error} onRetry={() => void load()} />}

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
            <StatTile label="HSN codes" value={gstr1 ? count(new Set(hsn.map((row) => row.hsnCode)).size) : '—'} />
            <StatTile label="Taxable value" value={gstr1 ? money(totals.taxableValue) : '—'} />
            <StatTile label="CGST + SGST" value={gstr1 ? money(totals.cgst + totals.sgst) : '—'} tone="text-warning-emphasis" />
            <StatTile label="IGST" value={gstr1 ? money(totals.igst) : '—'} tone="text-warning-emphasis" />
            <StatTile
              label="Total tax"
              value={gstr1 ? money(totalTax(totals)) : '—'}
              tone="text-primary-emphasis"
              hint="Credit notes are reported separately, not netted here"
            />
          </div>

          {unclassified.length > 0 && (
            <Notice tone="warning">
              {money(sumHeads(unclassified).taxableValue)} of sales carry no HSN code and are reported as
              UNCLASSIFIED. The portal will not accept that - fix the items in the HSN audit tab.
            </Notice>
          )}

          <Panel
            title="HSN-wise summary of outward supplies"
            hint="Grouped by HSN and rate, as the return wants it: one row holds every item sold under that code. Point at the item count to see which items."
            csv={{ name: `gstr1-hsn-${from}-${to}.csv`, rows: csvRows }}
          >
            <div className="space-y-3">
              <DataTableToolbar
                filters={<DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />}
                isFiltered={isFiltered}
                onReset={resetFilters}
                onRefresh={() => void load()}
                isRefreshing={isLoading}
              />
              <DataTable
                columns={hsnColumns}
                data={hsnPage.pageRows}
                getRowId={(row) => `${row.hsnCode}-${row.ratePercent}`}
                loading={isLoading}
                loadingText="Building the HSN summary…"
                noun="HSN lines"
                total={hsnPage.total}
                page={hsnPage.page}
                pageSize={hsnPage.pageSize}
                onPageChange={hsnPage.setPage}
                onPageSizeChange={hsnPage.setPageSize}
                sort={sort}
                onSort={(column) => onSort(column as HsnColumn)}
                stickyLastColumn={false}
                emptyState="No outward supply in this period."
                footerContent={
                  hsn.length > 0 ? (
                    <TotalsFooter
                      items={[
                        ['Total value', money(hsn.reduce((sum, row) => sum + row.totalValue, 0))],
                        ['Taxable', money(totals.taxableValue)],
                        ['CGST', money(totals.cgst)],
                        ['SGST', money(totals.sgst)],
                        ['IGST', money(totals.igst)],
                        ['Cess', money(totals.cess)],
                      ]}
                    />
                  ) : undefined
                }
              />
            </div>
          </Panel>
        </>
      )}

      {tab === 'audit' &&
        (!canAudit ? (
          <PermissionNote>
            {permissionHelp('run the HSN audit', currentUser?.role, [
              'tenant:pharmacy.accounting:read',
              'tenant:pharmacy.inventory:stock',
            ])}
          </PermissionNote>
        ) : (
          <>
            {auditError && <LoadError message={auditError} onRetry={() => void loadAudit()} />}

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <StatTile label="Active items checked" value={audit ? count(audit.checkedCount) : '—'} />
              <StatTile
                label="Malformed or missing codes"
                value={audit ? count(audit.totals.malformedCount) : '—'}
                tone={audit?.totals.malformedCount ? 'text-danger-emphasis' : 'text-success-emphasis'}
                hint="Rejected by the portal at filing"
              />
              <StatTile
                label="Code contradicts the rate"
                value={audit ? count(audit.totals.mismatchCount) : '—'}
                tone={audit?.totals.mismatchCount ? 'text-warning-emphasis' : 'text-success-emphasis'}
                hint="Files cleanly, found later"
              />
            </div>

            {/* The audit reads the item master: one Refresh runs it again for both lists. */}
            <DataTableToolbar onRefresh={() => void loadAudit()} isRefreshing={isAuditLoading} />

            <Panel
              title="Missing or malformed HSN codes"
              hint="Fix these on the item master before filing."
              csv={{ name: 'hsn-malformed.csv', rows: audit?.malformed ?? [] }}
              flush
            >
              <DataTable
                columns={malformedColumns}
                data={malformedPage.pageRows}
                getRowId={(row) => row.medicineId}
                loading={isAuditLoading}
                loadingText="Auditing items…"
                noun="items"
                total={malformedPage.total}
                page={malformedPage.page}
                pageSize={malformedPage.pageSize}
                onPageChange={malformedPage.setPage}
                onPageSizeChange={malformedPage.setPageSize}
                stickyLastColumn={false}
                noBorder
                emptyState="Every active item has a well-formed HSN code."
              />
            </Panel>

            <Panel
              title="HSN heading and GST rate disagree"
              hint="The rate charged is what the customer paid and what was remitted, so it is the code that is corrected."
              csv={{ name: 'hsn-rate-mismatches.csv', rows: audit?.mismatches ?? [] }}
              flush
            >
              <DataTable
                columns={mismatchColumns}
                data={mismatchPage.pageRows}
                getRowId={(row) => row.medicineId}
                loading={isAuditLoading}
                loadingText="Auditing items…"
                noun="items"
                total={mismatchPage.total}
                page={mismatchPage.page}
                pageSize={mismatchPage.pageSize}
                onPageChange={mismatchPage.setPage}
                onPageSizeChange={mismatchPage.setPageSize}
                stickyLastColumn={false}
                noBorder
                emptyState="No item's HSN heading contradicts its GST rate."
              />
            </Panel>
          </>
        ))}
    </div>
  );
}
