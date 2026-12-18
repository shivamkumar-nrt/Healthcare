'use client';

import React, { useMemo } from 'react';
import Link from 'next/link';
import {
  ArrowUpRight,
  Boxes,
  Clock,
  FileText,
  Hourglass,
  PackageCheck,
  Scale,
  TrendingUp,
  Undo2,
} from 'lucide-react';
import {
  analyticsApi,
  VALUATION_BASES,
  type GrnRegisterRow,
  type MarginReport,
  type PayablesAgeingReport,
  type SupplierRecoveryRow,
  type ValuationBasis,
} from '@/lib/api/analyticsApi';
import { marginByCategory, rollupClosingStock } from '@/lib/analyticsReports';
import { count, countOf, formatDate, money, moneyWhole, percent, sharedUnit, showQty } from '@/lib/format';
import { Notice } from '@/components/ui/form';
import type { AnalyticsFilters } from './filters';
import { useReport } from './useReport';
import { BarList, GateNote, KpiGrid, KpiTile, Panel, PanelBody, ReportTable, useGate, type Column } from './ReportKit';

/**
 * Purchase, inventory, profit and supplier reports. Inventory stays a summary
 * on purpose: the detailed valuation, movement and expiry screens live under
 * Inventory, and this tab links to them rather than repeating them.
 */

function OpenLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-[11px] font-bold text-primary-emphasis flex items-center gap-1">
      {children} <ArrowUpRight className="w-3.5 h-3.5" />
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Purchase
// ---------------------------------------------------------------------------

const GRN_COLUMNS: Column<GrnRegisterRow>[] = [
  {
    key: 'code',
    label: 'Receipt',
    sortValue: (row) => row.code,
    render: (row) => <span className="font-bold text-primary-emphasis">{row.code}</span>,
  },
  { key: 'receiptDate', label: 'Received', sortValue: (row) => row.receiptDate, firstDirection: 'DESC', render: (row) => formatDate(row.receiptDate) },
  { key: 'supplierName', label: 'Supplier', sortValue: (row) => row.supplierName, render: (row) => row.supplierName },
  {
    key: 'supplierInvoiceNo',
    label: 'Supplier invoice',
    sortValue: (row) => row.supplierInvoiceNo,
    render: (row) =>
      row.unmatched ? (
        <span className="px-2 py-0.5 rounded border text-[11px] font-black bg-warning/20 text-warning-emphasis border-warning/40">
          No invoice no.
        </span>
      ) : (
        <span className="tabular-nums">{row.supplierInvoiceNo}</span>
      ),
  },
  { key: 'lineCount', label: 'Lines', align: 'right', sortValue: (row) => row.lineCount, render: (row) => count(row.lineCount) },
  // Receipt quantities are in packs; a receipt of mixed packs reads "packs".
  {
    key: 'chargedQty',
    label: 'Charged qty',
    align: 'right',
    sortValue: (row) => row.chargedQty,
    render: (row) => countOf(row.chargedQty, row.purchaseUnitLabel ?? 'pack'),
  },
  {
    key: 'freeQty',
    label: 'Free qty',
    align: 'right',
    sortValue: (row) => row.freeQty,
    render: (row) => countOf(row.freeQty, row.purchaseUnitLabel ?? 'pack'),
  },
  {
    key: 'totalValue',
    label: 'Value',
    align: 'right',
    sortValue: (row) => row.totalValue,
    render: (row) => <span className="font-bold">{money(row.totalValue)}</span>,
  },
];

/** The pack every receipt shares, else plain "pack", for totals across them. */
function grnPackUnit(rows: GrnRegisterRow[]): string {
  return sharedUnit(rows.map((row) => row.purchaseUnitLabel ?? 'pack'), 'pack');
}

function GrnRegisterPanel({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('grnRegister');
  const report = useReport(
    allowed,
    () => analyticsApi.grnRegister({ dateFrom: filters.dateFrom, dateTo: filters.dateTo }),
    filters.key,
  );
  return (
    <Panel
      title="Goods received"
      icon={PackageCheck}
      hint="Every receipt in the window, tenant-wide. A receipt with no supplier invoice number will never match a bill."
      actions={<OpenLink href="/purchase/grn">Open receipts</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="grnRegister" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                <KpiTile label="Received value" value={moneyWhole(data.totals.totalValue)} tone="primary" />
                <KpiTile label="Receipts" value={count(data.totals.receipts)} hint={`${count(data.suppliers.length)} suppliers`} />
                <KpiTile
                  label="Packs charged"
                  value={countOf(data.totals.chargedQty, grnPackUnit(data.rows))}
                  hint={`${countOf(data.totals.freeQty, grnPackUnit(data.rows))} free`}
                />
                <KpiTile
                  label="Without invoice no."
                  value={count(data.totals.unmatched)}
                  tone={data.totals.unmatched > 0 ? 'warning' : 'plain'}
                />
              </KpiGrid>
              <div>
                <h4 className="text-[11px] font-bold text-muted-foreground mb-2">By supplier</h4>
                <BarList
                  rows={data.suppliers.slice(0, 10).map((row) => ({
                    key: row.supplierId,
                    label: row.supplierName,
                    value: row.totalValue,
                    display: moneyWhole(row.totalValue),
                  }))}
                  emptyText="Nothing was received in this window."
                />
              </div>
              <ReportTable
                rows={data.rows}
                columns={GRN_COLUMNS}
                rowKey={(row) => row.id}
                noun="receipts"
                persistKey="analytics.stock.grn"
                csvName="goods received"
                period={{ from: filters.dateFrom, to: filters.dateTo }}
                emptyText="Nothing was received in this window."
                totals={{
                  chargedQty: countOf(data.totals.chargedQty, grnPackUnit(data.rows)),
                  freeQty: countOf(data.totals.freeQty, grnPackUnit(data.rows)),
                  totalValue: money(data.totals.totalValue),
                }}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

function PurchaseRegisterPanel({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('purchaseRegister');
  const report = useReport(
    allowed,
    () => analyticsApi.purchaseRegister({ dateFrom: filters.dateFrom, dateTo: filters.dateTo }),
    filters.key,
  );
  return (
    <Panel
      title="Purchase register totals"
      icon={FileText}
      hint="Supplier bills in the window with their input GST - the figures GSTR-2B is reconciled against."
      actions={<OpenLink href="/gst/input">Input GST</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="purchaseRegister" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <KpiGrid>
              <KpiTile label="Bills" value={count(data.rows.length)} />
              <KpiTile label="Taxable value" value={moneyWhole(data.totals.taxableValue)} />
              <KpiTile
                label="Input GST"
                value={moneyWhole(data.totals.igst + data.totals.cgst + data.totals.sgst + data.totals.cess)}
                tone="info"
                hint={`IGST ${money(data.totals.igst)} · CGST ${money(data.totals.cgst)} · SGST ${money(data.totals.sgst)}`}
              />
              <KpiTile label="Invoice total" value={moneyWhole(data.totals.totalAmount)} tone="primary" />
            </KpiGrid>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

export function PurchaseReport({ filters }: { filters: AnalyticsFilters }) {
  return (
    <div className="space-y-4">
      <GrnRegisterPanel filters={filters} />
      <PurchaseRegisterPanel filters={filters} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Inventory
// ---------------------------------------------------------------------------

const BASIS_LABELS: Record<ValuationBasis, string> = {
  BatchActual: 'Batch cost',
  WeightedAverage: 'Weighted average',
  Fifo: 'FIFO',
  Replacement: 'Replacement cost',
};

function StockValuationPanel() {
  const allowed = useGate('stockValuation');
  const report = useReport(allowed, () => analyticsApi.stockValuation(), 'valuation');
  return (
    <Panel
      title="Stock valuation"
      icon={Scale}
      hint="The shelf as it stands today, tenant-wide, on four bases side by side."
      actions={<OpenLink href="/inventory/valuation">Full valuation</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="stockValuation" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-3">
              <KpiGrid>
                {VALUATION_BASES.map((basis) => (
                  <KpiTile
                    key={basis}
                    label={BASIS_LABELS[basis]}
                    value={moneyWhole(data.totals[basis])}
                    tone={basis === 'BatchActual' ? 'primary' : 'plain'}
                  />
                ))}
              </KpiGrid>
              <p className="text-[11px] text-muted-foreground">
                {count(data.itemCount)} items. The bases differ by{' '}
                {percent(data.basisSpreadPercent)}
                {data.uncostedItemCount > 0 &&
                  ` · ${count(data.uncostedItemCount)} item(s) have stock with no batch cost, which values at nothing on the batch basis`}
                .
              </p>
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

function ClosingStockPanel({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  const allowed = useGate('closingStock');
  const report = useReport(
    allowed,
    () =>
      analyticsApi.closingStock({
        asOfDate: filters.dateTo,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    filters.key,
  );
  const items = useMemo(() => rollupClosingStock(report.data?.rows ?? []), [report.data]);
  // Each item's units, so its stock reads as the pharmacy shows quantities.
  const units = useMemo(
    () => new Map((report.data?.rows ?? []).map((row) => [row.medicineId, row] as const)),
    [report.data],
  );

  type Item = (typeof items)[number];
  const columns: Column<Item>[] = [
    { key: 'medicineName', label: 'Item', sortValue: (row) => row.medicineName, render: (row) => <span className="font-semibold">{row.medicineName}</span> },
    { key: 'medicineCode', label: 'Code', sortValue: (row) => row.medicineCode, render: (row) => <span className="tabular-nums text-muted-foreground">{row.medicineCode}</span> },
    { key: 'category', label: 'Category', sortValue: (row) => row.category, render: (row) => row.category ?? '—' },
    { key: 'batchLines', label: 'Batches', align: 'right', sortValue: (row) => row.batchLines, render: (row) => count(row.batchLines) },
    {
      key: 'stockQty',
      label: 'Qty',
      align: 'right',
      sortValue: (row) => row.stockQty,
      render: (row) => <span className="whitespace-nowrap">{(() => {
            const unit = units.get(row.medicineId);
            return showQty(row.stockQty, {
              unitsPerPack: unit?.unitsPerPurchaseUnit,
              packLabel: unit?.purchaseUnitLabel,
              unitLabel: unit?.salesUnitLabel,
            });
          })()}</span>,
    },
    ...(canSeeCosts
      ? [
          {
            key: 'stockValue',
            label: 'Value',
            align: 'right' as const,
            sortValue: (row: Item) => row.stockValue,
            render: (row: Item) => <span className="font-bold">{row.stockValue === undefined ? '—' : money(row.stockValue)}</span>,
          },
        ]
      : []),
  ];

  return (
    <Panel
      title={`Closing stock · ${filters.dateTo}`}
      icon={Boxes}
      hint="Stock as it stood at the end of the day, walked back from today's balances."
    >
      {!allowed ? (
        <GateNote gate="closingStock" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                <KpiTile label="Items in stock" value={count(items.length)} />
                <KpiTile label="Units" value={count(data.totals.stockQty)} />
                {canSeeCosts && data.totals.stockValue !== undefined && (
                  <KpiTile
                    label="Value"
                    value={moneyWhole(data.totals.stockValue)}
                    tone="primary"
                    hint={`At ${data.valuationBasis}`}
                  />
                )}
              </KpiGrid>
              <ReportTable
                rows={items}
                columns={columns}
                rowKey={(row) => row.medicineId}
                noun="items"
                persistKey="analytics.stock.closing"
                csvName="closing stock"
                period={{ to: data.asOfDate }}
                emptyText="Nothing was in stock on this day."
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

function InventoryAgeingPanel({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  const allowed = useGate('inventoryAgeing');
  const report = useReport(allowed, () => analyticsApi.inventoryAgeing({ dateTo: filters.dateTo }), filters.key);
  return (
    <Panel
      title="Inventory ageing"
      icon={Hourglass}
      hint={`How long the stock on the shelf has been held, from the day it arrived, as of ${filters.dateTo}. Tenant-wide.`}
      actions={<OpenLink href="/inventory/movement">Dead / slow stock</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="inventoryAgeing" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-3">
              <BarList
                tone="warning"
                rows={data.buckets.map((bucket) => ({
                  key: bucket.label,
                  label: bucket.label,
                  value: canSeeCosts && bucket.stockValue !== undefined ? bucket.stockValue : bucket.batchCount,
                  display: canSeeCosts && bucket.stockValue !== undefined
                    ? moneyWhole(bucket.stockValue)
                    : `${count(bucket.batchCount)} batches`,
                }))}
              />
              {data.undated.batchCount > 0 && <Notice tone="muted">{data.undated.note}</Notice>}
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

export function InventoryReport({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  return (
    <div className="space-y-4">
      <StockValuationPanel />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <InventoryAgeingPanel filters={filters} canSeeCosts={canSeeCosts} />
        <ClosingStockPanel filters={filters} canSeeCosts={canSeeCosts} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Profit
// ---------------------------------------------------------------------------

const MARGIN_COLUMNS: Column<MarginReport['rows'][number]>[] = [
  { key: 'medicineName', label: 'Item', sortValue: (row) => row.medicineName, render: (row) => <span className="font-semibold">{row.medicineName}</span> },
  { key: 'category', label: 'Category', sortValue: (row) => row.category, render: (row) => row.category ?? '—' },
  { key: 'qty', label: 'Qty', align: 'right', sortValue: (row) => row.qty, render: (row) => <span className="whitespace-nowrap">{showQty(row.qty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })}</span> },
  { key: 'revenue', label: 'Revenue', align: 'right', sortValue: (row) => row.revenue, render: (row) => money(row.revenue) },
  { key: 'cost', label: 'Cost', align: 'right', sortValue: (row) => row.cost, render: (row) => money(row.cost) },
  {
    key: 'marginAmount',
    label: 'Margin',
    align: 'right',
    sortValue: (row) => row.marginAmount,
    render: (row) => (
      <span className={`font-bold ${row.marginAmount < 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}`}>
        {money(row.marginAmount)}
      </span>
    ),
  },
  { key: 'marginPercent', label: 'Margin %', align: 'right', sortValue: (row) => row.marginPercent, render: (row) => percent(row.marginPercent) },
];

export function ProfitReport({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('margin');
  const report = useReport(
    allowed,
    () =>
      analyticsApi.margin({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    filters.key,
  );
  const categories = useMemo(() => marginByCategory(report.data?.rows ?? []), [report.data]);

  return (
    <Panel
      title="Profit"
      icon={TrendingUp}
      hint="Margin on taxable value, with cost from the batch that was dispensed, for the branch in the filter bar."
    >
      {!allowed ? (
        <GateNote gate="margin" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                <KpiTile label="Revenue" value={moneyWhole(data.totals.revenue)} tone="primary" hint="Before GST" />
                <KpiTile label="Cost" value={moneyWhole(data.totals.cost)} />
                <KpiTile
                  label="Margin"
                  value={moneyWhole(data.totals.marginAmount)}
                  tone={data.totals.marginAmount < 0 ? 'danger' : 'success'}
                />
                <KpiTile label="Margin %" value={percent(data.totals.marginPercent)} />
              </KpiGrid>
              {data.unpriced.lineCount > 0 && <Notice tone="warning">{data.unpriced.note}</Notice>}
              <div>
                <h4 className="text-[11px] font-bold text-muted-foreground mb-2">Margin by category</h4>
                <BarList
                  tone="info"
                  rows={categories.slice(0, 12).map((row) => ({
                    key: row.category,
                    label: row.category,
                    value: row.marginAmount,
                    display: `${moneyWhole(row.marginAmount)} · ${percent(row.marginPercent)}`,
                  }))}
                  emptyText="Nothing sold in this window."
                />
              </div>
              <ReportTable
                rows={data.rows}
                columns={MARGIN_COLUMNS}
                rowKey={(row) => row.medicineId}
                noun="items"
                persistKey="analytics.stock.profit"
                csvName="margin by item"
                period={{ from: filters.dateFrom, to: filters.dateTo }}
                emptyText="Nothing sold in this window."
                totals={{
                  revenue: money(data.totals.revenue),
                  cost: money(data.totals.cost),
                  marginAmount: money(data.totals.marginAmount),
                  marginPercent: percent(data.totals.marginPercent),
                }}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------
// Supplier
// ---------------------------------------------------------------------------

const RECOVERY_COLUMNS: Column<SupplierRecoveryRow>[] = [
  { key: 'supplierName', label: 'Supplier', sortValue: (row) => row.supplierName, render: (row) => <span className="font-semibold">{row.supplierName}</span> },
  { key: 'writtenOffValue', label: 'Written off', align: 'right', sortValue: (row) => row.writtenOffValue, render: (row) => money(row.writtenOffValue) },
  { key: 'returnedValue', label: 'Returned', align: 'right', sortValue: (row) => row.returnedValue, render: (row) => money(row.returnedValue) },
  { key: 'settledValue', label: 'Credited', align: 'right', sortValue: (row) => row.settledValue, render: (row) => money(row.settledValue) },
  {
    key: 'unrecoveredValue',
    label: 'Never claimed',
    align: 'right',
    sortValue: (row) => row.unrecoveredValue,
    render: (row) => <span className={(row.unrecoveredValue ?? 0) > 0 ? 'font-bold text-danger-emphasis' : ''}>{money(row.unrecoveredValue)}</span>,
  },
  { key: 'recoveryPercent', label: 'Recovery', align: 'right', sortValue: (row) => row.recoveryPercent, render: (row) => percent(row.recoveryPercent) },
  { key: 'settlementPercent', label: 'Settled', align: 'right', sortValue: (row) => row.settlementPercent, render: (row) => percent(row.settlementPercent) },
];

/** The four values are purchase-rate figures the API leaves out without costs:read. */
const RECOVERY_VALUE_KEYS = new Set(['writtenOffValue', 'returnedValue', 'settledValue', 'unrecoveredValue']);

/** Without costs the table reads in quantities: what was lost and what went back. */
const RECOVERY_COLUMNS_NO_COST: Column<SupplierRecoveryRow>[] = [
  RECOVERY_COLUMNS[0],
  // A supplier's items are in different units, so these read as plain units.
  {
    key: 'writtenOffQty',
    label: 'Written off units',
    align: 'right',
    sortValue: (row) => row.writtenOffQty,
    render: (row) => countOf(row.writtenOffQty, 'unit'),
  },
  {
    key: 'returnedQty',
    label: 'Returned units',
    align: 'right',
    sortValue: (row) => row.returnedQty,
    render: (row) => countOf(row.returnedQty, 'unit'),
  },
  ...RECOVERY_COLUMNS.slice(1).filter((column) => !RECOVERY_VALUE_KEYS.has(column.key)),
];

function SupplierRecoveryPanel({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  const allowed = useGate('supplierRecovery');
  const report = useReport(
    allowed,
    () => analyticsApi.supplierRecovery({ dateFrom: filters.dateFrom, dateTo: filters.dateTo }),
    filters.key,
  );
  return (
    <Panel
      title="Expiry recovery by supplier"
      icon={Undo2}
      hint="Whose stock was lost, and how much of it went back to them and came back as credit."
    >
      {!allowed ? (
        <GateNote gate="supplierRecovery" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                {canSeeCosts ? (
                  <>
                    <KpiTile label="Written off" value={moneyWhole(data.totals.writtenOffValue)} tone="danger" />
                    <KpiTile label="Returned" value={moneyWhole(data.totals.returnedValue)} />
                    <KpiTile label="Credited back" value={moneyWhole(data.totals.settledValue)} tone="success" />
                  </>
                ) : (
                  <>
                    <KpiTile label="Written off units" value={countOf(data.totals.writtenOffQty, 'unit')} tone="danger" />
                    <KpiTile label="Returned units" value={countOf(data.totals.returnedQty, 'unit')} />
                  </>
                )}
                <KpiTile label="Recovery" value={percent(data.totals.recoveryPercent)} tone="primary" />
              </KpiGrid>
              <ReportTable
                rows={data.rows}
                columns={canSeeCosts ? RECOVERY_COLUMNS : RECOVERY_COLUMNS_NO_COST}
                rowKey={(row) => row.supplierId ?? row.supplierName}
                noun="suppliers"
                persistKey="analytics.stock.supplier-recovery"
                csvName="supplier recovery"
                period={{ from: filters.dateFrom, to: filters.dateTo }}
                emptyText="No stock was written off or returned in this window."
                totals={{
                  ...(canSeeCosts
                    ? {
                        writtenOffValue: money(data.totals.writtenOffValue),
                        returnedValue: money(data.totals.returnedValue),
                        settledValue: money(data.totals.settledValue),
                        unrecoveredValue: money(data.totals.unrecoveredValue),
                      }
                    : {
                        writtenOffQty: countOf(data.totals.writtenOffQty, 'unit'),
                        returnedQty: countOf(data.totals.returnedQty, 'unit'),
                      }),
                  recoveryPercent: percent(data.totals.recoveryPercent),
                  settlementPercent: percent(data.totals.settlementPercent),
                }}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

type AgeingSupplier = PayablesAgeingReport['suppliers'][number];

const bucketAmount = (row: AgeingSupplier, bucket: string) =>
  row.buckets.find((entry) => entry.bucket === bucket)?.outstanding ?? 0;

const AGEING_COLUMNS: Column<AgeingSupplier>[] = [
  { key: 'supplierName', label: 'Supplier', sortValue: (row) => row.supplierName, render: (row) => <span className="font-semibold">{row.supplierName}</span> },
  { key: 'notDue', label: 'Not due', align: 'right', sortValue: (row) => bucketAmount(row, 'notDue'), render: (row) => money(bucketAmount(row, 'notDue')) },
  { key: 'days1To30', label: '1–30', align: 'right', sortValue: (row) => bucketAmount(row, 'days1To30'), render: (row) => money(bucketAmount(row, 'days1To30')) },
  { key: 'days31To60', label: '31–60', align: 'right', sortValue: (row) => bucketAmount(row, 'days31To60'), render: (row) => money(bucketAmount(row, 'days31To60')) },
  { key: 'days61To90', label: '61–90', align: 'right', sortValue: (row) => bucketAmount(row, 'days61To90'), render: (row) => money(bucketAmount(row, 'days61To90')) },
  {
    key: 'over90',
    label: '90+',
    align: 'right',
    sortValue: (row) => bucketAmount(row, 'over90'),
    render: (row) => {
      const value = bucketAmount(row, 'over90');
      return <span className={value > 0 ? 'font-bold text-danger-emphasis' : ''}>{money(value)}</span>;
    },
  },
  {
    key: 'outstanding',
    label: 'Outstanding',
    align: 'right',
    sortValue: (row) => row.outstanding,
    render: (row) => <span className="font-bold text-warning-emphasis">{money(row.outstanding)}</span>,
  },
  { key: 'oldestOverdueDays', label: 'Oldest overdue (days)', align: 'right', sortValue: (row) => row.oldestOverdueDays, render: (row) => count(row.oldestOverdueDays) },
];

function PayablesAgeingPanel() {
  const allowed = useGate('payablesAgeing');
  const report = useReport(allowed, () => analyticsApi.payablesAgeing(), 'ageing');
  return (
    <Panel
      title="What the clinic owes suppliers"
      icon={Clock}
      hint="Unpaid supplier bills as of today, bucketed against their due date."
      actions={<OpenLink href="/purchase/invoices">Purchase invoices</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="payablesAgeing" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-[16rem_1fr] gap-4 items-start">
                <KpiTile
                  label="Owed to suppliers"
                  value={moneyWhole(data.outstanding)}
                  tone="warning"
                  hint={`${count(data.suppliers.length)} suppliers`}
                />
                <BarList
                  tone="warning"
                  rows={data.totals.map((bucket) => ({
                    key: bucket.bucket,
                    label: bucket.label,
                    value: bucket.outstanding,
                    display: `${moneyWhole(bucket.outstanding)} · ${count(bucket.billCount)} bills`,
                  }))}
                />
              </div>
              {data.pendingReturnTotal > 0 && (
                <Notice tone="info">
                  {money(data.pendingReturnTotal)} in returns is awaiting credit. {data.pendingReturnNote}
                </Notice>
              )}
              <ReportTable
                rows={data.suppliers}
                columns={AGEING_COLUMNS}
                rowKey={(row) => row.supplierId}
                noun="suppliers"
                persistKey="analytics.stock.payables-ageing"
                csvName="payables ageing"
                period={{ to: data.asOfDate }}
                emptyText="Nothing is owed to any supplier."
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

export function SupplierReport({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  return (
    <div className="space-y-4">
      <SupplierRecoveryPanel filters={filters} canSeeCosts={canSeeCosts} />
      <PayablesAgeingPanel />
    </div>
  );
}

