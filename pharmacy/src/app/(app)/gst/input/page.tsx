'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowDownToLine, Info } from 'lucide-react';
import { Notice } from '@/components/ui/form';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { useRBAC } from '@/lib/rbacStore';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, formatDate, money, startOfMonthIso, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import {
  accountsApi,
  type DutiesAndTaxes,
  type LedgerBalanceRow,
  type PurchaseRegister,
  type PurchaseRegisterRow,
} from '@/lib/api/accountsApi';
import { sortRows } from '@/lib/accountsBooks';
import { dutiesSide, inputBySupplier, totalTax, type SupplierInputRow } from '@/lib/accountsGst';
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
import { signed } from '@/components/accounts/MoneyBook';
import { TotalsFooter, moneyColumn, useGstTableSort } from '../_parts';

type Tab = 'register' | 'supplier' | 'ledgers';

type RegisterColumn = 'supplierName' | 'invoiceDate' | 'invoiceNumber' | 'taxableValue' | 'tax' | 'totalAmount';
const REGISTER_DIRECTIONS = {
  supplierName: 'ASC',
  invoiceDate: 'DESC',
  invoiceNumber: 'ASC',
  taxableValue: 'DESC',
  tax: 'DESC',
  totalAmount: 'DESC',
} as const;

type SupplierColumn = 'supplierName' | 'invoiceCount' | 'taxableValue' | 'tax';
const SUPPLIER_DIRECTIONS = { supplierName: 'ASC', invoiceCount: 'DESC', taxableValue: 'DESC', tax: 'DESC' } as const;

/**
 * Input GST: the tax paid on purchases, claimable as credit.
 *
 * Two sources, deliberately side by side. The purchase register is built from
 * the supplier invoices themselves, in the order GSTR-2B arrives, and is what
 * input credit is reconciled against. The Duties & Taxes ledgers are what the
 * books say - and they move only when a voucher posts to them.
 */
export default function InputGstPage() {
  const { currentUser, hasAccess } = useRBAC();
  // pharmacy.controller.ts L2256: returns/purchase-register accepts
  // accounting:read, pharmacy.inventory:purchase or nav.pharmacy.gst-returns:read.
  // CAN_EXPORT_TAX_REPORTS (the menu's key) holds two of those, so it always
  // passes; the purchase grant is let in too.
  const canView = hasAccess('CAN_EXPORT_TAX_REPORTS') || hasAccess('CAN_EDIT_PURCHASE_PTR');
  // pharmacy-accounting.controller.ts L423: books/duties-and-taxes is
  // accounting:read only.
  const canLedgers = hasAccess('CAN_VIEW_ACCOUNTING');

  const [tab, setTab] = useState<Tab>('register');
  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());

  const [register, setRegister] = useState<PurchaseRegister | null>(null);
  const [duties, setDuties] = useState<DutiesAndTaxes | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [dutiesError, setDutiesError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    if (!canView || !from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setRegisterError(null);
    setDutiesError(null);
    const [registerResult, dutiesResult] = await Promise.allSettled([
      accountsApi.purchaseRegister({ dateFrom: from, dateTo: to }),
      canLedgers ? accountsApi.dutiesAndTaxes({ from, to }) : Promise.resolve(null),
    ]);
    if (registerResult.status === 'fulfilled') setRegister(registerResult.value);
    else {
      setRegister(null);
      setRegisterError(errorText(registerResult.reason, 'The purchase register could not be built.'));
    }
    if (dutiesResult.status === 'fulfilled') setDuties(dutiesResult.value);
    else {
      setDuties(null);
      setDutiesError(errorText(dutiesResult.reason, 'The Duties & Taxes ledgers could not be read.'));
    }
    setIsLoading(false);
  }, [canView, canLedgers, from, to]);

  useLoadEffect(load, [load]);

  const rows = useMemo(() => register?.rows ?? [], [register]);
  const totals = register?.totals ?? null;
  const itc = register?.itcTotals ?? null;
  const inputTax = totals ? totalTax(totals) : 0;
  const claimableTax = itc ? totalTax(itc) : 0;
  const notClaimable = Math.max(0, Math.round((inputTax - claimableTax) * 100) / 100);
  const unbilled = register?.unbilledReceipts ?? null;

  const { sort, onSort } = useGstTableSort<RegisterColumn>('gst.input.register', { column: 'supplierName', direction: 'ASC' }, REGISTER_DIRECTIONS);
  const sortedRows = useMemo(
    () =>
      sort.column === 'supplierName' && sort.direction === 'ASC'
        ? rows // The API's own order: GSTIN, then invoice - the order 2B arrives in.
        : sortRows<PurchaseRegisterRow>(
            rows,
            (row) => (sort.column === 'tax' ? totalTax(row) : row[sort.column]),
            sort.direction,
          ),
    [rows, sort],
  );
  const registerPage = usePagedRows(sortedRows, `${from}|${to}|${sort.column}|${sort.direction}`);

  const suppliers = useMemo(() => inputBySupplier(rows), [rows]);
  const supplierSort = useGstTableSort<SupplierColumn>('gst.input.suppliers', { column: 'tax', direction: 'DESC' }, SUPPLIER_DIRECTIONS);
  const sortedSuppliers = useMemo(
    () =>
      sortRows<SupplierInputRow>(
        suppliers,
        (row) => (supplierSort.sort.column === 'tax' ? totalTax(row) : row[supplierSort.sort.column]),
        supplierSort.sort.direction,
      ),
    [suppliers, supplierSort.sort],
  );
  const supplierPage = usePagedRows(sortedSuppliers, `${from}|${to}|${supplierSort.sort.column}|${supplierSort.sort.direction}`);

  const inputLedgers = dutiesSide(duties, 'input');

  const isFiltered = from !== startOfMonthIso() || to !== todayIso();
  const resetFilters = () => {
    setFrom(startOfMonthIso());
    setTo(todayIso());
  };

  // Register lines read off the supplier bills and totals worked out from
  // them: report rows, not stored records, so no Date modified.
  const registerColumns = useMemo<ColumnDef<PurchaseRegisterRow>[]>(
    () => [
      {
        id: 'supplierName',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'text-xs font-bold text-foreground max-w-48 truncate' },
        cell: ({ row: { original: row } }) => <span title={row.supplierName}>{row.supplierName}</span>,
      },
      {
        id: 'supplierGstin',
        header: 'GSTIN',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) =>
          row.supplierGstin ?? <span className="text-warning-emphasis">Unregistered</span>,
      },
      {
        id: 'invoiceNumber',
        header: 'Invoice',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => row.invoiceNumber ?? '—',
      },
      {
        id: 'invoiceDate',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => formatDate(row.invoiceDate),
      },
      moneyColumn<PurchaseRegisterRow>('taxableValue', 'Taxable', (row) => row.taxableValue, { sortable: true }),
      moneyColumn<PurchaseRegisterRow>('cgst', 'CGST', (row) => row.cgst),
      moneyColumn<PurchaseRegisterRow>('sgst', 'SGST', (row) => row.sgst),
      moneyColumn<PurchaseRegisterRow>('igst', 'IGST', (row) => row.igst),
      {
        id: 'tax',
        header: 'Tax',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) =>
          row.itcEligible ? (
            <span className="text-success-emphasis">{money(totalTax(row))}</span>
          ) : (
            <span className="text-warning-emphasis" title={row.itcIneligibleReason ?? undefined}>
              {money(totalTax(row))}
              <span className="block text-[10px] font-bold">Not claimable</span>
            </span>
          ),
      },
      moneyColumn<PurchaseRegisterRow>('totalAmount', 'Invoice value', (row) => row.totalAmount, {
        sortable: true,
        className: 'font-bold',
      }),
    ],
    [],
  );

  const supplierColumns = useMemo<ColumnDef<SupplierInputRow>[]>(
    () => [
      {
        id: 'supplierName',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'text-xs font-bold text-foreground' },
        cell: ({ row: { original: row } }) => row.supplierName,
      },
      {
        id: 'supplierGstin',
        header: 'GSTIN',
        meta: { className: 'text-xs tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) =>
          row.supplierGstin ?? <span className="text-warning-emphasis">Unregistered</span>,
      },
      {
        id: 'invoiceCount',
        header: 'Invoices',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => count(row.invoiceCount),
      },
      moneyColumn<SupplierInputRow>('taxableValue', 'Taxable', (row) => row.taxableValue, { sortable: true }),
      moneyColumn<SupplierInputRow>('cgst', 'CGST', (row) => row.cgst),
      moneyColumn<SupplierInputRow>('sgst', 'SGST', (row) => row.sgst),
      moneyColumn<SupplierInputRow>('igst', 'IGST', (row) => row.igst),
      moneyColumn<SupplierInputRow>('tax', 'Input tax', (row) => totalTax(row), {
        sortable: true,
        className: 'font-bold text-success-emphasis',
      }),
    ],
    [],
  );

  // Ledger balances for the period: worked out, not stored rows.
  const ledgerColumns = useMemo<ColumnDef<LedgerBalanceRow>[]>(
    () => [
      {
        id: 'name',
        header: 'Ledger',
        meta: { className: 'text-xs font-bold text-foreground' },
        cell: ({ row: { original: row } }) => row.name,
      },
      {
        id: 'opening',
        header: 'Opening',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => signed(row.openingDebit - row.openingCredit),
      },
      moneyColumn<LedgerBalanceRow>('periodDebit', 'Debit in period', (row) => row.periodDebit),
      moneyColumn<LedgerBalanceRow>('periodCredit', 'Credit in period', (row) => row.periodCredit),
      {
        id: 'closing',
        header: 'Closing',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-foreground' },
        cell: ({ row: { original: row } }) => signed(row.closingNetDebit),
      },
    ],
    [],
  );

  if (!canView) {
    return (
      <DeniedCard
        title="Input GST is not part of your role"
        help={permissionHelp('read the purchase register', currentUser?.role, [
          'tenant:pharmacy.accounting:read',
          'tenant:pharmacy.inventory:purchase',
        ])}
      />
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={ArrowDownToLine}
        tone="success"
        title="Input GST"
        subtitle="Tax paid on purchases, from the supplier invoices - clinic-wide, in the order GSTR-2B arrives."
      />

      {/* The period, for every tab below. */}
      <DataTableToolbar
        filters={
          <>
            <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
            {register && (
              <span className="text-xs tabular-nums text-muted-foreground">
                {count(rows.length)} invoices &bull; {count(suppliers.length)} suppliers
              </span>
            )}
          </>
        }
        isFiltered={isFiltered}
        onReset={resetFilters}
        onRefresh={() => void load()}
        isRefreshing={isLoading}
      />

      {registerError && <LoadError message={registerError} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
        <StatTile label="Taxable purchases" value={totals ? money(totals.taxableValue) : '—'} />
        <StatTile label="Claimable CGST" value={itc ? money(itc.cgst) : '—'} tone="text-success-emphasis" />
        <StatTile label="Claimable SGST" value={itc ? money(itc.sgst) : '—'} tone="text-success-emphasis" />
        <StatTile label="Claimable IGST" value={itc ? money(itc.igst) : '—'} tone="text-success-emphasis" />
        <StatTile label="Claimable cess" value={itc ? money(itc.cess) : '—'} />
        <StatTile
          label="Claimable input tax"
          value={itc ? money(claimableTax) : '—'}
          tone="text-primary-emphasis"
          hint={
            totals
              ? notClaimable > 0
                ? `${money(notClaimable)} more on these bills is not claimable`
                : `on ${money(totals.totalAmount)} invoiced`
              : undefined
          }
        />
      </div>

      {unbilled && unbilled.count > 0 && (
        <Notice tone="warning" icon={Info}>
          {count(unbilled.count)} {unbilled.count === 1 ? 'delivery has' : 'deliveries have'} no supplier bill yet
          ({money(unbilled.totalValue)} of goods). Their tax is not in this register: input credit is claimed on the
          supplier&apos;s invoice, so record the bill under{' '}
          <a href="/purchase/invoices" className="font-bold underline">
            Purchase invoices
          </a>{' '}
          and it will appear here.
        </Notice>
      )}

      <TabBar<Tab>
        tabs={[
          ['register', 'Purchase register'],
          ['supplier', 'By supplier'],
          ['ledgers', 'Input tax ledgers'],
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'register' && (
        <Panel
          title="Purchase register"
          hint="Every supplier bill dated in the period, as entered from the paper. Compare line by line with GSTR-2B."
          csv={{ name: `purchase-register-${from}-${to}.csv`, rows }}
          flush
        >
          <DataTable
            columns={registerColumns}
            data={registerPage.pageRows}
            loading={isLoading}
            loadingText="Building the register…"
            noun="invoices"
            total={registerPage.total}
            page={registerPage.page}
            pageSize={registerPage.pageSize}
            onPageChange={registerPage.setPage}
            onPageSizeChange={registerPage.setPageSize}
            sort={sort}
            onSort={(column) => onSort(column as RegisterColumn)}
            stickyLastColumn={false}
            noBorder
            emptyState="No supplier bills dated in this period."
            footerContent={
              totals && rows.length > 0 ? (
                <TotalsFooter
                  items={[
                    ['Taxable', money(totals.taxableValue)],
                    ['CGST', money(totals.cgst)],
                    ['SGST', money(totals.sgst)],
                    ['IGST', money(totals.igst)],
                    ['Tax', money(inputTax)],
                    ['Invoice value', money(totals.totalAmount)],
                  ]}
                />
              ) : undefined
            }
          />
        </Panel>
      )}

      {tab === 'supplier' && (
        <Panel
          title="Input tax by supplier"
          hint="One row per GSTIN. Tax from an unregistered supplier is not claimable - chase them for a GSTIN."
          csv={{ name: `input-gst-by-supplier-${from}-${to}.csv`, rows: sortedSuppliers.map((row) => ({
              supplier: row.supplierName,
              gstin: row.supplierGstin ?? '',
              invoices: row.invoiceCount,
              taxable: row.taxableValue,
              cgst: row.cgst,
              sgst: row.sgst,
              igst: row.igst,
              cess: row.cess,
              inputTax: totalTax(row),
            })) }}
          flush
        >
          <DataTable
            columns={supplierColumns}
            data={supplierPage.pageRows}
            getRowId={(row) => row.key}
            loading={isLoading}
            noun="suppliers"
            total={supplierPage.total}
            page={supplierPage.page}
            pageSize={supplierPage.pageSize}
            onPageChange={supplierPage.setPage}
            onPageSizeChange={supplierPage.setPageSize}
            sort={supplierSort.sort}
            onSort={(column) => supplierSort.onSort(column as SupplierColumn)}
            stickyLastColumn={false}
            noBorder
            emptyState="No purchase invoices in this period."
          />
        </Panel>
      )}

      {tab === 'ledgers' &&
        (!canLedgers ? (
          <PermissionNote>
            {permissionHelp('read the Duties & Taxes ledgers', currentUser?.role, ['tenant:pharmacy.accounting:read'])}
          </PermissionNote>
        ) : (
          <div className="space-y-4">
            {dutiesError && <LoadError message={dutiesError} onRetry={() => void load()} />}
            <div className="grid grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              <StatTile label="Input credit in the books" value={duties ? money(duties.inputCredit) : '—'} tone="text-success-emphasis" />
              <StatTile label="Output tax in the books" value={duties ? money(duties.outputTax) : '—'} tone="text-warning-emphasis" />
              <StatTile
                label={duties && duties.netPayable < 0 ? 'Credit carried forward' : 'Net payable'}
                value={duties ? money(Math.abs(duties.netPayable)) : '—'}
                tone={duties && duties.netPayable < 0 ? 'text-success-emphasis' : 'text-danger-emphasis'}
              />
            </div>
            <Notice tone="muted" icon={Info}>
              These are the input tax ledgers under Duties &amp; Taxes. They move only when a voucher
              posts to them; supplier bills do not post vouchers yet, so the register above is the
              figure to file from until they do.
            </Notice>
            <Panel title="Input tax ledgers" flush>
              <DataTable
                columns={ledgerColumns}
                data={inputLedgers.rows}
                getRowId={(row) => row.ledgerAccountId}
                loading={isLoading}
                noun="ledgers"
                stickyLastColumn={false}
                noBorder
                emptyState="No input tax ledger in the chart of accounts."
                footerContent={
                  inputLedgers.rows.length > 0 ? (
                    <TotalsFooter
                      items={[
                        ['Debit in period', money(inputLedgers.periodDebit)],
                        ['Credit in period', money(inputLedgers.periodCredit)],
                        ['Closing', signed(inputLedgers.closingNetDebit)],
                      ]}
                    />
                  ) : undefined
                }
              />
            </Panel>
          </div>
        ))}
    </div>
  );
}
