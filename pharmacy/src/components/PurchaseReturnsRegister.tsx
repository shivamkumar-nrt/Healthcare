'use client';

import React, { useCallback, useMemo, useState } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import { ArrowUpRight, Ban, Pencil, Plus, RotateCcw } from 'lucide-react';
import { RowActions } from '@/components/ui/RowActions';
import Link from 'next/link';
import { useToast } from '@/lib/toast';
import { returnsApi } from '@/lib/pharmacyApi';
import { purchaseDocsApi, type SupplierBill } from '@/lib/api/purchaseApi';
import { formatDate, money } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import { DataTable, DataTableToolbar, dateModifiedColumn } from '@/components/ui/DataTable';
import { Affix, Field, Modal, Notice, buttonClass, inputClass, smallButtonClass } from '@/components/ui/form';
import { PayForm } from '@/app/(app)/purchase/invoices/PayForm';
import { debitNoteStatusLabel } from '@/lib/debitNoteStatus';

interface PurchaseReturnRow {
  id: string;
  noteNumber: string;
  noteDate: string;
  supplierInvoiceNo: string | null;
  supplierId?: string;
  supplier?: { id: string; name: string } | null;
  reason: string;
  status: string;
  notes?: string | null;
  totalAmount: number;
  settledAmount: number;
  items?: Array<{ medicineId: string; batchId: string | null; qty: number | string; unitPrice: number | string }>;
  updatedAt?: string;
}

/** What the form needs to raise a corrected copy of a cancelled note. */
export interface EditableReturn {
  supplierId: string;
  supplierInvoiceNo: string | null;
  reason: string;
  notes: string | null;
  items: Array<{ medicineId: string; batchId: string; qty: number; unitPrice: number }>;
}

const STATUS_TONE: Record<string, string> = {
  Open: 'bg-warning/20 text-warning-emphasis border-warning/40',
  'Partly recovered': 'bg-info/15 text-info-emphasis border-info/40',
  Settled: 'bg-success/20 text-success-emphasis border-success/40',
  Cancelled: 'bg-danger/20 text-danger-emphasis border-danger/40',
};

const num = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Purchase › Purchase Return: every debit note raised against a supplier,
 * newest first, with what was claimed and what has been recovered, and
 * "Settle debit note" against the supplier's bills or as a refund received.
 */
export function PurchaseReturnsRegister({
  onNew,
  onEdit,
  highlightId,
}: {
  onNew: () => void;
  /** Called once the note is cancelled, with what to raise again. */
  onEdit: (note: EditableReturn) => void;
  /** The note just raised, shown first. */
  highlightId?: string | null;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<PurchaseReturnRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [settling, setSettling] = useState<PurchaseReturnRow | null>(null);
  const [settleBills, setSettleBills] = useState<SupplierBill[] | null>(null);
  const [isFindingBills, setIsFindingBills] = useState(false);
  const [refundAmount, setRefundAmount] = useState('');
  // Cancel / Edit: the note, whether it is an edit, and the reason typed.
  const [undoing, setUndoing] = useState<{ row: PurchaseReturnRow; edit: boolean } | null>(null);
  const [undoReason, setUndoReason] = useState('');
  const [isUndoing, setIsUndoing] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    const list = await returnsApi.listPurchaseReturns({});
    setRows(
      list.map((row) => ({
        ...(row as unknown as PurchaseReturnRow),
        totalAmount: num(row.totalAmount),
        settledAmount: num(row.settledAmount),
      })),
    );
    setIsLoading(false);
  }, []);
  useLoadEffect(load, [load]);

  const term = search.trim().toLowerCase();
  const shown = useMemo(() => {
    const matched = rows.filter(
      (row) =>
        !term ||
        [row.noteNumber, row.supplier?.name, row.supplierInvoiceNo, row.reason].some((value) =>
          (value ?? '').toLowerCase().includes(term),
        ),
    );
    return [...matched].sort(
      (a, b) =>
        Number(b.id === highlightId) - Number(a.id === highlightId) ||
        (Date.parse(b.updatedAt ?? '') || 0) - (Date.parse(a.updatedAt ?? '') || 0),
    );
  }, [rows, term, highlightId]);
  const paged = usePagedRows(shown, term);

  const open = (row: PurchaseReturnRow) => Math.round((row.totalAmount - row.settledAmount) * 100) / 100;

  const settle = useCallback((row: PurchaseReturnRow) => {
    setSettling(row);
    setSettleBills(null);
    setRefundAmount(String(Math.round((row.totalAmount - row.settledAmount) * 100) / 100));
  }, []);

  const settleAgainstBills = async () => {
    const supplierId = settling?.supplier?.id;
    if (!supplierId) return;
    setIsFindingBills(true);
    try {
      const bills = await purchaseDocsApi.listSupplierBills({ supplierId, outstandingOnly: true });
      setSettleBills(bills.filter((bill) => bill.outstandingAmount > 0 && bill.status !== 'Cancelled'));
    } catch {
      setSettleBills([]);
    } finally {
      setIsFindingBills(false);
    }
  };

  const settleByRefund = async () => {
    if (!settling) return;
    const amount = Number.parseFloat(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      toast.error('Enter the amount the supplier refunded or credited.');
      return;
    }
    const done = await toast.run(() => returnsApi.settlePurchaseReturn(settling.id, { amount }), {
      success: `${money(amount)} settled against ${settling.noteNumber}.`,
      failure: 'Settle refused.',
    });
    if (done !== null) {
      setSettling(null);
      void load();
    }
  };

  const confirmUndo = async () => {
    if (!undoing) return;
    const { row, edit } = undoing;
    setIsUndoing(true);
    const done = await toast.run(
      () =>
        returnsApi.cancelPurchaseReturn(row.id, {
          reason: undoReason.trim() || (edit ? 'Edited: raised again' : undefined),
        }),
      {
        success: edit
          ? `${row.noteNumber} cancelled; change it below and save as a new debit note.`
          : `${row.noteNumber} cancelled. The stock is back on its batches.`,
        failure: 'The cancel was refused.',
      },
    );
    setIsUndoing(false);
    if (done === null) return;
    setUndoing(null);
    setUndoReason('');
    if (edit) {
      onEdit({
        supplierId: row.supplier?.id ?? row.supplierId ?? '',
        supplierInvoiceNo: row.supplierInvoiceNo,
        reason: row.reason,
        notes: null,
        items: (row.items ?? [])
          .filter((item) => item.batchId)
          .map((item) => ({
            medicineId: item.medicineId,
            batchId: item.batchId as string,
            qty: Math.trunc(num(item.qty)),
            unitPrice: num(item.unitPrice),
          })),
      });
    } else {
      void load();
    }
  };

  const columns = useMemo<ColumnDef<PurchaseReturnRow>[]>(
    () => [
      {
        id: 'noteNumber',
        header: 'Debit note',
        meta: { className: 'tabular-nums' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="text-warning-emphasis font-bold">
              {row.noteNumber}
              {row.id === highlightId && (
                <span className="ml-2 text-[11px] uppercase tracking-wide text-success-emphasis">just raised</span>
              )}
            </div>
            <div className="text-[11px] text-muted-foreground">{formatDate(row.noteDate)}</div>
          </>
        ),
      },
      {
        id: 'supplier',
        header: 'Supplier',
        meta: { className: 'font-semibold text-foreground' },
        cell: ({ row: { original: row } }) =>
          row.supplier ? (
            <Link href={`/suppliers/${row.supplier.id}`} className="hover:text-primary-emphasis hover:underline">
              {row.supplier.name}
            </Link>
          ) : (
            '—'
          ),
      },
      {
        id: 'supplierInvoiceNo',
        header: 'Original bill',
        meta: { className: 'tabular-nums text-primary-emphasis' },
        cell: ({ row: { original: row } }) => row.supplierInvoiceNo ?? '—',
      },
      {
        id: 'reason',
        header: 'Reason',
        meta: { className: 'text-muted-foreground' },
        cell: ({ row: { original: row } }) => row.reason,
      },
      {
        id: 'status',
        header: 'Status',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => {
          const label = debitNoteStatusLabel(row);
          return (
            <span
              className={`px-2 py-0.5 rounded border text-[11px] font-black whitespace-nowrap ${
                STATUS_TONE[label] ?? 'bg-muted text-foreground border-border'
              }`}
            >
              {label}
            </span>
          );
        },
      },
      {
        id: 'totalAmount',
        header: 'Claimed',
        meta: { align: 'right', className: 'tabular-nums text-foreground' },
        cell: ({ row: { original: row } }) => money(row.totalAmount),
      },
      {
        id: 'settledAmount',
        header: 'Recovered',
        meta: { align: 'right', className: 'tabular-nums text-success-emphasis' },
        cell: ({ row: { original: row } }) => money(row.settledAmount),
      },
      {
        id: 'open',
        header: 'To recover',
        meta: { align: 'right', className: 'tabular-nums font-semibold text-foreground' },
        cell: ({ row: { original: row } }) => money(Math.max(0, open(row))),
      },
      dateModifiedColumn<PurchaseReturnRow>((row) => row.updatedAt),
      {
        id: 'actions',
        header: 'Actions',
        meta: { align: 'center' },
        cell: ({ row: { original: row } }) => {
          // Nothing recovered yet: it can still be cancelled or edited.
          const untouched = row.status !== 'Cancelled' && row.settledAmount <= 0;
          return (
            <div className="flex items-center justify-center gap-1">
              {open(row) > 0 && row.status !== 'Cancelled' ? (
                <button
                  type="button"
                  onClick={() => settle(row)}
                  className={smallButtonClass.primary}
                  title="Settle debit note: against the supplier's bills, or a refund received"
                >
                  Settle debit note
                </button>
              ) : (
                <span className="text-[11px] text-muted-foreground">Closed</span>
              )}
              {untouched && (
                <RowActions
                  label={`More for ${row.noteNumber}`}
                  actions={[
                    {
                      label: 'Edit',
                      icon: Pencil,
                      title: 'Cancels this note and opens a new return with the same lines',
                      onSelect: () => setUndoing({ row, edit: true }),
                    },
                    {
                      label: 'Cancel return',
                      icon: Ban,
                      tone: 'danger',
                      separatorBefore: true,
                      onSelect: () => setUndoing({ row, edit: false }),
                    },
                  ]}
                />
              )}
            </div>
          );
        },
      },
    ],
    [highlightId, settle],
  );

  const totals = useMemo(() => {
    const live = rows.filter((row) => row.status !== 'Cancelled');
    return {
      claimed: live.reduce((sum, row) => sum + row.totalAmount, 0),
      recovered: live.reduce((sum, row) => sum + row.settledAmount, 0),
    };
  }, [rows]);

  return (
    <div className="space-y-4">
      <div className="glass-panel p-4 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
            <RotateCcw className="w-5 h-5 text-danger-emphasis" /> Purchase Return / Debit Note
          </h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Goods sent back to suppliers. Claimed {money(totals.claimed)} · recovered {money(totals.recovered)} · to
            recover {money(Math.max(0, totals.claimed - totals.recovered))}.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/purchase" className={buttonClass.secondary}>
            Purchase entry <ArrowUpRight className="w-3.5 h-3.5" aria-label="opens another page" />
          </Link>
          <button type="button" onClick={onNew} className={buttonClass.primary}>
            <Plus className="w-4 h-4" /> New purchase return
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <DataTableToolbar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Debit note, supplier, bill or reason…"
          isFiltered={term !== ''}
          onReset={() => setSearch('')}
          onRefresh={() => void load()}
          isRefreshing={isLoading}
        />
        <DataTable
          columns={columns}
          data={paged.pageRows}
          getRowId={(row) => row.id}
          rowClassName={(row) => (row.id === highlightId ? 'bg-success/5' : '')}
          loading={isLoading}
          noun="debit notes"
          total={paged.total}
          page={paged.page}
          pageSize={paged.pageSize}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          emptyState={term ? 'No debit note matches.' : 'No purchase returns yet. Raise one with New purchase return.'}
        />
      </div>

      {undoing && (
        <Modal
          title={`${undoing.edit ? 'Edit' : 'Cancel'} ${undoing.row.noteNumber}`}
          description={`${undoing.row.supplier?.name ?? 'Supplier'} · ${money(undoing.row.totalAmount)}`}
          icon={undoing.edit ? Pencil : Ban}
          tone={undoing.edit ? 'primary' : 'danger'}
          onClose={() => setUndoing(null)}
          footer={
            <>
              <button type="button" onClick={() => setUndoing(null)} className={buttonClass.secondary}>
                Keep it
              </button>
              <button type="button" onClick={() => void confirmUndo()} disabled={isUndoing} className={buttonClass.primary}>
                {undoing.edit ? 'Cancel it and edit' : 'Cancel return'}
              </button>
            </>
          }
        >
          <div className="space-y-4 text-[13px]">
            <p className="text-muted-foreground">
              {undoing.edit
                ? 'A saved debit note is not changed in place. This one is cancelled (stock back, its accounting entry reversed) and the return form opens with the same supplier, bill, reason and lines, to change and save as a new debit note.'
                : 'The stock goes back onto the same batches, the debit note is marked Cancelled and its accounting entry is reversed. This cannot be undone.'}
            </p>
            <Field label="Reason" hint="Kept on the cancelled note.">
              <input
                value={undoReason}
                onChange={(event) => setUndoReason(event.target.value)}
                maxLength={500}
                placeholder={undoing.edit ? 'e.g. wrong quantity' : 'e.g. raised against the wrong batch'}
                className={inputClass}
              />
            </Field>
          </div>
        </Modal>
      )}

      {settling && settleBills && settleBills.length > 0 && (
        <PayForm
          bills={settleBills}
          presetDebitNoteIds={[settling.id]}
          onClose={() => {
            setSettleBills(null);
            setSettling(null);
          }}
          onPaid={() => {
            setSettleBills(null);
            setSettling(null);
            void load();
          }}
        />
      )}

      {settling && !(settleBills && settleBills.length > 0) && (
        <Modal
          title={`Settle debit note ${settling.noteNumber}`}
          description={`${settling.supplier?.name ?? 'Supplier'} · ${money(open(settling))} still to settle`}
          icon={RotateCcw}
          tone="success"
          onClose={() => setSettling(null)}
          footer={
            <button type="button" onClick={() => setSettling(null)} className={buttonClass.secondary}>
              Cancel
            </button>
          }
        >
          <div className="space-y-5 text-[13px]">
            <div className="rounded-lg border border-border p-4 space-y-2">
              <div className="font-bold text-foreground">Against the supplier&apos;s bills</div>
              <p className="text-muted-foreground">
                Takes the note off what you owe: the bills are cleared oldest first, and you pay only the rest in cash
                (or nothing, if the note covers it).
              </p>
              {settleBills && settleBills.length === 0 && (
                <Notice tone="info">No open bill from this supplier. Record a refund instead, or settle it later.</Notice>
              )}
              <button
                type="button"
                onClick={() => void settleAgainstBills()}
                disabled={isFindingBills || !settling.supplier?.id}
                className={buttonClass.primary}
              >
                {isFindingBills ? 'Finding bills…' : 'Settle against bills'}
              </button>
            </div>
            <div className="rounded-lg border border-border p-4 space-y-3">
              <div className="font-bold text-foreground">Refund or credit received</div>
              <p className="text-muted-foreground">The supplier paid you back, or credited it outside a bill.</p>
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Amount received">
                  <Affix prefix="₹">
                    <input
                      inputMode="decimal"
                      value={refundAmount}
                      onChange={(event) => setRefundAmount(event.target.value)}
                      className={`${inputClass} pl-8 w-40 tabular-nums`}
                    />
                  </Affix>
                </Field>
                <button type="button" onClick={() => void settleByRefund()} className={buttonClass.secondary}>
                  Record refund
                </button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
