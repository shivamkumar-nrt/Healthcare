'use client';

import React, { useCallback, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowLeft, Building2, IndianRupee, Plus } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { purchaseApi, type Supplier } from '@/lib/pharmacyApi';
import { purchaseDocsApi, type SupplierBill } from '@/lib/api/purchaseApi';
import { accountsApi, type SupplierStatement, type SupplierStatementRow } from '@/lib/api/accountsApi';
import { financialYearStartIso } from '@/lib/accountsPayables';
import { count, formatDate, money, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import { PermissionNote } from '@/components/PermissionNote';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { Notice, Toggle, buttonClass } from '@/components/ui/form';
import { TabBar } from '@/components/accounts/AccountsParts';
import { KpiTile, PageHeader, RowAction, StatusBadge, errorText } from '../../purchase/orders/purchaseParts';
import { ListError, ToolbarDateRange } from '../../purchase/_listParts';
import { BillForm } from '../../purchase/invoices/BillForm';
import { PayForm } from '../../purchase/invoices/PayForm';

type Tab = 'bills' | 'statement' | 'details';
const TABS: ReadonlyArray<readonly [Tab, string]> = [
  ['bills', 'Bills'],
  ['statement', 'Statement'],
  ['details', 'Details'],
];

const isOpen = (bill: SupplierBill) => bill.outstandingAmount > 0 && bill.status !== 'Cancelled';

/**
 * One supplier's whole account in one place: what was billed, what was paid,
 * what is still owed and when it falls due, and the running statement.
 *
 * Paying works two ways. Bill-wise: tick the bills (or a row's ₹) and pay
 * them. Supplier-wise: "Pay supplier" takes one amount against every open bill
 * and settles them oldest due first, each up to what it owes; a bill paid in
 * full turns Paid, a part-paid one Partially Paid, and anything beyond the
 * bills stays with the supplier on account.
 */
export default function SupplierAccountPage() {
  const { id } = useParams<{ id: string }>();
  const { currentUser, hasAccess } = useRBAC();
  const canPurchase = hasAccess('CAN_EDIT_PURCHASE_PTR');
  const canBooks = hasAccess('CAN_VIEW_ACCOUNTING');
  const canRead = canPurchase || canBooks;
  const today = todayIso();

  const [tab, setTab] = useState<Tab>('bills');
  const [supplier, setSupplier] = useState<Supplier | null>(null);
  const [bills, setBills] = useState<SupplierBill[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openOnly, setOpenOnly] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [paying, setPaying] = useState<SupplierBill[] | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const [range, setRange] = useState(() => ({ dateFrom: financialYearStartIso(today), dateTo: today }));
  const [statement, setStatement] = useState<SupplierStatement | null>(null);
  const [statementError, setStatementError] = useState<string | null>(null);
  const [isStatementLoading, setIsStatementLoading] = useState(false);

  const load = useCallback(async () => {
    if (!canRead || !id) return;
    setIsLoading(true);
    setError(null);
    try {
      const [found, rows] = await Promise.all([
        purchaseApi.getSupplier(id),
        purchaseDocsApi.listSupplierBills({ supplierId: id }),
      ]);
      setSupplier(found);
      setBills(rows);
      setSelected(new Set());
    } catch (caught) {
      setError(errorText(caught, 'The supplier could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [canRead, id]);
  useLoadEffect(load, [load]);

  const loadStatement = useCallback(async () => {
    if (!canRead || !id || tab !== 'statement' || !range.dateFrom || !range.dateTo) return;
    setIsStatementLoading(true);
    setStatementError(null);
    try {
      setStatement(await accountsApi.supplierStatement(id, range));
    } catch (caught) {
      setStatementError(errorText(caught, 'The statement could not be loaded.'));
    } finally {
      setIsStatementLoading(false);
    }
  }, [canRead, id, range, tab]);
  useLoadEffect(loadStatement, [loadStatement]);

  const reload = async () => {
    await load();
    if (tab === 'statement') await loadStatement();
  };

  // The account in figures, from every bill on file.
  const figures = useMemo(() => {
    const live = bills.filter((bill) => bill.status !== 'Cancelled');
    const open = live.filter(isOpen);
    const overdue = open.filter((bill) => bill.dueDate && bill.dueDate < today);
    const nextDue = open
      .filter((bill) => bill.dueDate && bill.dueDate >= today)
      .sort((a, b) => (a.dueDate as string).localeCompare(b.dueDate as string))[0];
    const sum = (rows: SupplierBill[], pick: (bill: SupplierBill) => number) =>
      rows.reduce((total, bill) => total + pick(bill), 0);
    return {
      billed: sum(live, (bill) => bill.totalAmount),
      billCount: live.length,
      paid: sum(live, (bill) => bill.paidAmount),
      outstanding: sum(open, (bill) => bill.outstandingAmount),
      openCount: open.length,
      overdue: sum(overdue, (bill) => bill.outstandingAmount),
      overdueCount: overdue.length,
      nextDue,
      open,
    };
  }, [bills, today]);

  const shownBills = useMemo(() => (openOnly ? bills.filter(isOpen) : bills), [bills, openOnly]);
  const paged = usePagedRows(shownBills, `${id}|${openOnly}`);
  const pickedBills = useMemo(() => bills.filter((bill) => selected.has(bill.id)), [bills, selected]);

  const toggle = useCallback(
    (bill: SupplierBill) =>
      setSelected((current) => {
        const next = new Set(current);
        if (next.has(bill.id)) next.delete(bill.id);
        else next.add(bill.id);
        return next;
      }),
    [],
  );

  const billColumns = useMemo<ColumnDef<SupplierBill>[]>(() => {
    const columns: ColumnDef<SupplierBill>[] = [
      {
        id: 'pick',
        header: () => <span className="sr-only">Pick for payment</span>,
        meta: { className: 'w-8', headerClassName: 'w-8' },
        cell: ({ row: { original: bill } }) => (
          <input
            type="checkbox"
            checked={selected.has(bill.id)}
            disabled={!canPurchase || !isOpen(bill)}
            onChange={() => toggle(bill)}
            aria-label={`Pick bill ${bill.supplierBillNo} for payment`}
          />
        ),
      },
      {
        id: 'bill',
        header: 'Bill',
        cell: ({ row: { original: bill } }) => (
          <>
            <div className="font-semibold text-foreground tabular-nums">{bill.supplierBillNo}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{bill.code}</div>
          </>
        ),
      },
      {
        id: 'billDate',
        header: 'Dated',
        meta: { className: 'text-muted-foreground tabular-nums' },
        cell: ({ row: { original: bill } }) => formatDate(bill.billDate),
      },
      {
        id: 'dueDate',
        header: 'Due',
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: bill } }) => {
          const overdue = isOpen(bill) && Boolean(bill.dueDate) && (bill.dueDate as string) < today;
          return bill.dueDate ? (
            <span className={overdue ? 'text-danger-emphasis font-bold' : 'text-muted-foreground'}>
              {formatDate(bill.dueDate)}
            </span>
          ) : (
            <span className="text-warning-emphasis">not set</span>
          );
        },
      },
      {
        id: 'totalAmount',
        header: 'Total',
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: bill } }) => money(bill.totalAmount),
      },
      {
        id: 'paidAmount',
        header: 'Paid',
        meta: { align: 'right', className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: bill } }) => money(bill.paidAmount),
      },
      {
        id: 'outstandingAmount',
        header: 'Outstanding',
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: bill } }) => money(bill.outstandingAmount),
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center' },
        cell: ({ row: { original: bill } }) => <StatusBadge status={bill.status} />,
      },
      dateModifiedColumn<SupplierBill>((bill) => bill.updatedAt),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: bill } }) =>
          canPurchase && isOpen(bill) ? (
            <RowAction label={`Pay bill ${bill.supplierBillNo}`} icon={IndianRupee} onClick={() => setPaying([bill])} />
          ) : null,
      },
    ];
    // Picking and paying are purchase routes: a books-only reader would get a
    // column of dead checkboxes and an empty Actions column.
    return canPurchase
      ? columns
      : columns.filter((column) => column.id !== 'pick' && column.id !== 'actions');
  }, [canPurchase, selected, today, toggle]);

  const statementColumns = useMemo<ColumnDef<SupplierStatementRow>[]>(
    () => [
      {
        id: 'date',
        header: 'Date',
        meta: { className: 'tabular-nums text-muted-foreground' },
        cell: ({ row: { original: row } }) => formatDate(row.date),
      },
      {
        id: 'kind',
        header: 'Entry',
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-semibold text-foreground">{row.kind}</div>
            <div className="text-[11px] text-muted-foreground tabular-nums">{row.reference}</div>
          </>
        ),
      },
      {
        id: 'narration',
        header: 'Narration',
        meta: { className: 'text-xs text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.narration ?? '—',
      },
      {
        id: 'credit',
        header: 'Billed',
        meta: { align: 'right', className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => (row.credit ? money(row.credit) : '—'),
      },
      {
        id: 'debit',
        header: 'Paid / returned',
        meta: { align: 'right', className: 'tabular-nums text-success-emphasis' },
        cell: ({ row: { original: row } }) => (row.debit ? money(row.debit) : '—'),
      },
      {
        id: 'balance',
        header: 'Balance owed',
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => money(row.balance),
      },
    ],
    [],
  );

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp("open a supplier's account", currentUser?.role, [
          'tenant:pharmacy.inventory:purchase',
          'tenant:pharmacy.accounting:read',
        ])}
      </PermissionNote>
    );
  }

  const name = supplier?.name ?? 'Supplier';
  const supplierOptions = supplier ? [{ id: supplier.id, name: supplier.name, code: supplier.code }] : [];

  return (
    <div className="space-y-6">
      <Link href="/suppliers" className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground hover:text-foreground">
        <ArrowLeft className="w-3.5 h-3.5" /> Suppliers
      </Link>

      <PageHeader
        icon={Building2}
        title={name}
        subtitle={
          supplier
            ? [
                supplier.code,
                supplier.gstin ? `GSTIN ${supplier.gstin}` : null,
                supplier.phone,
                supplier.creditDays != null ? `${count(supplier.creditDays)} days credit` : 'No credit days set',
              ]
                .filter(Boolean)
                .join(' · ')
            : 'Bills, payments and what is still owed.'
        }
        actions={
          canPurchase && supplier ? (
            <>
              <button type="button" onClick={() => setIsRecording(true)} className={buttonClass.secondary}>
                <Plus className="w-4 h-4" /> Record a bill
              </button>
              <button
                type="button"
                onClick={() => setPaying(figures.open)}
                disabled={figures.open.length === 0}
                title={
                  figures.open.length === 0
                    ? 'Nothing is owed to this supplier'
                    : 'One payment against every open bill, oldest due first'
                }
                className={buttonClass.primary}
              >
                <IndianRupee className="w-4 h-4" /> Pay supplier
              </button>
            </>
          ) : null
        }
      />

      {error && <ListError error={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <KpiTile label="Outstanding" value={money(figures.outstanding)} tone="primary" hint={`${count(figures.openCount)} open bill${figures.openCount === 1 ? '' : 's'}`} />
        <KpiTile
          label="Overdue"
          value={money(figures.overdue)}
          tone={figures.overdue > 0 ? 'danger' : 'foreground'}
          hint={`${count(figures.overdueCount)} bill${figures.overdueCount === 1 ? '' : 's'} past due`}
        />
        <KpiTile
          label="Next due"
          value={figures.nextDue ? money(figures.nextDue.outstandingAmount) : '—'}
          hint={figures.nextDue ? `on ${formatDate(figures.nextDue.dueDate)}` : 'Nothing falls due'}
        />
        <KpiTile label="Billed" value={money(figures.billed)} hint={`${count(figures.billCount)} bill${figures.billCount === 1 ? '' : 's'} on file`} />
        <KpiTile label="Paid" value={money(figures.paid)} tone="success" hint="Against these bills" />
      </div>

      {pickedBills.length > 0 && (
        <Notice tone="info">
          {count(pickedBills.length)} bill{pickedBills.length === 1 ? '' : 's'} picked,{' '}
          {money(pickedBills.reduce((sum, bill) => sum + bill.outstandingAmount, 0))} outstanding.{' '}
          <button type="button" onClick={() => setPaying(pickedBills)} className="font-bold underline underline-offset-2">
            Pay these
          </button>{' '}
          ·{' '}
          <button type="button" onClick={() => setSelected(new Set())} className="font-bold underline underline-offset-2">
            Clear
          </button>
        </Notice>
      )}

      {tab === 'bills' && (
        <div className="space-y-3">
          <DataTableToolbar
            filters={
              <>
                <TabBar tabs={TABS} value={tab} onChange={setTab} />
                <Toggle label="Outstanding only" on={openOnly} onChange={setOpenOnly} />
              </>
            }
            onRefresh={() => void reload()}
            isRefreshing={isLoading}
          />
          <DataTable
            columns={billColumns}
            data={error ? [] : paged.pageRows}
            getRowId={(bill) => bill.id}
            rowClassName={(bill) => (selected.has(bill.id) ? 'bg-primary/5' : '')}
            loading={isLoading}
            noun="bills"
            total={error ? 0 : paged.total}
            page={paged.page}
            pageSize={paged.pageSize}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            emptyState={openOnly ? 'Nothing is owed to this supplier.' : 'No bills from this supplier yet.'}
          />
        </div>
      )}

      {tab === 'statement' && (
        <div className="space-y-3">
          <DataTableToolbar
            filters={
              <>
                <TabBar tabs={TABS} value={tab} onChange={setTab} />
                <ToolbarDateRange
                  from={range.dateFrom}
                  to={range.dateTo}
                  onFrom={(dateFrom) => setRange((current) => ({ ...current, dateFrom }))}
                  onTo={(dateTo) => setRange((current) => ({ ...current, dateTo }))}
                />
              </>
            }
            onRefresh={() => void loadStatement()}
            isRefreshing={isStatementLoading}
          />
          {statement && (
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiTile label="Opening balance" value={money(statement.openingBalance)} hint={`On ${formatDate(statement.period.from)}`} />
              <KpiTile label="Billed in period" value={money(statement.totalCredit)} />
              <KpiTile label="Paid / returned in period" value={money(statement.totalDebit)} tone="success" />
              <KpiTile label="Closing balance" value={money(statement.closingBalance)} tone="primary" hint={`On ${formatDate(statement.period.to)}`} />
            </div>
          )}
          <DataTable
            columns={statementColumns}
            data={statementError ? [] : statement?.rows ?? []}
            getRowId={(row) => `${row.date}-${row.kind}-${row.reference}-${row.balance}`}
            loading={isStatementLoading}
            noun="entries"
            stickyLastColumn={false}
            emptyState={
              statementError ? (
                <ListError error={statementError} onRetry={() => void loadStatement()} />
              ) : (
                'No bills, payments or debit notes in this period.'
              )
            }
          />
        </div>
      )}

      {tab === 'details' && (
        <div className="space-y-3">
          <DataTableToolbar filters={<TabBar tabs={TABS} value={tab} onChange={setTab} />} />
          <div className="glass-panel rounded-2xl border border-border bg-card p-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-3 text-sm">
            {(
              [
                ['Code', supplier?.code],
                ['Contact person', supplier?.contactPerson],
                ['Phone', supplier?.phone],
                ['Email', supplier?.email],
                ['GSTIN', supplier?.gstin],
                ['Drug licence', supplier?.drugLicense],
                ['Payment terms', supplier?.paymentTerms],
                ['Credit days', supplier?.creditDays != null ? `${count(supplier.creditDays)} days` : null],
                ['Credit limit', supplier?.creditLimit != null && supplier.creditLimit !== '' ? money(Number(supplier.creditLimit)) : null],
                ['Address', supplier?.address],
                ['Status', supplier?.status],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between gap-4 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">{label}</span>
                <span className="font-medium text-foreground text-right">{value || '—'}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {isRecording && (
        <BillForm
          suppliers={supplierOptions}
          onClose={() => setIsRecording(false)}
          onSaved={() => {
            setIsRecording(false);
            void reload();
          }}
        />
      )}

      {paying && (
        <PayForm
          bills={paying}
          onClose={() => setPaying(null)}
          onPaid={() => {
            setPaying(null);
            void reload();
          }}
        />
      )}
    </div>
  );
}
