'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowUpFromLine } from 'lucide-react';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, formatDate, money, startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { accountsApi, type Gstr1, type Gstr1B2csRow, type Gstr1CdnRow } from '@/lib/api/accountsApi';
import { sortRows } from '@/lib/accountsBooks';
import {
  outwardInvoices,
  rateWiseOutward,
  sumHeads,
  totalTax,
  type OutwardInvoiceRow,
  type RateWiseRow,
} from '@/lib/accountsGst';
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
import { TotalsFooter, headColumns, headTotals, moneyColumn, useGstTableSort } from '../_parts';

type Tab = 'rates' | 'b2b' | 'b2c' | 'notes';

type InvoiceColumn = 'invoiceDate' | 'invoiceNumber' | 'buyerName' | 'taxableValue' | 'invoiceValue';
const INVOICE_DIRECTIONS = {
  invoiceDate: 'DESC',
  invoiceNumber: 'ASC',
  buyerName: 'ASC',
  taxableValue: 'DESC',
  invoiceValue: 'DESC',
} as const;

const NO_NOTES: Gstr1CdnRow[] = [];
const NO_B2CS: Gstr1['b2cs'] = [];

/**
 * Output GST: tax charged on sales, as GSTR-1 states it.
 *
 * Built from the bills the counter raised (`returns/gstr1`), for the branch
 * the app is working in. The rate-wise table is what output tax is paid from:
 * B2B and B2C together, less credit notes at the rate each one reversed.
 */
export default function OutputGstPage() {
  const { activeBranch, currentUser, hasAccess } = useRBAC();
  // pharmacy.controller.ts L2199: returns/gstr1 accepts accounting:read,
  // inventory:stock or nav.pharmacy.gst-returns:read. CAN_EXPORT_TAX_REPORTS
  // is the GST returns screen's key and holds two of them.
  const canView = hasAccess('CAN_EXPORT_TAX_REPORTS');

  const [tab, setTab] = useState<Tab>('rates');
  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());
  const [gstr1, setGstr1] = useState<Gstr1 | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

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
      setError(errorText(failure, 'GSTR-1 could not be built for this period.'));
    } finally {
      setIsLoading(false);
    }
  }, [canView, from, to, activeBranch.branchId]);

  useLoadEffect(load, [load]);

  const periodKey = `${from}|${to}|${activeBranch.branchId ?? ''}`;
  const rateWise = useMemo(() => rateWiseOutward(gstr1), [gstr1]);
  const invoices = useMemo(() => outwardInvoices(gstr1), [gstr1]);
  const notes = useMemo(() => [...(gstr1?.cdnr ?? NO_NOTES), ...(gstr1?.cdnur ?? NO_NOTES)], [gstr1]);

  const { sort, onSort } = useGstTableSort<InvoiceColumn>('gst.output.invoices', { column: 'invoiceDate', direction: 'DESC' }, INVOICE_DIRECTIONS);
  const sortedInvoices = useMemo(
    () => sortRows<OutwardInvoiceRow>(invoices, (row) => row[sort.column], sort.direction),
    [invoices, sort],
  );
  const invoicePage = usePagedRows(sortedInvoices, `${periodKey}|${sort.column}|${sort.direction}`);
  const b2cPage = usePagedRows(gstr1?.b2cs ?? NO_B2CS, periodKey);
  const notesPage = usePagedRows(notes, periodKey);

  const isFiltered = from !== startOfMonthIso() || to !== todayIso();
  const resetFilters = () => {
    setFrom(startOfMonthIso());
    setTo(todayIso());
  };

  // GSTR-1 lines worked out from the bills: no stored rows, so no Date modified.
  const rateColumns = useMemo<ColumnDef<RateWiseRow>[]>(
    () => [
      {
        id: 'ratePercent',
        header: 'Rate',
        meta: { className: 'text-xs tabular-nums font-bold text-primary-emphasis' },
        cell: ({ row: { original: row } }) => `${row.ratePercent}%`,
      },
      moneyColumn<RateWiseRow>('outwardTaxable', 'Outward taxable', (row) => row.outward.taxableValue),
      {
        id: 'notesTaxable',
        header: 'Less notes',
        meta: { align: 'right', className: 'text-xs tabular-nums text-success-emphasis' },
        cell: ({ row: { original: row } }) => (row.notes.taxableValue ? money(row.notes.taxableValue) : '—'),
      },
      ...headColumns<RateWiseRow>((row) => row.net, 'net.'),
    ],
    [],
  );

  const invoiceColumns = useMemo<ColumnDef<OutwardInvoiceRow>[]>(
    () => [
      {
        id: 'invoiceNumber',
        header: 'Invoice',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums font-bold text-primary-emphasis' },
        cell: ({ row: { original: row } }) => row.invoiceNumber,
      },
      {
        id: 'invoiceDate',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => formatDate(row.invoiceDate),
      },
      {
        id: 'buyerName',
        header: 'Buyer',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-bold">{row.buyerName ?? '—'}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{row.buyerGstin}</div>
          </>
        ),
      },
      {
        id: 'placeOfSupply',
        header: 'POS',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.placeOfSupply ?? '—',
      },
      {
        id: 'rates',
        header: 'Rates',
        meta: { className: 'text-xs tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.rates,
      },
      moneyColumn<OutwardInvoiceRow>('taxableValue', 'Taxable', (row) => row.taxableValue, { sortable: true }),
      moneyColumn<OutwardInvoiceRow>('cgst', 'CGST', (row) => row.cgst),
      moneyColumn<OutwardInvoiceRow>('sgst', 'SGST', (row) => row.sgst),
      moneyColumn<OutwardInvoiceRow>('igst', 'IGST', (row) => row.igst),
      moneyColumn<OutwardInvoiceRow>('invoiceValue', 'Invoice value', (row) => row.invoiceValue, {
        sortable: true,
        className: 'font-bold',
      }),
    ],
    [],
  );

  const b2cColumns = useMemo<ColumnDef<Gstr1B2csRow>[]>(
    () => [
      {
        id: 'supplyType',
        header: 'Supply',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (row.supplyType === 'INTER' ? 'Inter-state' : 'Intra-state'),
      },
      {
        id: 'placeOfSupply',
        header: 'Place of supply',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.placeOfSupply ?? '—',
      },
      {
        id: 'ratePercent',
        header: 'Rate',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: row } }) => `${row.ratePercent}%`,
      },
      ...headColumns<Gstr1B2csRow>((row) => row),
    ],
    [],
  );

  const noteColumns = useMemo<ColumnDef<Gstr1CdnRow>[]>(
    () => [
      {
        id: 'noteNumber',
        header: 'Note',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: note } }) => (
          <>
            <div className="font-bold text-primary-emphasis tabular-nums">{note.noteNumber}</div>
            <div className="text-[11px] text-muted-foreground">
              {note.noteType === 'C' ? 'Credit note' : 'Debit note'} &bull; {note.buyerGstin ? 'Registered' : 'Unregistered'}
            </div>
          </>
        ),
      },
      {
        id: 'noteDate',
        header: 'Date',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: note } }) => formatDate(note.noteDate),
      },
      {
        id: 'buyerName',
        header: 'Buyer',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: note } }) => note.buyerName ?? '—',
      },
      {
        id: 'originalInvoice',
        header: 'Against invoice',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: note } }) => (
          <>
            {note.originalInvoiceNumber ?? '—'}
            {note.originalInvoiceDate && (
              <div className="text-[11px] text-muted-foreground">{formatDate(note.originalInvoiceDate)}</div>
            )}
          </>
        ),
      },
      ...headColumns<Gstr1CdnRow>((note) => sumHeads(note.items)),
      moneyColumn<Gstr1CdnRow>('noteValue', 'Note value', (note) => note.noteValue, { className: 'font-bold' }),
    ],
    [],
  );

  if (!canView) {
    return (
      <DeniedCard
        title="Output GST is not part of your role"
        help={permissionHelp('read GST returns', currentUser?.role, ['tenant:pharmacy.accounting:read'])}
      />
    );
  }

  const net = rateWise.totals.net;

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={ArrowUpFromLine}
        tone="warning"
        title="Output GST"
        subtitle={
          <>
            {gstr1?.gstin ? `GSTIN ${gstr1.gstin}` : 'GSTIN not configured'} &bull; {activeBranch.name}
          </>
        }
      />

      {/* The period, for every tab below. */}
      <DataTableToolbar
        filters={
          <>
            <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
            {gstr1 && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {count(gstr1.counts.invoices)} invoices &bull; {count(gstr1.counts.creditNotes)} credit notes
              </span>
            )}
          </>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
        <StatTile label="Taxable outward (net)" value={gstr1 ? money(net.taxableValue) : '—'} />
        <StatTile label="CGST" value={gstr1 ? money(net.cgst) : '—'} tone="text-warning-emphasis" />
        <StatTile label="SGST" value={gstr1 ? money(net.sgst) : '—'} tone="text-warning-emphasis" />
        <StatTile label="IGST" value={gstr1 ? money(net.igst) : '—'} tone="text-warning-emphasis" />
        <StatTile
          label="Reversed by notes"
          value={gstr1 ? money(totalTax(rateWise.totals.notes)) : '—'}
          tone="text-success-emphasis"
          hint={gstr1 ? `${count(notes.length)} notes` : undefined}
        />
        <StatTile
          label="Output tax (net)"
          value={gstr1 ? money(totalTax(net)) : '—'}
          tone="text-primary-emphasis"
          hint="Before input credit"
        />
      </div>

      <TabBar<Tab>
        tabs={[
          ['rates', 'Rate-wise summary'],
          ['b2b', `B2B invoices (${invoices.length})`],
          ['b2c', 'B2C summary'],
          ['notes', `Credit / debit notes (${notes.length})`],
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'rates' && (
        <Panel
          title="Outward supplies by GST rate"
          hint="B2B invoices and the B2C summary together; notes are taken off at the rate each one reversed."
          csv={{
            name: `output-gst-by-rate-${from}-${to}.csv`,
            rows: rateWise.rows.map((row) => ({
              rate: row.ratePercent,
              outwardTaxable: row.outward.taxableValue,
              outwardTax: totalTax(row.outward),
              notesTaxable: row.notes.taxableValue,
              notesTax: totalTax(row.notes),
              netTaxable: row.net.taxableValue,
              netCgst: row.net.cgst,
              netSgst: row.net.sgst,
              netIgst: row.net.igst,
              netCess: row.net.cess,
              netTax: totalTax(row.net),
            })),
          }}
          flush
        >
          <DataTable
            columns={rateColumns}
            data={rateWise.rows}
            getRowId={(row) => String(row.ratePercent)}
            loading={isLoading}
            loadingText="Building GSTR-1…"
            noun="rates"
            stickyLastColumn={false}
            noBorder
            emptyState="No outward supply in this period."
            footerContent={
              rateWise.rows.length > 0 ? (
                <TotalsFooter
                  items={[
                    ['Outward taxable', money(rateWise.totals.outward.taxableValue)],
                    ['Less notes', money(rateWise.totals.notes.taxableValue)],
                    ...headTotals(net),
                  ]}
                />
              ) : undefined
            }
          />
        </Panel>
      )}

      {tab === 'b2b' && (
        <Panel
          title="B2B invoices — sales to registered buyers"
          csv={{
            name: `output-b2b-${from}-${to}.csv`,
            rows: sortedInvoices.map((row) => ({
              buyerGstin: row.buyerGstin,
              buyer: row.buyerName ?? '',
              invoice: row.invoiceNumber,
              date: row.invoiceDate,
              placeOfSupply: row.placeOfSupply ?? '',
              rates: row.rates,
              taxable: row.taxableValue,
              cgst: row.cgst,
              sgst: row.sgst,
              igst: row.igst,
              cess: row.cess,
              invoiceValue: row.invoiceValue,
            })),
          }}
          flush
        >
          <DataTable
            columns={invoiceColumns}
            data={invoicePage.pageRows}
            getRowId={(row) => row.key}
            loading={isLoading}
            noun="invoices"
            total={invoicePage.total}
            page={invoicePage.page}
            pageSize={invoicePage.pageSize}
            onPageChange={invoicePage.setPage}
            onPageSizeChange={invoicePage.setPageSize}
            sort={sort}
            onSort={(column) => onSort(column as InvoiceColumn)}
            stickyLastColumn={false}
            noBorder
            emptyState="No sales to GST-registered buyers in this period."
            footerContent={
              invoices.length > 0 ? (
                <TotalsFooter
                  items={[
                    ['Taxable', money(sumHeads(invoices).taxableValue)],
                    ['CGST', money(sumHeads(invoices).cgst)],
                    ['SGST', money(sumHeads(invoices).sgst)],
                    ['IGST', money(sumHeads(invoices).igst)],
                    ['Invoice value', money(invoices.reduce((sum, row) => sum + row.invoiceValue, 0))],
                  ]}
                />
              ) : undefined
            }
          />
        </Panel>
      )}

      {tab === 'b2c' && (
        <Panel
          title="B2C summary — sales to unregistered buyers"
          hint="GSTR-1 states counter sales as one row per place of supply and rate, not per bill."
          csv={{ name: `output-b2cs-${from}-${to}.csv`, rows: gstr1?.b2cs ?? [] }}
          flush
        >
          <DataTable
            columns={b2cColumns}
            data={b2cPage.pageRows}
            loading={isLoading}
            noun="rate lines"
            total={b2cPage.total}
            page={b2cPage.page}
            pageSize={b2cPage.pageSize}
            onPageChange={b2cPage.setPage}
            onPageSizeChange={b2cPage.setPageSize}
            stickyLastColumn={false}
            noBorder
            emptyState="No B2C sales in this period."
            footerContent={
              gstr1 && gstr1.b2cs.length > 0 ? <TotalsFooter items={headTotals(sumHeads(gstr1.b2cs))} /> : undefined
            }
          />
        </Panel>
      )}

      {tab === 'notes' && (
        <Panel
          title="Credit and debit notes (CDNR / CDNUR)"
          hint="A credit note reduces output tax at the rate the original bill charged; a debit note adds to it."
          csv={{
            name: `output-notes-${from}-${to}.csv`,
            rows: notes.map((note) => ({
              note: note.noteNumber,
              type: note.noteType === 'C' ? 'Credit' : 'Debit',
              date: note.noteDate,
              buyer: note.buyerName ?? '',
              buyerGstin: note.buyerGstin ?? '',
              originalInvoice: note.originalInvoiceNumber ?? '',
              value: note.noteValue,
              ...sumHeads(note.items),
            })),
          }}
          flush
        >
          <DataTable
            columns={noteColumns}
            data={notesPage.pageRows}
            getRowId={(note) => note.noteNumber}
            loading={isLoading}
            noun="notes"
            total={notesPage.total}
            page={notesPage.page}
            pageSize={notesPage.pageSize}
            onPageChange={notesPage.setPage}
            onPageSizeChange={notesPage.setPageSize}
            stickyLastColumn={false}
            noBorder
            emptyState="No credit or debit notes in this period."
          />
        </Panel>
      )}
    </div>
  );
}
