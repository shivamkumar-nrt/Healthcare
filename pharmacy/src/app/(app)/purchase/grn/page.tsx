'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import Link from 'next/link';
import { AlertTriangle, ClipboardList, Eye, Loader2, PackageOpen, Plus } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import {
  purchaseDocsApi,
  type GoodsReceiptDetail,
  type GoodsReceiptRegister,
  type GoodsReceiptRow,
} from '@/lib/api/purchaseApi';
import { receiptBillFigures, sortRows } from '@/lib/purchaseDocs';
import {
  count,
  countOf,
  formatDate,
  formatExpiry,
  money,
  moneyWhole,
  sharedUnit,
  showPackQty,
  toNumber,
  unitWord,
} from '@/lib/format';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { toggleSort, type SortDirections, type TableSort } from '@/lib/tableSort';
import { usePersistentSort } from '@/lib/usePersistentSort';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableFilter, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { Modal, Notice, buttonClass } from '@/components/ui/form';
import {
  KpiTile,
  PageHeader,
  RowAction,
  errorText,
  useSupplierOptions,
} from '../orders/purchaseParts';
import { ListError, ToolbarDateRange, supplierFilterOptions } from '../_listParts';

type GrnSortColumn = 'code' | 'receiptDate' | 'supplierName' | 'totalValue' | 'lineCount' | 'updatedAt';

const GRN_SORT_DIRECTIONS: SortDirections<GrnSortColumn> = {
  code: 'DESC',
  receiptDate: 'DESC',
  supplierName: 'ASC',
  totalValue: 'DESC',
  lineCount: 'DESC',
  updatedAt: 'DESC',
};

const GRN_SORT_VALUE: Record<GrnSortColumn, (row: GoodsReceiptRow) => string | number | null> = {
  code: (row) => row.code,
  receiptDate: (row) => row.receiptDate,
  supplierName: (row) => row.supplierName,
  totalValue: (row) => toNumber(row.totalValue),
  lineCount: (row) => row.lineCount,
  updatedAt: (row) => (row.updatedAt ? Date.parse(row.updatedAt) || null : null),
};

/** Last changed first, like every list; the choice is remembered per browser. */
const GRN_DEFAULT_SORT: TableSort<GrnSortColumn> = { column: 'updatedAt', direction: 'DESC' };

/** The most the register returns in one read (`GoodsReceiptQueryDto.limit` caps at 1000). */
const REGISTER_LIMIT = 500;

/** Warnings the server wrote onto a delivery start with this mark (`receivePurchaseOrder`). */
const WARNING_MARK = '⚠';

/**
 * The goods receipt register: every delivery as a numbered document.
 *
 * A receipt is written when goods are booked in — against a purchase order,
 * as a direct entry, or from an imported distributor file — so this screen
 * reads, and the two ways to add one are the header's links. The register
 * starts on the date receipts began to be written as documents; deliveries
 * before that moved stock but left no receipt, and the API says so rather
 * than reconstructing them.
 *
 * `GET goods-receipts` is `tenant:pharmacy.inventory:purchase` or
 * `tenant:pharmacy.inventory:stock` (pharmacy.controller.ts, `listGoodsReceipts`),
 * so either CAN_EDIT_PURCHASE_PTR or CAN_MANAGE_STOCK opens it.
 */
export default function GoodsReceiptsPage() {
  const { currentUser, hasAccess } = useRBAC();
  const toast = useToast();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canRead = canPurchase || hasAccess('CAN_MANAGE_STOCK');

  const suppliers = useSupplierOptions(canRead);

  const [search, setSearch] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [register, setRegister] = useState<GoodsReceiptRegister | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<GoodsReceiptDetail | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const [sort, setSort] = usePersistentSort('purchase.grn', GRN_DEFAULT_SORT, GRN_SORT_DIRECTIONS);

  const load = useCallback(async () => {
    if (!canRead) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setRegister(
        await purchaseDocsApi.listGoodsReceipts({
          search: search.trim() || undefined,
          supplierId: supplierId || undefined,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          limit: REGISTER_LIMIT,
        }),
      );
    } catch (caught) {
      setRegister(null);
      setError(errorText(caught, 'The receipt register could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canRead, search, supplierId, dateFrom, dateTo]);

  useDebouncedLoadEffect(load, [load], 300);

  const sorted = useMemo(
    () => sortRows(register?.rows ?? [], GRN_SORT_VALUE[sort.column], sort.direction),
    [register, sort],
  );
  const filterKey = [search.trim(), supplierId, dateFrom, dateTo, sort.column, sort.direction].join('|');
  const paged = usePagedRows(sorted, filterKey);

  const open = useCallback(
    async (row: GoodsReceiptRow) => {
      setOpeningId(row.id);
      try {
        setDetail(await purchaseDocsApi.getGoodsReceipt(row.id));
      } catch (caught) {
        toast.error(errorText(caught, `${row.code} could not be opened.`));
      } finally {
        setOpeningId(null);
      }
    },
    [toast],
  );

  const sortBy = (column: string) =>
    setSort((current) => toggleSort(current, column as GrnSortColumn, GRN_SORT_DIRECTIONS));
  const supplierOptions = useMemo(() => supplierFilterOptions(suppliers), [suppliers]);

  const columns = useMemo<ColumnDef<GoodsReceiptRow>[]>(
    () => [
      {
        id: 'code',
        header: 'GRN',
        enableSorting: true,
        cell: ({ row: { original: row } }) => (
          <>
            <button
              type="button"
              onClick={() => void open(row)}
              className="font-semibold text-foreground hover:text-primary-emphasis tabular-nums inline-flex items-center gap-1"
            >
              {row.code}
              {row.notes?.includes(WARNING_MARK) && (
                <AlertTriangle className="w-3.5 h-3.5 text-warning-emphasis" aria-label="Has warnings" />
              )}
            </button>
            {row.receivedByName && <div className="text-[11px] text-muted-foreground">by {row.receivedByName}</div>}
          </>
        ),
      },
      {
        id: 'receiptDate',
        header: 'Received',
        enableSorting: true,
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => formatDate(row.receiptDate),
      },
      {
        id: 'supplierName',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'text-foreground' },
        cell: ({ row: { original: row } }) => row.supplierName ?? '—',
      },
      {
        id: 'supplierInvoice',
        header: 'Supplier invoice',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            {row.supplierInvoiceNo ?? <span className="text-warning-emphasis">none recorded</span>}
            {row.supplierInvoiceDate && <div className="text-[11px]">{formatDate(row.supplierInvoiceDate)}</div>}
          </>
        ),
      },
      {
        id: 'purchaseOrder',
        header: 'PO',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: row } }) =>
          row.purchaseOrderCode ?? <span className="text-[11px]">Direct</span>,
      },
      {
        id: 'lineCount',
        header: 'Lines',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => count(row.lineCount),
      },
      {
        id: 'qty',
        header: 'Qty (+ free)',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            {countOf(row.chargedQty, row.purchaseUnitLabel ?? 'pack')}
            {row.freeQty > 0 && (
              <span className="text-success-emphasis"> +{countOf(row.freeQty, row.purchaseUnitLabel ?? 'pack')} free</span>
            )}
          </>
        ),
      },
      {
        id: 'totalValue',
        header: 'Value',
        enableSorting: true,
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.totalValue),
      },
      dateModifiedColumn<GoodsReceiptRow>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) =>
          openingId === row.id ? (
            <Loader2 className="inline w-4 h-4 animate-spin text-muted-foreground" />
          ) : (
            <RowAction label={`Open ${row.code}`} icon={Eye} onClick={() => void open(row)} />
          ),
      },
    ],
    [open, openingId],
  );

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open the goods receipt register', currentUser?.role, [
          'tenant:pharmacy.inventory:purchase',
          'tenant:pharmacy.inventory:stock',
        ])}
      </PermissionNote>
    );
  }

  const rows = register?.rows ?? [];
  const hasFilters = Boolean(search.trim() || supplierId || dateFrom || dateTo);
  const withWarnings = rows.filter((row) => row.notes?.includes(WARNING_MARK)).length;
  // The totals cover every row shown; one shared pack names them, else "packs".
  const freeUnit = register?.truncated ? 'pack' : sharedUnit(rows.map((row) => row.purchaseUnitLabel ?? 'pack'), 'pack');

  return (
    <div className="space-y-6">
      <PageHeader
        icon={PackageOpen}
        title="Goods receipts (GRN)"
        subtitle="Every delivery booked in, as a numbered document: supplier, invoice, batches and value."
        actions={
          canPurchase ? (
            <>
              <Link href="/purchase/orders?status=OPEN" className={buttonClass.secondary}>
                <ClipboardList className="w-4 h-4" /> Receive against PO
              </Link>
              <Link href="/purchase" className={buttonClass.primary}>
                <Plus className="w-4 h-4 stroke-[2.5]" /> New receipt
              </Link>
            </>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiTile
          label="Receipts"
          value={register ? count(register.totalCount) : '—'}
          hint={register?.truncated ? `Latest ${count(rows.length)} shown` : hasFilters ? 'matching the filters' : 'in the register'}
          tone="primary"
        />
        <KpiTile
          label="Value received"
          value={register ? moneyWhole(register.totals.totalValue) : '—'}
          hint="Goods value, before tax"
        />
        <KpiTile
          label="Free (scheme) packs"
          value={register ? countOf(register.totals.freeQty, freeUnit) : '—'}
          hint="On the shelf, not on the bill"
          tone="success"
        />
        <KpiTile
          label="With warnings"
          value={register ? count(withWarnings) : '—'}
          hint={register?.registerBeginsOn ? `Register begins ${formatDate(register.registerBeginsOn)}` : 'Short-dated or rate above order'}
          tone={withWarnings > 0 ? 'warning' : 'foreground'}
        />
      </div>

      {register?.truncated && (
        <Notice tone="warning">
          {count(register.totalCount)} receipts match; the latest {count(rows.length)} are listed and the tiles
          count only those. Narrow the dates or pick a supplier to see the rest.
        </Notice>
      )}

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="GRN, supplier invoice, supplier or PO number…"
          filters={
            <>
              <DataTableFilter
                label="Supplier"
                value={supplierId}
                onChange={setSupplierId}
                options={supplierOptions}
                className="w-full sm:w-56"
              />
              <ToolbarDateRange from={dateFrom} to={dateTo} onFrom={setDateFrom} onTo={setDateTo} />
            </>
          }
          isFiltered={hasFilters}
          onReset={() => {
            setSearch('');
            setSupplierId('');
            setDateFrom('');
            setDateTo('');
          }}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />

        <DataTable
          columns={columns}
          data={error ? [] : paged.pageRows}
          getRowId={(row) => row.id}
          loading={isLoading}
          noun="receipts"
          total={error ? 0 : paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          sort={sort}
          onSort={sortBy}
          emptyState={
            error ? (
              <ListError error={error} onRetry={() => void load()} />
            ) : hasFilters ? (
              'No receipt matches these filters.'
            ) : (
              'No goods receipts have been recorded yet.'
            )
          }
        />
      </div>

      {register?.coverageNote && <Notice tone="muted">{register.coverageNote}</Notice>}
      <Notice tone="muted">
        Deliveries received against a purchase order are written here, and so are direct receipts (New receipt)
        and imported distributor files when a supplier is named. A direct receipt keyed with no supplier moves stock
        and opens batches but has no goods receipt document.
      </Notice>

      {detail && <ReceiptDetail receipt={detail} onClose={() => setDetail(null)} />}
    </div>
  );
}

/** One delivery with its lines, as the register holds it. */
function ReceiptDetail({ receipt, onClose }: { receipt: GoodsReceiptDetail; onClose: () => void }) {
  const notes = receipt.notes ?? '';
  // A total across lines names their unit only when they all share one.
  const packUnit = sharedUnit(receipt.items.map((line) => line.purchaseUnitLabel), 'pack');
  const bill = receiptBillFigures(receipt);
  const warnings = notes
    .split('\n')
    .filter((line) => line.startsWith(WARNING_MARK))
    .map((line) => line.replace(WARNING_MARK, '').trim());
  const remarks = notes
    .split('\n')
    .filter((line) => line.trim() && !line.startsWith(WARNING_MARK))
    .join('\n');

  return (
    <Modal
      title={receipt.code}
      description={`${receipt.supplier?.name ?? 'Supplier'} · received ${formatDate(receipt.receiptDate)}${
        receipt.supplierInvoiceNo ? ` · invoice ${receipt.supplierInvoiceNo}` : ''
      }${receipt.supplierInvoiceDate ? ` of ${formatDate(receipt.supplierInvoiceDate)}` : ''}`}
      icon={PackageOpen}
      size="xl"
      onClose={onClose}
      footer={
        <>
          {receipt.purchaseOrder && (
            <Link href={`/purchase/checking?po=${receipt.purchaseOrder.id}`} className={`${buttonClass.secondary} mr-auto`}>
              Check {receipt.purchaseOrder.code} against its receipts
            </Link>
          )}
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Close
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <Figure label="Purchase order" value={receipt.purchaseOrder?.code ?? 'Direct receipt'} />
          <Figure label="Lines" value={count(receipt.lineCount)} />
          <Figure
            label="Quantity (+ free)"
            value={`${countOf(receipt.chargedQty, packUnit)}${receipt.freeQty ? ` +${countOf(receipt.freeQty, packUnit)} free` : ''}`}
          />
          <Figure
            label={bill.hasBillFigures ? 'Net amount' : 'Value'}
            value={bill.hasBillFigures ? money(bill.payable) : money(receipt.totalValue)}
          />
        </div>

        {warnings.length > 0 && (
          <Notice tone="warning">
            <ul className="space-y-1">
              {warnings.map((warning) => (
                <li key={warning}>{warning}</li>
              ))}
            </ul>
          </Notice>
        )}

        {/* The same columns as Purchase Entry, so the receipt reads like the
            bill it was keyed from. */}
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr className="whitespace-nowrap">
                <th className="text-center px-2 py-2 font-medium">Sr</th>
                <th className="text-left px-3 py-2 font-medium">Item</th>
                <th className="text-left px-3 py-2 font-medium">Batch</th>
                <th className="text-right px-3 py-2 font-medium">MRP</th>
                <th className="text-left px-3 py-2 font-medium">Expiry</th>
                <th className="text-right px-3 py-2 font-medium">Qty</th>
                <th className="text-right px-3 py-2 font-medium">Free</th>
                <th className="text-right px-3 py-2 font-medium">Net qty</th>
                <th className="text-right px-3 py-2 font-medium">Rate (PTR)</th>
                <th className="text-right px-3 py-2 font-medium">Dis %</th>
                <th className="text-right px-3 py-2 font-medium">Sch %</th>
                <th className="text-right px-3 py-2 font-medium">GST %</th>
                <th className="text-right px-3 py-2 font-medium">Amount w/o GST</th>
                <th className="text-right px-3 py-2 font-medium">Amount w/ GST</th>
              </tr>
            </thead>
            <tbody>
              {receipt.items.length === 0 ? (
                <tr>
                  <td colSpan={14} className="px-3 py-8 text-center text-muted-foreground">
                    No lines on this receipt.
                  </td>
                </tr>
              ) : (
                receipt.items.map((line, index) => {
                  const perPack = Math.max(1, Number(line.unitsPerPurchaseUnit) || 1);
                  const pack = line.purchaseUnitLabel ? unitWord(line.purchaseUnitLabel, 1) : '';
                  const units = { unitsPerPack: perPack, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel };
                  const hasBill = line.billRate !== null && line.billRate !== undefined;
                  const percent = (value: number | string | null | undefined) =>
                    value === null || value === undefined ? '—' : `${toNumber(value)}%`;
                  const gstAmount = line.gstAmount === null || line.gstAmount === undefined ? null : toNumber(line.gstAmount);
                  return (
                    <tr key={line.id} className="border-t border-border align-top">
                      <td className="px-2 py-2 text-center tabular-nums text-muted-foreground">{index + 1}</td>
                      <td className="px-3 py-2 font-medium text-foreground min-w-48">{line.medicineName}</td>
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{line.batchNo ?? '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground whitespace-nowrap">
                        {/* Kept per loose unit; shown per pack, as printed on it. */}
                        {line.mrp === null || line.mrp === undefined ? '—' : money(toNumber(line.mrp) * perPack)}
                        {line.mrp !== null && line.mrp !== undefined && perPack > 1 && pack && <span> / {pack}</span>}
                      </td>
                      <td className="px-3 py-2 tabular-nums text-muted-foreground">{formatExpiry(line.expiryDate)}</td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {showPackQty(line.chargedQty, units)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-success-emphasis">
                        {line.freeQty ? showPackQty(line.freeQty, units) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap font-semibold">
                        {showPackQty(toNumber(line.chargedQty) + toNumber(line.freeQty), units)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">
                        {/* The bill's rate; older receipts kept only the rate after discounts. */}
                        {money(hasBill ? line.billRate : line.unitPrice)}
                        {pack && <span className="text-muted-foreground"> / {pack}</span>}
                        {hasBill && toNumber(line.billRate) !== toNumber(line.unitPrice) && (
                          <div className="text-[11px] text-muted-foreground">
                            net {money(line.unitPrice)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{percent(line.discountPercent)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{percent(line.schemePercent)}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{percent(line.gstPercent)}</td>
                      <td className="px-3 py-2 text-right tabular-nums">{money(line.amount)}</td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-primary-emphasis">
                        {gstAmount === null ? '—' : money(toNumber(line.amount) + gstAmount)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* The bill's footer, in the order it works it out. */}
        {bill.hasBillFigures && (
          <div className="rounded-lg border border-border p-3 flex flex-wrap items-end justify-between gap-4 text-xs tabular-nums">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-x-4 gap-y-2 flex-1 min-w-0">
              <BillFigure label="Gross" value={money(bill.gross)} />
              <BillFigure label="Scheme" value={`− ${money(bill.scheme)}`} />
              <BillFigure label="Discount" value={`− ${money(bill.discount)}`} />
              <BillFigure
                label={bill.cashPercent > 0 ? `Cash disc ${bill.cashPercent}%` : 'Cash disc'}
                value={`− ${money(bill.cash)}`}
              />
              <BillFigure label="Taxable" value={money(bill.taxable)} />
              <BillFigure label="GST" value={`+ ${money(bill.gst)}`} />
              <BillFigure
                label="Round off"
                value={`${bill.roundOff < 0 ? '−' : '+'} ${money(Math.abs(bill.roundOff))}`}
              />
              <BillFigure label="Bill value" value={money(bill.net)} />
            </div>
            <div className="text-right">
              <div className="text-[11px] font-semibold text-muted-foreground">Net amount</div>
              <div className="text-xl font-black text-primary-emphasis">{money(bill.payable)}</div>
            </div>
          </div>
        )}

        {remarks && (
          <p className="text-xs text-muted-foreground whitespace-pre-line">
            <span className="font-semibold text-foreground">Notes: </span>
            {remarks}
          </p>
        )}
      </div>
    </Modal>
  );
}

function BillFigure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold text-muted-foreground truncate">{label}</div>
      <div className="text-sm font-bold text-foreground truncate">{value}</div>
    </div>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border bg-background p-3">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className="mt-1 font-bold text-foreground tabular-nums truncate">{value}</div>
    </div>
  );
}
