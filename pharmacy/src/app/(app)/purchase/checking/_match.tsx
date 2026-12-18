'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { List, Scale } from 'lucide-react';
import {
  reconciliationApi,
  type PurchaseChecking,
  type PurchaseMatchLine,
  type PurchaseMatchRow,
  type PurchaseMatchStatus,
} from '@/lib/api/reconciliationApi';
import { MATCH_STATUS_META, MATCH_STATUS_ORDER, matchIssueCount, searchMatches } from '@/lib/reconciliation';
import { count, daysAgoIso, formatDate, money, moneyWhole, showPackQty, todayIso, type QtyUnits } from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { DataTable, DataTableFilter, DataTableToolbar } from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { Modal, Notice, buttonClass, inputClass, smallButtonClass } from '@/components/ui/form';
import { KpiTile, errorText, useSupplierOptions } from '../orders/purchaseParts';
import { ListError, ToolbarDateRange, supplierFilterOptions } from '../_listParts';

/** What the tolerance knobs start at, and Reset returns them to. */
const DEFAULT_TOLERANCE_PERCENT = '0.5';
const DEFAULT_TOLERANCE_AMOUNT = '1';

const CHIP_TONES = {
  success: 'bg-success/20 text-success-emphasis border-success/40',
  info: 'bg-info/15 text-info-emphasis border-info/40',
  warning: 'bg-warning/20 text-warning-emphasis border-warning/40',
  danger: 'bg-danger/15 text-danger-emphasis border-danger/40',
  foreground: 'bg-muted text-muted-foreground border-border',
} as const;

/** What a matched line's quantities count: its pack and the loose unit in it. */
function lineUnits(line: PurchaseMatchLine): QtyUnits {
  return { unitsPerPack: line.unitsPerPurchaseUnit, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel };
}

function MatchStatusChip({ status }: { status: PurchaseMatchStatus }) {
  const meta = MATCH_STATUS_META[status];
  return (
    <span
      title={meta.hint}
      className={`inline-flex items-center whitespace-nowrap px-2 py-0.5 rounded-full border text-[11px] font-bold ${CHIP_TONES[meta.tone]}`}
    >
      {meta.label}
    </span>
  );
}

/** Signed rupees with the sign always shown, red when it is not zero. */
function Variance({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted-foreground">—</span>;
  const rounded = Math.round(value * 100) / 100;
  if (rounded === 0) return <span className="text-muted-foreground">{money(0)}</span>;
  return (
    <span className="text-danger-emphasis font-bold">
      {rounded > 0 ? '+' : ''}
      {money(rounded)}
    </span>
  );
}

/**
 * The server's three-way match (`GET reports/purchase-checking`): each
 * order, the goods receipts written against it and the supplier bills that
 * cover them, matched line by line and on the bill's taxable value and tax.
 *
 * Status tiles filter the list on the server; the totals under them are over
 * every match in the period, whatever tile is picked.
 */
export default function ThreeWayMatchSection({
  canPurchase,
  onOpenOrder,
}: {
  canPurchase: boolean;
  /** Opens "Order vs receipts" on one order; given only to purchase roles. */
  onOpenOrder?: (orderId: string) => void;
}) {
  const [from, setFrom] = useState(daysAgoIso(30));
  const [to, setTo] = useState(todayIso());
  const [supplierId, setSupplierId] = useState('');
  const [status, setStatus] = useState<PurchaseMatchStatus | ''>('');
  const [tolerancePercent, setTolerancePercent] = useState(DEFAULT_TOLERANCE_PERCENT);
  const [toleranceAmount, setToleranceAmount] = useState(DEFAULT_TOLERANCE_AMOUNT);
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState<PurchaseMatchRow | null>(null);

  const [report, setReport] = useState<PurchaseChecking | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const suppliers = useSupplierOptions(canPurchase);

  const load = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    const percent = Number(tolerancePercent);
    const amount = Number(toleranceAmount);
    try {
      setReport(
        await reconciliationApi.purchaseChecking({
          dateFrom: from || undefined,
          dateTo: to || undefined,
          supplierId: supplierId || undefined,
          status: status || undefined,
          // Out-of-range knobs fall back to the server defaults rather than a 400.
          tolerancePercent: Number.isFinite(percent) && percent >= 0 && percent <= 10 ? percent : undefined,
          toleranceAmount: Number.isFinite(amount) && amount >= 0 && amount <= 1000 ? amount : undefined,
          limit: 500,
        }),
      );
    } catch (caught) {
      setReport(null);
      setError(errorText(caught, 'The three-way match could not be built.'));
    } finally {
      setIsLoading(false);
    }
  }, [from, to, supplierId, status, tolerancePercent, toleranceAmount]);

  useDebouncedLoadEffect(load, [load], 300);

  const shown = useMemo(() => searchMatches(report?.rows ?? [], term), [report, term]);
  const paged = usePagedRows(shown, `${from}|${to}|${supplierId}|${status}|${term.trim()}`);
  const issues = matchIssueCount(report);

  const toggleStatus = (next: PurchaseMatchStatus) => setStatus((current) => (current === next ? '' : next));

  const isFiltered =
    term.trim() !== '' ||
    supplierId !== '' ||
    status !== '' ||
    from !== daysAgoIso(30) ||
    to !== todayIso() ||
    tolerancePercent !== DEFAULT_TOLERANCE_PERCENT ||
    toleranceAmount !== DEFAULT_TOLERANCE_AMOUNT;
  const resetFilters = () => {
    setFrom(daysAgoIso(30));
    setTo(todayIso());
    setSupplierId('');
    setStatus('');
    setTolerancePercent(DEFAULT_TOLERANCE_PERCENT);
    setToleranceAmount(DEFAULT_TOLERANCE_AMOUNT);
    setTerm('');
  };

  const supplierOptions = useMemo(() => supplierFilterOptions(suppliers), [suppliers]);

  // A computed match, not a stored record: no Date modified column.
  const columns = useMemo<ColumnDef<PurchaseMatchRow>[]>(
    () => [
      {
        id: 'supplier',
        header: 'Supplier',
        meta: { className: 'align-top font-medium text-foreground' },
        cell: ({ row: { original: row } }) => row.supplierName,
      },
      {
        id: 'documents',
        header: 'Documents',
        meta: { className: 'align-top text-xs tabular-nums', wrap: true },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-foreground font-semibold">{row.poCode ?? 'No order'}</div>
            <div className="text-muted-foreground">{row.grnCodes.length ? row.grnCodes.join(', ') : 'No receipt'}</div>
            <div className="text-muted-foreground">
              {row.billCodes.length
                ? `${row.billCodes.join(', ')}${row.supplierBillNo ? ` · ${row.supplierBillNo}` : ''}`
                : 'No bill'}
            </div>
          </>
        ),
      },
      {
        id: 'date',
        header: 'Latest',
        meta: { className: 'align-top text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.date),
      },
      {
        id: 'receivedValue',
        header: 'Received',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => money(row.receivedValue),
      },
      {
        id: 'billedTaxable',
        header: 'Billed',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => (row.billCodes.length ? money(row.billedTaxable) : '—'),
      },
      {
        id: 'tax',
        header: 'Tax billed / expected',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.billCodes.length ? money(row.billedTax) : '—'}
            <div className="text-[11px] text-muted-foreground">
              {row.taxUnverifiable ? 'not checkable' : `expected ${money(row.expectedTax)}`}
            </div>
          </>
        ),
      },
      {
        id: 'variance',
        header: 'Bill − receipts',
        meta: { align: 'right', className: 'align-top tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <Variance value={row.variance.amount} />
            {row.variance.tax !== null && row.variance.tax !== 0 && (
              <div className="text-[11px]">
                tax <Variance value={row.variance.tax} />
              </div>
            )}
          </>
        ),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { className: 'align-top text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <MatchStatusChip status={row.status} />
            {row.unbilledGrnCodes.length > 0 && row.billCodes.length > 0 && (
              <div className="text-warning-emphasis mt-1">Unbilled: {row.unbilledGrnCodes.join(', ')}</div>
            )}
          </>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center', className: 'align-top' },
        cell: ({ row: { original: row } }) => (
          <RowActions
            label={`Actions for ${row.poCode ?? row.supplierName}`}
            actions={[
              { label: 'Show lines', icon: List, onSelect: () => setOpen(row) },
              {
                label: 'Check order against receipts',
                icon: Scale,
                onSelect: () => onOpenOrder?.(row.purchaseOrderId as string),
                hidden: !onOpenOrder || !row.purchaseOrderId,
              },
            ]}
          />
        ),
      },
    ],
    [onOpenOrder],
  );

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="Matches checked"
          value={report ? count(report.totals.documents) : '—'}
          hint={report ? `${formatDate(report.period.from)} to ${formatDate(report.period.to)}` : undefined}
          onClick={() => setStatus('')}
          active={status === ''}
        />
        <KpiTile
          label="Need attention"
          value={report ? count(issues) : '—'}
          tone={issues > 0 ? 'danger' : 'success'}
          hint="Over/under-billed, unbilled, no receipt"
        />
        <KpiTile
          label="Received / billed (taxable)"
          value={
            report
              ? `${moneyWhole(report.totals.receivedValue)} / ${moneyWhole(report.totals.billedTaxable)}`
              : '—'
          }
        />
        <KpiTile
          label="Money in dispute"
          value={report ? moneyWhole(report.totals.varianceAmount) : '—'}
          tone={report && report.totals.varianceAmount > 0 ? 'warning' : 'foreground'}
          hint="Bill vs receipts, every open match"
        />
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
        {MATCH_STATUS_ORDER.map((entry) => {
          const meta = MATCH_STATUS_META[entry];
          const value = report?.totals.byStatus[entry] ?? 0;
          return (
            <KpiTile
              key={entry}
              label={meta.label}
              value={report ? count(value) : '—'}
              tone={value > 0 ? meta.tone : 'foreground'}
              hint={meta.hint}
              onClick={() => toggleStatus(entry)}
              active={status === entry}
            />
          );
        })}
      </div>

      {report?.truncated && (
        <Notice tone="warning">
          This period holds more documents than one check reads, or more matches than the list shows. Narrow the
          dates or pick a supplier so nothing is left out.
        </Notice>
      )}

      <div className="space-y-3">
        <DataTableToolbar
          search={term}
          onSearchChange={setTerm}
          searchPlaceholder="Supplier, PO, GRN, bill or invoice number…"
          filters={
            <>
              <ToolbarDateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
              {canPurchase && (
                <DataTableFilter
                  label="Supplier"
                  value={supplierId}
                  onChange={setSupplierId}
                  options={supplierOptions}
                  className="w-full sm:w-56"
                />
              )}
              <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Tolerance %
                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.1}
                  value={tolerancePercent}
                  onChange={(event) => setTolerancePercent(event.target.value)}
                  className={`${inputClass} h-9 w-20 text-[13px] tabular-nums`}
                />
              </label>
              <label className="flex items-center gap-2 text-[13px] text-muted-foreground">
                Tolerance ₹
                <input
                  type="number"
                  min={0}
                  max={1000}
                  step={1}
                  value={toleranceAmount}
                  onChange={(event) => setToleranceAmount(event.target.value)}
                  className={`${inputClass} h-9 w-20 text-[13px] tabular-nums`}
                />
              </label>
            </>
          }
          isFiltered={isFiltered}
          onReset={resetFilters}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(row) => row.key}
          loading={isLoading}
          noun="matches"
          total={error ? 0 : paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          emptyState={
            error ? (
              <ListError error={error} onRetry={() => void load()} />
            ) : term.trim() || status ? (
              'Nothing matches these filters.'
            ) : (
              'No receipts or supplier bills in this period.'
            )
          }
        />
      </div>

      <Notice tone="muted" icon={Scale}>
        A bill is tied to a delivery by its order, or by the supplier&apos;s invoice number (spaces, slashes and
        dashes ignored). A bill on the order that names no delivery is taken to cover all of them. Differences
        within {report ? `${report.tolerance.percent}% or ${money(report.tolerance.amount)}` : 'tolerance'}, whichever
        is larger, count as matched. Tax is checked against each order line&apos;s GST rate; a delivery line that
        is not on an order cannot be checked and is marked so.
      </Notice>

      {open && (
        <MatchLines
          row={open}
          onClose={() => setOpen(null)}
          onOpenOrder={
            onOpenOrder && open.purchaseOrderId
              ? () => {
                  setOpen(null);
                  onOpenOrder(open.purchaseOrderId as string);
                }
              : undefined
          }
        />
      )}
    </>
  );
}

/**
 * The lines behind one match, line by line. These used to open under the row;
 * the shared table has no expanding rows, so they open in a dialog.
 */
function MatchLines({
  row,
  onClose,
  onOpenOrder,
}: {
  row: PurchaseMatchRow;
  onClose: () => void;
  onOpenOrder?: () => void;
}) {
  return (
    <Modal
      title={row.poCode ?? 'No order'}
      description={`${row.supplierName}${row.grnCodes.length ? ` · ${row.grnCodes.join(', ')}` : ''}${
        row.billCodes.length ? ` · ${row.billCodes.join(', ')}` : ''
      }`}
      icon={Scale}
      size="xl"
      onClose={onClose}
      footer={
        <>
          {onOpenOrder && (
            <button type="button" onClick={onOpenOrder} className={`${smallButtonClass.secondary} mr-auto`}>
              Check order against receipts
            </button>
          )}
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Close
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <MatchStatusChip status={row.status} />
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-right px-3 py-2 font-medium">Ordered</th>
                <th className="text-right px-3 py-2 font-medium">Received</th>
                <th className="text-right px-3 py-2 font-medium">Short</th>
                <th className="text-right px-3 py-2 font-medium">Order rate</th>
                <th className="text-right px-3 py-2 font-medium">GRN rate</th>
                <th className="text-right px-3 py-2 font-medium">Rate effect</th>
                <th className="text-right px-3 py-2 font-medium">GST</th>
                <th className="text-right px-3 py-2 font-medium">Expected tax</th>
              </tr>
            </thead>
            <tbody>
              {row.lines.length === 0 ? (
                <tr className="border-t border-border">
                  <td colSpan={9} className="px-3 py-2 text-muted-foreground">
                    No lines: a bill with nothing received against it.
                  </td>
                </tr>
              ) : (
                row.lines.map((line) => (
                  <tr key={`${line.purchaseOrderId ?? ''}:${line.medicineId}`} className="border-t border-border">
                    <td className="px-3 py-1.5 text-foreground">{line.medicineName}</td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {line.purchaseOrderId ? showPackQty(line.orderedQty, lineUnits(line)) : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {showPackQty(line.receivedQty, lineUnits(line))}
                      {line.freeQty > 0 && <span className="text-success-emphasis"> +{showPackQty(line.freeQty, lineUnits(line))} free</span>}
                    </td>
                    <td
                      className={`px-3 py-1.5 text-right tabular-nums ${
                        line.variance.qty !== 0 ? 'text-warning-emphasis font-bold' : 'text-muted-foreground'
                      }`}
                    >
                      {line.purchaseOrderId
                        ? `${line.variance.qty < 0 ? '-' : ''}${showPackQty(Math.abs(line.variance.qty), lineUnits(line))}`
                        : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {line.poRate === null ? '—' : money(line.poRate)}
                    </td>
                    <td
                      className={`px-3 py-1.5 text-right tabular-nums ${line.rateFlag ? 'text-danger-emphasis font-bold' : ''}`}
                    >
                      {line.grnRate === null ? '—' : money(line.grnRate)}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      <Variance value={line.variance.amount} />
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums text-muted-foreground">
                      {line.gstPercent === null ? '—' : `${line.gstPercent}%`}
                    </td>
                    <td className="px-3 py-1.5 text-right tabular-nums">
                      {line.taxUnverifiable ? (
                        <span className="text-warning-emphasis">not on order</span>
                      ) : line.expectedTax === null ? (
                        '—'
                      ) : (
                        money(line.expectedTax)
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
