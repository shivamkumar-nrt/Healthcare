'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { Download, FileSpreadsheet, Lock } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { financeApi } from '@/lib/pharmacyApi';
import { count, money, startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { hsnReturnRow } from '@/lib/accountsGst';
import { inputClass, smallButtonClass } from '@/components/ui/form';

type Tab = 'GSTR1' | 'GSTR3B' | 'PURCHASE';

interface TaxBucket {
  taxableValue: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
}

interface Gstr1Report {
  period: { from: string; to: string };
  gstin: string | null;
  b2b: Array<Record<string, unknown>>;
  b2cs: Array<{
    placeOfSupply: string | null;
    ratePercent: number;
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
  }>;
  cdnr: Array<Record<string, unknown>>;
  cdnur: Array<Record<string, unknown>>;
  hsn: Array<{
    hsnCode: string;
    description: string | null;
    items?: unknown[];
    uqc: string;
    totalQty: number;
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
  }>;
  documents: Array<{
    natureOfDocument: string;
    fromSerial: string;
    toSerial: string;
    totalNumber: number;
    cancelled: number;
  }>;
  counts: { invoices: number; creditNotes: number };
}

interface Gstr3bReport {
  period: { from: string; to: string };
  outwardTaxable: TaxBucket;
  outwardNilRatedExempt: { taxableValue: number };
  eligibleItc: Omit<TaxBucket, 'taxableValue'>;
  netPayable: Omit<TaxBucket, 'taxableValue'>;
}

interface PurchaseRegisterReport {
  period: { from: string; to: string };
  rows: Array<{
    supplierName: string;
    supplierGstin: string | null;
    invoiceNumber: string | null;
    invoiceDate: string | null;
    taxableValue: number;
    igst: number;
    cgst: number;
    sgst: number;
    totalAmount: number;
  }>;
  totals: { taxableValue: number; igst: number; cgst: number; sgst: number; totalAmount: number };
}

function toCsv(rows: Array<Record<string, unknown>>): string {
  if (rows.length === 0) return '';
  const header = Object.keys(rows[0]);
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [
    header.join(','),
    ...rows.map((row) => header.map((key) => escape(row[key])).join(',')),
  ].join('\r\n');
}

const NO_B2CS: Gstr1Report['b2cs'] = [];
const NO_HSN: Gstr1Report['hsn'] = [];
const NO_DOCUMENTS: Gstr1Report['documents'] = [];
const NO_REGISTER_ROWS: PurchaseRegisterReport['rows'] = [];

type B2csRow = Gstr1Report['b2cs'][number];
type HsnRow = Gstr1Report['hsn'][number];
type DocumentRow = Gstr1Report['documents'][number];
type RegisterRow = PurchaseRegisterReport['rows'][number];

const TABS = [
  ['GSTR1', 'GSTR-1 (outward)'],
  ['GSTR3B', 'GSTR-3B (summary)'],
  ['PURCHASE', 'Purchase register'],
] as const;

/** A money column of a return table: right-aligned, in rupees. */
function moneyColumn<T>(id: string, header: string, value: (row: T) => number, className = ''): ColumnDef<T> {
  return {
    id,
    header,
    meta: { align: 'right', className: `text-xs tabular-nums text-foreground ${className}` },
    cell: ({ row }) => money(value(row.original)),
  };
}

function download(name: string, csv: string) {
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/**
 * The GST returns, built from the bills themselves.
 *
 * Nothing is keyed in here: B2B, B2C, credit notes and the HSN summary are all
 * derived from invoices the counter already raised, so what is filed and what
 * was sold cannot drift apart.
 */
export default function GstFilingPage() {
  const { activeBranch, hasAccess } = useRBAC();
  const canFile = hasAccess('CAN_EXPORT_TAX_REPORTS');

  const [tab, setTab] = useState<Tab>('GSTR1');
  const [dateFrom, setDateFrom] = useState(startOfMonthIso());
  const [dateTo, setDateTo] = useState(todayIso());
  const [isLoading, setIsLoading] = useState(true);

  const [gstr1, setGstr1] = useState<Gstr1Report | null>(null);
  const [gstr3b, setGstr3b] = useState<Gstr3bReport | null>(null);
  const [register, setRegister] = useState<PurchaseRegisterReport | null>(null);

  const load = useCallback(async () => {
    if (!canFile) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const scope = activeBranch.branchId ? { branchId: activeBranch.branchId } : {};
    const [one, threeB, purchases] = await Promise.all([
      financeApi.gstr1({ dateFrom, dateTo, ...scope }),
      financeApi.gstr3b({ dateFrom, dateTo, ...scope }),
      financeApi.purchaseRegister({ dateFrom, dateTo }),
    ]);
    setGstr1((one as unknown as Gstr1Report) ?? null);
    setGstr3b((threeB as unknown as Gstr3bReport) ?? null);
    setRegister((purchases as unknown as PurchaseRegisterReport) ?? null);
    setIsLoading(false);
  }, [canFile, dateFrom, dateTo, activeBranch.branchId]);

  useLoadEffect(load, [load]);

  // Each table pages on its own; the CSV buttons still export every row.
  const periodKey = `${dateFrom}|${dateTo}|${activeBranch.branchId ?? ''}`;
  const b2csPage = usePagedRows(gstr1?.b2cs ?? NO_B2CS, periodKey);
  const hsnPage = usePagedRows(gstr1?.hsn ?? NO_HSN, periodKey);
  const docsPage = usePagedRows(gstr1?.documents ?? NO_DOCUMENTS, periodKey);
  const registerPage = usePagedRows(register?.rows ?? NO_REGISTER_ROWS, periodKey);

  const isFiltered = dateFrom !== startOfMonthIso() || dateTo !== todayIso();
  const resetFilters = () => {
    setDateFrom(startOfMonthIso());
    setDateTo(todayIso());
  };

  // Return summaries, worked out from the bills: no stored rows, so no Date modified.
  const b2csColumns = useMemo<ColumnDef<B2csRow>[]>(
    () => [
      {
        id: 'placeOfSupply',
        header: 'Place of supply',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row }) => row.original.placeOfSupply ?? '—',
      },
      {
        id: 'ratePercent',
        header: 'Rate',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row }) => `${row.original.ratePercent}%`,
      },
      moneyColumn<B2csRow>('taxableValue', 'Taxable', (row) => row.taxableValue),
      moneyColumn<B2csRow>('cgst', 'CGST', (row) => row.cgst),
      moneyColumn<B2csRow>('sgst', 'SGST', (row) => row.sgst),
      moneyColumn<B2csRow>('igst', 'IGST', (row) => row.igst),
    ],
    [],
  );

  const hsnColumns = useMemo<ColumnDef<HsnRow>[]>(
    () => [
      {
        id: 'hsnCode',
        header: 'HSN',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row }) => row.original.hsnCode,
      },
      {
        id: 'description',
        header: 'Description',
        meta: { className: 'text-xs text-foreground truncate max-w-48' },
        cell: ({ row }) => row.original.description ?? '—',
      },
      {
        id: 'totalQty',
        header: 'Qty',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row }) => `${count(row.original.totalQty)} ${row.original.uqc ?? ''}`.trim(),
      },
      moneyColumn<HsnRow>('taxableValue', 'Taxable', (row) => row.taxableValue),
      moneyColumn<HsnRow>('cgst', 'CGST', (row) => row.cgst),
      moneyColumn<HsnRow>('sgst', 'SGST', (row) => row.sgst),
    ],
    [],
  );

  const documentColumns = useMemo<ColumnDef<DocumentRow>[]>(
    () => [
      {
        id: 'natureOfDocument',
        header: 'Nature',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row }) => row.original.natureOfDocument,
      },
      {
        id: 'fromSerial',
        header: 'From',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row }) => row.original.fromSerial,
      },
      {
        id: 'toSerial',
        header: 'To',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row }) => row.original.toSerial,
      },
      {
        id: 'totalNumber',
        header: 'Total',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row }) => count(row.original.totalNumber),
      },
      {
        id: 'cancelled',
        header: 'Cancelled',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row }) => count(row.original.cancelled),
      },
    ],
    [],
  );

  const registerColumns = useMemo<ColumnDef<RegisterRow>[]>(
    () => [
      {
        id: 'supplierName',
        header: 'Supplier',
        meta: { className: 'text-xs text-foreground truncate max-w-40' },
        cell: ({ row }) => row.original.supplierName,
      },
      {
        id: 'supplierGstin',
        header: 'GSTIN',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row }) => row.original.supplierGstin ?? '—',
      },
      {
        id: 'invoiceNumber',
        header: 'Invoice',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row }) => row.original.invoiceNumber ?? '—',
      },
      moneyColumn<RegisterRow>('taxableValue', 'Taxable', (row) => row.taxableValue),
      moneyColumn<RegisterRow>('cgst', 'CGST', (row) => row.cgst),
      moneyColumn<RegisterRow>('sgst', 'SGST', (row) => row.sgst),
      moneyColumn<RegisterRow>('totalAmount', 'Total', (row) => row.totalAmount, 'font-bold'),
    ],
    [],
  );

  if (!canFile) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">GST filing is not part of your role</h2>
      </div>
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-success/10 border border-success/30 rounded-xl text-success-emphasis">
            <FileSpreadsheet className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">GST returns</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              {gstr1?.gstin ? `GSTIN ${gstr1.gstin}` : 'GSTIN not configured'} &bull;{' '}
              {activeBranch.name}
            </p>
          </div>
        </div>
      </div>

      {/* The period and the return being read, for every table below. */}
      <DataTableToolbar
        filters={
          <>
            <div className="flex h-9 items-center gap-1 bg-background p-1 rounded-lg border border-border w-fit text-xs">
              {TABS.map(([key, label]) => (
                <button
                  key={key}
                  onClick={() => setTab(key)}
                  className={`shrink-0 h-full px-3 rounded-md text-xs font-bold transition-all ${
                    tab === key ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <input
                type="date"
                value={dateFrom}
                onChange={(event) => setDateFrom(event.target.value)}
                aria-label="From date"
                className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
              />
              to
              <input
                type="date"
                value={dateTo}
                onChange={(event) => setDateTo(event.target.value)}
                aria-label="To date"
                className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
              />
            </div>
          </>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      {tab === 'GSTR1' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            <Stat label="Invoices" value={count(gstr1?.counts.invoices ?? 0)} />
            <Stat label="Credit notes" value={count(gstr1?.counts.creditNotes ?? 0)} />
            <Stat label="B2B lines" value={count(gstr1?.b2b.length ?? 0)} />
            <Stat label="B2C lines" value={count(gstr1?.b2cs.length ?? 0)} />
          </div>

          <Panel
            title="B2C summary (b2cs)"
            onExport={() => download(`gstr1-b2cs-${dateFrom}.csv`, toCsv(gstr1?.b2cs ?? []))}
            isEmpty={(gstr1?.b2cs.length ?? 0) === 0}
          >
            <DataTable
              columns={b2csColumns}
              data={b2csPage.pageRows}
              loading={isLoading}
              noun="rate lines"
              total={b2csPage.total}
              page={b2csPage.page}
              pageSize={b2csPage.pageSize}
              onPageChange={b2csPage.setPage}
              onPageSizeChange={b2csPage.setPageSize}
              stickyLastColumn={false}
              noBorder
              emptyState="Nothing in this period."
            />
          </Panel>

          <Panel
            title="HSN summary"
            onExport={() =>
              download(
                `gstr1-hsn-${dateFrom}.csv`,
                // The item list behind each row is for the screen, not the return.
                toCsv((gstr1?.hsn ?? []).map(hsnReturnRow)),
              )
            }
            isEmpty={(gstr1?.hsn.length ?? 0) === 0}
          >
            <DataTable
              columns={hsnColumns}
              data={hsnPage.pageRows}
              loading={isLoading}
              noun="HSN codes"
              total={hsnPage.total}
              page={hsnPage.page}
              pageSize={hsnPage.pageSize}
              onPageChange={hsnPage.setPage}
              onPageSizeChange={hsnPage.setPageSize}
              stickyLastColumn={false}
              noBorder
              emptyState="Nothing in this period."
            />
          </Panel>

          <Panel
            title="Document series"
            onExport={() => download(`gstr1-docs-${dateFrom}.csv`, toCsv(gstr1?.documents ?? []))}
            isEmpty={(gstr1?.documents.length ?? 0) === 0}
          >
            <DataTable
              columns={documentColumns}
              data={docsPage.pageRows}
              loading={isLoading}
              noun="series"
              total={docsPage.total}
              page={docsPage.page}
              pageSize={docsPage.pageSize}
              onPageChange={docsPage.setPage}
              onPageSizeChange={docsPage.setPageSize}
              stickyLastColumn={false}
              noBorder
              emptyState="Nothing in this period."
            />
          </Panel>
        </div>
      )}

      {tab === 'GSTR3B' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <BucketCard title="Outward taxable supplies" bucket={gstr3b?.outwardTaxable} />
          <div className="glass-panel p-5 rounded-2xl border border-border bg-card text-xs space-y-2">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">
              Eligible input credit
            </h3>
            {(['cgst', 'sgst', 'igst', 'cess'] as const).map((key) => (
              <div key={key} className="flex justify-between tabular-nums">
                <span className="text-muted-foreground">{key}</span>
                <span className="text-success-emphasis font-bold">
                  {money(gstr3b?.eligibleItc[key] ?? 0)}
                </span>
              </div>
            ))}
          </div>
          <div className="glass-panel p-5 rounded-2xl border border-success/40 bg-success/5 text-xs space-y-2">
            <h3 className="font-bold text-success-emphasis text-sm border-b border-border pb-2">
              Net payable in cash
            </h3>
            {(['cgst', 'sgst', 'igst', 'cess'] as const).map((key) => (
              <div key={key} className="flex justify-between tabular-nums">
                <span className="text-muted-foreground">{key}</span>
                <span className="text-foreground font-bold">
                  {money(gstr3b?.netPayable[key] ?? 0)}
                </span>
              </div>
            ))}
            <p className="text-[11px] text-success-emphasis pt-2">
              Excess credit carries forward — it is never shown as a negative payable.
            </p>
          </div>
        </div>
      )}

      {tab === 'PURCHASE' && (
        <Panel
          title="Purchase register (for GSTR-2B reconciliation)"
          onExport={() => download(`purchase-register-${dateFrom}.csv`, toCsv(register?.rows ?? []))}
          isEmpty={(register?.rows.length ?? 0) === 0}
        >
          <DataTable
            columns={registerColumns}
            data={registerPage.pageRows}
            loading={isLoading}
            noun="invoices"
            total={registerPage.total}
            page={registerPage.page}
            pageSize={registerPage.pageSize}
            onPageChange={registerPage.setPage}
            onPageSizeChange={registerPage.setPageSize}
            stickyLastColumn={false}
            noBorder
            emptyState="Nothing in this period."
            footerContent={
              register && register.rows.length > 0 ? (
                <div className="flex flex-wrap items-baseline justify-end gap-x-5 gap-y-1 text-xs tabular-nums font-black text-primary-emphasis">
                  <span>Totals</span>
                  <span>Taxable {money(register.totals.taxableValue)}</span>
                  <span>CGST {money(register.totals.cgst)}</span>
                  <span>SGST {money(register.totals.sgst)}</span>
                  <span>Total {money(register.totals.totalAmount)}</span>
                </div>
              ) : undefined
            }
          />
        </Panel>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="glass-card p-4 rounded-2xl border border-border bg-card">
      <div className="text-[11px] font-semibold text-muted-foreground">{label}</div>
      <div className="text-lg font-black text-foreground mt-1 tabular-nums">{value}</div>
    </div>
  );
}

function BucketCard({ title, bucket }: { title: string; bucket?: TaxBucket }) {
  return (
    <div className="glass-panel p-5 rounded-2xl border border-border bg-card text-xs space-y-2">
      <h3 className="font-bold text-foreground text-sm border-b border-border pb-2">{title}</h3>
      <div className="flex justify-between tabular-nums">
        <span className="text-muted-foreground">Taxable value</span>
        <span className="text-primary-emphasis font-bold">{money(bucket?.taxableValue ?? 0)}</span>
      </div>
      {(['cgst', 'sgst', 'igst', 'cess'] as const).map((key) => (
        <div key={key} className="flex justify-between tabular-nums">
          <span className="text-muted-foreground">{key}</span>
          <span className="text-foreground font-bold">{money(bucket?.[key] ?? 0)}</span>
        </div>
      ))}
    </div>
  );
}

function Panel({
  title,
  onExport,
  isEmpty,
  children,
}: {
  title: string;
  onExport: () => void;
  isEmpty: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="glass-panel p-4 rounded-2xl border border-border bg-card space-y-2">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <h3 className="font-bold text-foreground text-sm">{title}</h3>
        <button
          onClick={onExport}
          disabled={isEmpty}
          className={smallButtonClass.secondary}
        >
          <Download className="h-3.5 w-3.5" /> CSV
        </button>
      </div>
      {children}
    </div>
  );
}
