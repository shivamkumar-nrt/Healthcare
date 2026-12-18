'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { FileMinus, HandCoins, ListTree } from 'lucide-react';
import {
  Affix,
  Field,
  FormGrid,
  Modal,
  Notice,
  SelectBox,
  buttonClass,
  inputClass,
  smallButtonClass,
} from '@/components/ui/form';
import { PermissionNote } from '@/components/PermissionNote';
import {
  DataTable,
  DataTableFilter,
  DataTableToolbar,
  dateModifiedColumn,
} from '@/components/ui/DataTable';
import { RowActions } from '@/components/ui/RowActions';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { permissionHelp } from '@/lib/permissionHelp';
import { count, formatDate, money, showQty, startOfMonthIso, todayIso, toNumber } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import {
  accountsApi,
  type NoteItem,
  type PurchaseReturnNote,
  type SalesCreditNote,
} from '@/lib/api/accountsApi';
import { round2, sortRows } from '@/lib/accountsBooks';
import { DEBIT_NOTE_STATUS_FILTER, debitNoteStatusLabel } from '@/lib/debitNoteStatus';
import {
  creditNoteOutstanding,
  creditNoteTotals,
  noteHeads,
  purchaseReturnOpen,
  purchaseReturnTotals,
  totalTax,
} from '@/lib/accountsGst';
import {
  DateRange,
  DeniedCard,
  LoadError,
  PageHeader,
  Panel,
  StatTile,
  StatusPill,
  TabBar,
  errorText,
} from '@/components/accounts/AccountsParts';
import { VoucherRegister } from '@/components/accounts/VoucherRegister';
import { moneyColumn, useGstTableSort } from '../_parts';

type Tab = 'credit' | 'returns' | 'debit-vouchers';

/**
 * The lists send the stored note, `updatedAt` included; the shared types
 * leave it out.
 */
type CreditNoteRow = SalesCreditNote & { updatedAt?: string };
type ReturnNoteRow = PurchaseReturnNote & { updatedAt?: string };

/** When a note last changed, for sorting; a note without the time sorts last. */
const modifiedTime = (row: { updatedAt?: string }): number | null =>
  row.updatedAt ? Date.parse(row.updatedAt) || null : null;

const RETURN_STATUS_OPTIONS = [
  { value: '', label: 'Any status' },
  // Shown in the words the screens use; filtered by the stored value.
  ...DEBIT_NOTE_STATUS_FILTER,
];

/** How money goes back on a refund. "Adjust against due" is not a refund of money, so it is not offered. */
const REFUND_METHODS = ['Cash', 'UPI', 'Card', 'Wallet'] as const;

type CreditColumn = 'updatedAt' | 'noteDate' | 'noteNumber' | 'customerName' | 'totalAmount' | 'outstanding';
const CREDIT_DIRECTIONS = {
  updatedAt: 'DESC',
  noteDate: 'DESC',
  noteNumber: 'DESC',
  customerName: 'ASC',
  totalAmount: 'DESC',
  outstanding: 'DESC',
} as const;

type ReturnColumn = 'updatedAt' | 'noteDate' | 'noteNumber' | 'supplier' | 'status' | 'totalAmount' | 'open';
const RETURN_DIRECTIONS = {
  updatedAt: 'DESC',
  noteDate: 'DESC',
  noteNumber: 'DESC',
  supplier: 'ASC',
  status: 'ASC',
  totalAmount: 'DESC',
  open: 'DESC',
} as const;

/**
 * Credit and debit notes: the documents that reverse a sale or a purchase,
 * and the GST they take back.
 *
 * Sales credit notes are raised at the counter against the original bill;
 * the refund is a separate event recorded here. The supplier side is the
 * purchase return, whose note is the debit note the distributor is asked to
 * credit, plus any Debit Note vouchers entered straight into the books.
 */
export default function NotesPage() {
  const { currentUser, hasAccess } = useRBAC();
  // pharmacy.controller.ts L1994: GET credit-notes accepts
  // nav.pharmacy.sales-records:read, pharmacy.billing:refund or
  // pharmacy.dispensing:issue - CAN_PROCESS_SALES_RETURNS or CAN_VIEW_PATIENT_LOGS.
  const canCreditNotes = hasAccess('CAN_PROCESS_SALES_RETURNS') || hasAccess('CAN_VIEW_PATIENT_LOGS');
  // L2849: POST credit-notes/:id/refund is pharmacy.billing:refund only.
  const canRefund = hasAccess('CAN_PROCESS_SALES_RETURNS');
  // L2035: GET purchase-returns is pharmacy.inventory:purchase - CAN_EDIT_PURCHASE_PTR.
  const canReturns = hasAccess('CAN_EDIT_PURCHASE_PTR');
  // pharmacy-accounting.controller.ts L191: GET vouchers is accounting:read.
  const canVouchers = hasAccess('CAN_VIEW_ACCOUNTING');

  const [tab, setTab] = useState<Tab>(canCreditNotes ? 'credit' : canReturns ? 'returns' : 'debit-vouchers');

  if (!canCreditNotes && !canReturns && !canVouchers) {
    return (
      <DeniedCard
        title="Credit and debit notes are not part of your role"
        help={permissionHelp('read credit or debit notes', currentUser?.role, [
          'tenant:pharmacy.billing:refund',
          'tenant:pharmacy.inventory:purchase',
          'tenant:pharmacy.accounting:read',
        ])}
      />
    );
  }

  return (
    <div className="text-foreground font-sans space-y-5">
      <PageHeader
        icon={FileMinus}
        tone="danger"
        title="Credit / debit notes"
        subtitle="Sales returned by customers, stock returned to suppliers, and the GST each one reverses."
      />

      <TabBar<Tab>
        tabs={[
          ['credit', 'Sales credit notes'],
          ['returns', 'Supplier debit notes'],
          ['debit-vouchers', 'Debit note vouchers'],
        ]}
        value={tab}
        onChange={setTab}
      />

      {tab === 'credit' &&
        (canCreditNotes ? (
          <CreditNotesTab canRefund={canRefund} role={currentUser?.role} />
        ) : (
          <PermissionNote>
            {permissionHelp('read sales credit notes', currentUser?.role, ['tenant:pharmacy.billing:refund'])}
          </PermissionNote>
        ))}

      {tab === 'returns' &&
        (canReturns ? (
          <PurchaseReturnsTab />
        ) : (
          <PermissionNote>
            {permissionHelp('read purchase returns', currentUser?.role, ['tenant:pharmacy.inventory:purchase'])}
          </PermissionNote>
        ))}

      {tab === 'debit-vouchers' && (
        <VoucherRegister voucherType="Debit Note" embedded>
          <Notice tone="muted">
            Debit Note vouchers entered in the books. A purchase return does not post one of its
            own; its debit note is listed under Supplier debit notes.
          </Notice>
        </VoucherRegister>
      )}
    </div>
  );
}

function ItemsTable({ items }: { items: NoteItem[] | undefined }) {
  if (!items?.length) return <p className="text-[11px] text-muted-foreground">No lines on this note.</p>;
  return (
    <table className="w-full text-[11px]">
      <tbody className="divide-y divide-border tabular-nums">
        {items.map((item) => (
          <tr key={item.id}>
            <td className="py-1 pr-3 font-bold">{item.medicineName}</td>
            <td className="py-1 pr-3 text-muted-foreground">Batch {item.batchNo ?? '—'}</td>
            <td className="py-1 pr-3 text-muted-foreground">HSN {item.hsnCode ?? '—'}</td>
            <td className="py-1 pr-3 text-right">
              {/* A debit note reads in the pack it was bought in; a credit note loose. */}
              × {showQty(item.qty, item)}
            </td>
            <td className="py-1 pr-3 text-right">{toNumber(item.gstPercent)}%</td>
            <td className="py-1 pr-3 text-right">{money(item.taxableValue)}</td>
            <td className="py-1 text-right font-bold">{money(item.totalAmount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** A note's lines, opened from its row. */
function NoteLinesModal({
  title,
  description,
  items,
  children,
  onClose,
}: {
  title: string;
  description: string;
  items: NoteItem[] | undefined;
  children?: React.ReactNode;
  onClose: () => void;
}) {
  return (
    <Modal title={title} description={description} icon={ListTree} size="lg" onClose={onClose}>
      <div className="space-y-2 text-xs">
        <ItemsTable items={items} />
        {children}
      </div>
    </Modal>
  );
}

function CreditNotesTab({ canRefund, role }: { canRefund: boolean; role: string | null | undefined }) {
  const refundHelp = permissionHelp('record refunds', role, ['tenant:pharmacy.billing:refund']);
  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());
  const [search, setSearch] = useState('');
  const [onlyOwed, setOnlyOwed] = useState(false);
  const [notes, setNotes] = useState<CreditNoteRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [viewing, setViewing] = useState<CreditNoteRow | null>(null);
  const [refunding, setRefunding] = useState<SalesCreditNote | null>(null);

  const load = useCallback(async () => {
    if (!from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setNotes(await accountsApi.creditNotes({ dateFrom: from, dateTo: to }));
    } catch (failure) {
      setNotes([]);
      setError(errorText(failure, 'The credit notes could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [from, to]);

  useLoadEffect(load, [load]);

  const term = search.trim().toLowerCase();
  const shown = useMemo(
    () =>
      notes.filter(
        (note) =>
          (!onlyOwed || creditNoteOutstanding(note) > 0) &&
          (!term ||
            [note.noteNumber, note.customerName, note.originalInvoiceNumber, note.buyerGstin].some((value) =>
              (value ?? '').toLowerCase().includes(term),
            )),
      ),
    [notes, term, onlyOwed],
  );
  const totals = useMemo(() => creditNoteTotals(shown), [shown]);

  const { sort, onSort } = useGstTableSort<CreditColumn>(
    'gst.notes.credit',
    { column: 'updatedAt', direction: 'DESC' },
    CREDIT_DIRECTIONS,
  );
  const sorted = useMemo(
    () =>
      sortRows(
        shown,
        (note) =>
          sort.column === 'updatedAt'
            ? modifiedTime(note)
            : sort.column === 'outstanding'
              ? creditNoteOutstanding(note)
              : sort.column === 'totalAmount'
                ? toNumber(note.totalAmount)
                : note[sort.column],
        sort.direction,
      ),
    [shown, sort],
  );
  const paged = usePagedRows(sorted, `${from}|${to}|${term}|${onlyOwed}|${sort.column}|${sort.direction}`);

  const isFiltered = term !== '' || onlyOwed || from !== startOfMonthIso() || to !== todayIso();
  const resetFilters = () => {
    setFrom(startOfMonthIso());
    setTo(todayIso());
    setSearch('');
    setOnlyOwed(false);
  };

  const columns = useMemo<ColumnDef<CreditNoteRow>[]>(
    () => [
      {
        id: 'noteNumber',
        header: 'Note',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums font-bold text-primary-emphasis' },
        cell: ({ row: { original: note } }) => note.noteNumber,
      },
      {
        id: 'noteDate',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: note } }) => formatDate(note.noteDate),
      },
      {
        id: 'customerName',
        header: 'Customer',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: note } }) => (
          <>
            <div className="font-bold">{note.customerName}</div>
            {note.buyerGstin && <div className="text-[11px] text-muted-foreground tabular-nums">{note.buyerGstin}</div>}
          </>
        ),
      },
      {
        id: 'against',
        header: 'Against',
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: note } }) => (
          <>
            {note.originalInvoiceNumber ?? '—'}
            {note.reason && <div className="text-[11px] text-muted-foreground truncate max-w-40">{note.reason}</div>}
          </>
        ),
      },
      moneyColumn<CreditNoteRow>('taxableValue', 'Taxable', (note) => noteHeads(note).taxableValue),
      moneyColumn<CreditNoteRow>('gst', 'GST', (note) => totalTax(noteHeads(note)), {
        className: 'text-success-emphasis',
      }),
      moneyColumn<CreditNoteRow>('totalAmount', 'Value', (note) => note.totalAmount, {
        sortable: true,
        className: 'font-bold',
      }),
      {
        id: 'refunded',
        header: 'Refunded',
        meta: { align: 'right', className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: note } }) => {
          // How the money went back, from the payouts; the note itself keeps
          // how it was settled ("Adjust against due" pays nothing out).
          const paidBy = note.paidBackMethods?.length ? note.paidBackMethods.join(' + ') : note.refundMethod;
          return (
            <>
              {toNumber(note.refundedAmount) ? money(note.refundedAmount) : '—'}
              {paidBy && <div className="text-[11px] text-muted-foreground">{paidBy}</div>}
            </>
          );
        },
      },
      {
        id: 'outstanding',
        header: 'Owed',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: note } }) => {
          const owed = creditNoteOutstanding(note);
          return (
            <span className={owed > 0 ? 'text-danger-emphasis' : 'text-muted-foreground'}>
              {owed > 0 ? money(owed) : 'Settled'}
            </span>
          );
        },
      },
      dateModifiedColumn<CreditNoteRow>((note) => note.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: note } }) => {
          const owed = creditNoteOutstanding(note);
          return (
            <RowActions
              label={`Actions for ${note.noteNumber}`}
              actions={[
                { label: 'View lines', icon: ListTree, onSelect: () => setViewing(note) },
                {
                  label: 'Refund',
                  icon: HandCoins,
                  separatorBefore: true,
                  onSelect: () => setRefunding(note),
                  disabled: owed <= 0,
                  title: owed > 0 ? undefined : 'Nothing owed on this note',
                  hidden: !canRefund,
                },
              ]}
            />
          );
        },
      },
    ],
    [canRefund],
  );

  return (
    <div className="space-y-5">
      {!canRefund && <PermissionNote>{refundHelp}</PermissionNote>}
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        <StatTile label="Credit notes" value={money(totals.value)} hint={`${count(totals.count)} notes`} />
        <StatTile label="Taxable reversed" value={money(totals.heads.taxableValue)} />
        <StatTile label="GST reversed" value={money(totalTax(totals.heads))} tone="text-success-emphasis" />
        <StatTile label="Refunded" value={money(totals.refunded)} tone="text-primary-emphasis" />
        <StatTile
          label="Still owed to customers"
          value={money(totals.outstanding)}
          tone={totals.outstanding > 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}
        />
      </div>

      <Panel
        title="Sales credit notes"
        hint="Raised at the counter against the original bill. View lines from a row's menu."
        csv={{
          name: `credit-notes-${from}-${to}.csv`,
          rows: sorted.map((note) => ({
            note: note.noteNumber,
            date: note.noteDate,
            customer: note.customerName,
            gstin: note.buyerGstin ?? '',
            againstInvoice: note.originalInvoiceNumber ?? '',
            reason: note.reason ?? '',
            ...noteHeads(note),
            total: toNumber(note.totalAmount),
            refunded: toNumber(note.refundedAmount),
            adjustedAgainstDue: toNumber(note.adjustedAgainstDueAmount),
            owed: creditNoteOutstanding(note),
          })),
        }}
      >
        <div className="space-y-3">
          <DataTableToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Note, customer, invoice…"
            filters={
              <>
                <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
                <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <input type="checkbox" checked={onlyOwed} onChange={(event) => setOnlyOwed(event.target.checked)} />
                  Only notes with money still owed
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
            data={paged.pageRows}
            getRowId={(note) => note.id}
            loading={isLoading}
            loadingText="Loading credit notes…"
            noun="credit notes"
            total={paged.total}
            page={paged.page}
            pageSize={paged.pageSize}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            sort={sort}
            onSort={(column) => onSort(column as CreditColumn)}
            emptyState={term || onlyOwed ? 'Nothing matches.' : 'No credit notes in this period.'}
          />
        </div>
      </Panel>

      {viewing && (
        <NoteLinesModal
          title={`Lines on ${viewing.noteNumber}`}
          description={`${viewing.customerName} · ${formatDate(viewing.noteDate)}`}
          items={viewing.items}
          onClose={() => setViewing(null)}
        >
          {toNumber(viewing.adjustedAgainstDueAmount) > 0 && (
            <p className="text-[11px] text-muted-foreground">
              {money(viewing.adjustedAgainstDueAmount)} was set off against what the bill still owed.
            </p>
          )}
          {viewing.notes && <p className="text-[11px] text-muted-foreground whitespace-pre-line">{viewing.notes}</p>}
        </NoteLinesModal>
      )}

      {refunding && (
        <RefundModal
          note={refunding}
          forbidden={refundHelp}
          onClose={() => setRefunding(null)}
          onDone={() => {
            setRefunding(null);
            void load();
          }}
        />
      )}
    </div>
  );
}

/**
 * Money actually handed back against a credit note. Separate from raising
 * the note because they are separate events - a return accepted in the
 * afternoon and paid at close of day.
 */
function RefundModal({
  note,
  forbidden,
  onClose,
  onDone,
}: {
  note: SalesCreditNote;
  forbidden: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const owed = creditNoteOutstanding(note);
  const [amount, setAmount] = useState(String(owed));
  const [method, setMethod] = useState<string>('Cash');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const value = round2(Number.parseFloat(amount));
  const problem =
    !Number.isFinite(value) || value <= 0
      ? 'Enter the amount handed back.'
      : value > owed
        ? `Only ${money(owed)} is still owed on this note.`
        : method === 'Wallet' && !note.patientId
          ? 'Only a registered patient has a wallet. Refund a walk-in in cash, card or UPI.'
          : null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (problem) return;
    setIsSaving(true);
    const done = await toast.run(
      () =>
        accountsApi.refundCreditNote(note.id, {
          amount: value,
          refundMethod: method,
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        }),
      {
        success: `${money(value)} refunded against ${note.noteNumber}${method === 'Wallet' ? ' to the patient’s wallet' : ''}.`,
        failure: 'The refund was refused.',
        forbidden,
      },
    );
    setIsSaving(false);
    if (done !== null) onDone();
  };

  return (
    <Modal
      title={`Refund ${note.noteNumber}`}
      description={`${note.customerName} · note of ${money(note.totalAmount)}, ${money(owed)} still owed`}
      icon={HandCoins}
      tone="success"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button type="submit" form="refund-form" disabled={Boolean(problem) || isSaving} className={buttonClass.primary}>
            {isSaving ? 'Recording…' : `Refund ${Number.isFinite(value) && value > 0 ? money(value) : ''}`}
          </button>
        </>
      }
    >
      <form id="refund-form" onSubmit={submit} className="space-y-4">
        <FormGrid columns={2}>
          <Field label="Amount" required>
            <Affix prefix="₹">
              <input
                type="number"
                min={0.01}
                max={owed}
                step="0.01"
                value={amount}
                onChange={(event) => setAmount(event.target.value)}
                className={`${inputClass} pl-8 text-right tabular-nums`}
              />
            </Affix>
          </Field>
          <Field label="Refunded by" required>
            <SelectBox value={method} onChange={setMethod}>
              {REFUND_METHODS.map((option) => (
                <option key={option} value={option} disabled={option === 'Wallet' && !note.patientId}>
                  {option}
                  {option === 'Wallet' && !note.patientId ? ' (registered patients only)' : ''}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Note" span={2}>
            <input
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              maxLength={500}
              placeholder="e.g. Paid at close of day"
              className={inputClass}
            />
          </Field>
        </FormGrid>
        {problem && <Notice tone="danger">{problem}</Notice>}
      </form>
    </Modal>
  );
}

function PurchaseReturnsTab() {
  const [from, setFrom] = useState(startOfMonthIso());
  const [to, setTo] = useState(todayIso());
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<ReturnNoteRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [viewing, setViewing] = useState<ReturnNoteRow | null>(null);

  const load = useCallback(async () => {
    if (!from || !to) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setRows(await accountsApi.purchaseReturns({ dateFrom: from, dateTo: to, ...(status ? { status } : {}) }));
    } catch (failure) {
      setRows([]);
      setError(errorText(failure, 'The purchase returns could not be loaded.'));
    } finally {
      setIsLoading(false);
    }
  }, [from, to, status]);

  useLoadEffect(load, [load]);

  const term = search.trim().toLowerCase();
  const shown = useMemo(
    () =>
      rows.filter(
        (row) =>
          !term ||
          [row.noteNumber, row.supplier?.name, row.supplierInvoiceNo, row.supplierGstin].some((value) =>
            (value ?? '').toLowerCase().includes(term),
          ),
      ),
    [rows, term],
  );
  const totals = useMemo(() => purchaseReturnTotals(shown), [shown]);

  const { sort, onSort } = useGstTableSort<ReturnColumn>(
    'gst.notes.returns',
    { column: 'updatedAt', direction: 'DESC' },
    RETURN_DIRECTIONS,
  );
  const sorted = useMemo(
    () =>
      sortRows(
        shown,
        (row) =>
          sort.column === 'updatedAt'
            ? modifiedTime(row)
            : sort.column === 'supplier'
              ? row.supplier?.name ?? null
              : sort.column === 'open'
                ? purchaseReturnOpen(row)
                : sort.column === 'totalAmount'
                  ? toNumber(row.totalAmount)
                  : row[sort.column],
        sort.direction,
      ),
    [shown, sort],
  );
  const paged = usePagedRows(sorted, `${from}|${to}|${status}|${term}|${sort.column}|${sort.direction}`);

  const isFiltered = term !== '' || status !== '' || from !== startOfMonthIso() || to !== todayIso();
  const resetFilters = () => {
    setFrom(startOfMonthIso());
    setTo(todayIso());
    setStatus('');
    setSearch('');
  };

  const columns = useMemo<ColumnDef<ReturnNoteRow>[]>(
    () => [
      {
        id: 'noteNumber',
        header: 'Debit note',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-bold text-primary-emphasis">{row.noteNumber}</div>
            {row.supplierInvoiceNo && <div className="text-[11px] text-muted-foreground">Inv {row.supplierInvoiceNo}</div>}
          </>
        ),
      },
      {
        id: 'noteDate',
        header: 'Date',
        enableSorting: true,
        meta: { className: 'text-xs tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => formatDate(row.noteDate),
      },
      {
        id: 'supplier',
        header: 'Supplier',
        enableSorting: true,
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-bold">{row.supplier?.name ?? '—'}</div>
            {row.supplierGstin && <div className="text-[11px] text-muted-foreground tabular-nums">{row.supplierGstin}</div>}
          </>
        ),
      },
      {
        id: 'reason',
        header: 'Reason',
        meta: { className: 'text-xs text-foreground' },
        cell: ({ row: { original: row } }) => row.reason,
      },
      {
        id: 'status',
        header: 'Status',
        enableSorting: true,
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: row } }) => <StatusPill status={debitNoteStatusLabel(row)} />,
      },
      moneyColumn<ReturnNoteRow>('taxableValue', 'Taxable', (row) => noteHeads(row).taxableValue),
      moneyColumn<ReturnNoteRow>('gst', 'GST', (row) => totalTax(noteHeads(row)), {
        className: 'text-warning-emphasis',
      }),
      moneyColumn<ReturnNoteRow>('totalAmount', 'Value', (row) => row.totalAmount, {
        sortable: true,
        className: 'font-bold',
      }),
      {
        id: 'open',
        header: 'Awaiting',
        enableSorting: true,
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold' },
        cell: ({ row: { original: row } }) => {
          const awaiting = purchaseReturnOpen(row);
          return (
            <span className={awaiting > 0 ? 'text-danger-emphasis' : 'text-muted-foreground'}>
              {row.status === 'Draft' || row.status === 'Cancelled' ? '—' : awaiting > 0 ? money(awaiting) : 'Credited'}
            </span>
          );
        },
      },
      dateModifiedColumn<ReturnNoteRow>((row) => row.updatedAt, { sortable: true }),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        // The one thing to do from here; settling happens in Returns.
        cell: ({ row: { original: row } }) => (
          <button
            type="button"
            onClick={() => setViewing(row)}
            aria-label={`Lines on ${row.noteNumber}`}
            className={smallButtonClass.secondary}
          >
            <ListTree className="w-3.5 h-3.5" /> Lines
          </button>
        ),
      },
    ],
    [],
  );

  return (
    <div className="space-y-5">
      {error && <LoadError message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
        <StatTile label="Claimed from suppliers" value={money(totals.value)} hint="Sent and settled notes" />
        <StatTile label="Input GST reversed" value={money(totalTax(totals.heads))} tone="text-warning-emphasis" />
        <StatTile label="Credited by suppliers" value={money(totals.settled)} tone="text-success-emphasis" />
        <StatTile
          label="Awaiting credit"
          value={money(totals.open)}
          tone={totals.open > 0 ? 'text-danger-emphasis' : 'text-success-emphasis'}
        />
      </div>

      <Notice tone="muted">
        Draft and cancelled returns claim nothing and are left out of the totals. Settle a return in
        Purchase › Purchase Return once the supplier credits it.
      </Notice>

      <Panel
        title="Supplier debit notes (purchase returns)"
        csv={{
          name: `debit-notes-${from}-${to}.csv`,
          rows: sorted.map((row) => ({
            note: row.noteNumber,
            date: row.noteDate,
            supplier: row.supplier?.name ?? '',
            gstin: row.supplierGstin ?? '',
            supplierInvoice: row.supplierInvoiceNo ?? '',
            reason: row.reason,
            status: debitNoteStatusLabel(row),
            ...noteHeads(row),
            total: toNumber(row.totalAmount),
            settled: toNumber(row.settledAmount),
            awaiting: purchaseReturnOpen(row),
          })),
        }}
      >
        <div className="space-y-3">
          <DataTableToolbar
            search={search}
            onSearchChange={setSearch}
            searchPlaceholder="Note, supplier, invoice…"
            filters={
              <>
                <DateRange from={from} to={to} onFrom={setFrom} onTo={setTo} />
                <DataTableFilter
                  label="Status"
                  value={status}
                  onChange={setStatus}
                  options={RETURN_STATUS_OPTIONS}
                  className="w-full sm:w-36"
                />
              </>
            }
            isFiltered={isFiltered}
            onReset={resetFilters}
            onRefresh={() => void load()}
            isRefreshing={isLoading}
          />
          <DataTable
            columns={columns}
            data={paged.pageRows}
            getRowId={(row) => row.id}
            loading={isLoading}
            loadingText="Loading purchase returns…"
            noun="debit notes"
            total={paged.total}
            page={paged.page}
            pageSize={paged.pageSize}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            sort={sort}
            onSort={(column) => onSort(column as ReturnColumn)}
            emptyState={term ? 'Nothing matches the search.' : 'No purchase returns in this period.'}
          />
        </div>
      </Panel>

      {viewing && (
        <NoteLinesModal
          title={`Lines on ${viewing.noteNumber}`}
          description={`${viewing.supplier?.name ?? 'Supplier'} · ${formatDate(viewing.noteDate)}`}
          items={viewing.items}
          onClose={() => setViewing(null)}
        >
          {viewing.notes && <p className="text-[11px] text-muted-foreground">{viewing.notes}</p>}
        </NoteLinesModal>
      )}
    </div>
  );
}
