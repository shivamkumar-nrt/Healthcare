'use client';

import React, { useCallback, useMemo, useState } from 'react';
import { Check, IndianRupee, Loader2 } from 'lucide-react';
import { useToast } from '@/lib/toast';
import {
  SUPPLIER_PAYMENT_METHODS,
  purchaseDocsApi,
  type SupplierBill,
  type SupplierPaymentMethod,
} from '@/lib/api/purchaseApi';
import { planPayment, readNumber } from '@/lib/purchaseDocs';
import { returnsApi } from '@/lib/pharmacyApi';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { formatDate, money, todayIso } from '@/lib/format';
import { Affix, Field, FormGrid, Modal, Notice, SelectBox, buttonClass, inputClass } from '@/components/ui/form';
import { errorText } from '../orders/purchaseParts';

/** A debit note (purchase return) the supplier still owes on. */
interface OpenDebitNote {
  id: string;
  noteNumber: string;
  noteDate: string;
  open: number;
}

const toNumber = (value: unknown) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Paying one bill or several from one supplier.
 *
 * The allocation is shown before it is sent: oldest due first, each bill up to
 * what it still owes, and anything beyond that stays with the supplier on
 * account. It is sent as explicit allocations, so the payment settles the
 * bills picked here and not whichever the server would have taken first.
 *
 * Settle debit notes: the supplier's open debit notes (goods sent back) can
 * clear the bills instead of cash. The bills are settled by cash plus the
 * notes ticked; the cash box defaults to what is left after the notes, and may
 * be 0 when the notes cover everything.
 */
export function PayForm({
  bills,
  presetDebitNoteIds,
  onClose,
  onPaid,
}: {
  bills: SupplierBill[];
  /** Debit notes ticked when the form opens (from "Settle debit note"). */
  presetDebitNoteIds?: readonly string[];
  onClose: () => void;
  onPaid: () => void;
}) {
  const toast = useToast();
  const initialPlan = planPayment(bills, null);
  const [amount, setAmount] = useState(initialPlan.outstanding > 0 ? String(initialPlan.outstanding) : '');
  const [notesOpen, setNotesOpen] = useState<OpenDebitNote[]>([]);
  // Debit note id -> amount applied, as typed.
  const [applied, setApplied] = useState<Record<string, string>>({});

  const supplierId = bills[0]?.supplierId ?? null;
  const loadNotes = useCallback(async () => {
    if (!supplierId) return;
    const rows = await returnsApi.listPurchaseReturns({ supplierId });
    const open = rows
      .map((row) => ({
        id: String(row.id),
        noteNumber: String(row.noteNumber ?? '—'),
        noteDate: String(row.noteDate ?? ''),
        status: String(row.status ?? ''),
        open: Math.round((toNumber(row.totalAmount) - toNumber(row.settledAmount)) * 100) / 100,
      }))
      // A new return is Draft until it is settled; only a cancelled one claims nothing.
      .filter((row) => row.status !== 'Cancelled' && row.open > 0);
    setNotesOpen(open);
    if (presetDebitNoteIds?.length) {
      // A preset note takes what the bills can absorb; the cash covers the rest.
      let room = initialPlan.outstanding;
      const preset: Record<string, string> = {};
      for (const note of open.filter((row) => presetDebitNoteIds.includes(row.id))) {
        const take = Math.round(Math.min(note.open, room) * 100) / 100;
        if (take <= 0) break;
        preset[note.id] = String(take);
        room = Math.round((room - take) * 100) / 100;
      }
      setApplied(preset);
      setAmount(String(Math.max(0, room)));
    }
    // initialPlan.outstanding is fixed for the bills this form opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supplierId, presetDebitNoteIds]);
  useLoadEffect(loadNotes, [loadNotes]);

  const credit = useMemo(
    () =>
      Math.round(
        Object.values(applied).reduce((sum, value) => sum + Math.max(0, readNumber(value) ?? 0), 0) * 100,
      ) / 100,
    [applied],
  );

  const toggleNote = (note: OpenDebitNote) => {
    const next = { ...applied };
    if (note.id in next) delete next[note.id];
    else {
      const used = Object.values(applied).reduce((sum, value) => sum + (readNumber(value) ?? 0), 0);
      const room = Math.max(0, initialPlan.outstanding - used);
      next[note.id] = String(Math.round(Math.min(note.open, room || note.open) * 100) / 100);
    }
    setApplied(next);
    // The cash is what the notes leave of the bills.
    const noteTotal = Object.values(next).reduce((sum, value) => sum + (readNumber(value) ?? 0), 0);
    setAmount(String(Math.max(0, Math.round((initialPlan.outstanding - noteTotal) * 100) / 100)));
    setProblem(null);
  };
  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [method, setMethod] = useState<SupplierPaymentMethod>('NEFT');
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const cash = readNumber(amount);
  // The bills are cleared by cash plus the debit notes ticked.
  const plan = useMemo(
    () => planPayment(bills, cash === null ? (credit > 0 ? credit : null) : cash + credit),
    [bills, cash, credit],
  );
  const noteProblem = useMemo(() => {
    for (const note of notesOpen) {
      if (!(note.id in applied)) continue;
      const value = readNumber(applied[note.id]);
      if (value === null || value <= 0) return `Enter how much of ${note.noteNumber} to settle.`;
      if (value > note.open) return `${note.noteNumber} has only ${money(note.open)} left to settle.`;
    }
    if (cash !== null && cash < 0) return 'The cash paid cannot be negative.';
    return null;
  }, [applied, cash, notesOpen]);

  const save = async () => {
    if (noteProblem || plan.error || !plan.supplierId) {
      setProblem(noteProblem ?? plan.error ?? 'Pick the bills to pay.');
      return;
    }
    if (!paymentDate) {
      setProblem('The payment needs a date.');
      return;
    }
    setIsSaving(true);
    try {
      const result = await purchaseDocsApi.paySupplier({
        supplierId: plan.supplierId,
        paymentDate,
        method,
        amount: cash ?? 0,
        allocations: plan.allocations.map((row) => ({ billId: row.billId, amount: row.amount })),
        ...(credit > 0
          ? {
              debitNotes: Object.entries(applied).map(([purchaseReturnId, value]) => ({
                purchaseReturnId,
                amount: readNumber(value) ?? 0,
              })),
            }
          : {}),
        ...(referenceNo.trim() ? { referenceNo: referenceNo.trim() } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      });
      toast.success(
        `Payment ${result.code} of ${money(result.amount)} recorded` +
          (credit > 0 ? ` with ${money(credit)} of debit notes settled` : '') +
          (result.unallocatedAmount > 0 ? `; ${money(result.unallocatedAmount)} stays on account.` : '.'),
      );
      onPaid();
    } catch (caught) {
      setProblem(errorText(caught, 'The payment was not recorded.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      title={`Pay ${plan.supplierName ?? 'supplier'}`}
      description={`${bills.length} bill${bills.length === 1 ? '' : 's'} picked · ${money(plan.outstanding)} outstanding`}
      icon={IndianRupee}
      tone="success"
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className={buttonClass.secondary}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={isSaving || Boolean(plan.error) || Boolean(noteProblem)}
            className={buttonClass.primary}
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
            Record payment
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <FormGrid columns={2}>
          <Field label={credit > 0 ? 'Cash paid' : 'Amount paid'} required hint={credit > 0 ? 'What leaves the bank after the debit notes; 0 if they cover it all.' : undefined}>
            <Affix prefix="₹">
              <input
                inputMode="decimal"
                value={amount}
                autoFocus
                onChange={(event) => {
                  setProblem(null);
                  setAmount(event.target.value);
                }}
                className={`${inputClass} pl-8 tabular-nums`}
              />
            </Affix>
          </Field>
          <Field label="Paid on" required>
            <input
              type="date"
              value={paymentDate}
              onChange={(event) => setPaymentDate(event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Method" required>
            <SelectBox value={method} onChange={(value) => setMethod(value as SupplierPaymentMethod)}>
              {SUPPLIER_PAYMENT_METHODS.map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </SelectBox>
          </Field>
          <Field label="Reference" hint="Cheque number, UTR or UPI reference.">
            <input
              value={referenceNo}
              maxLength={120}
              onChange={(event) => setReferenceNo(event.target.value)}
              className={inputClass}
            />
          </Field>
          <Field label="Notes" span={2}>
            <input
              value={notes}
              maxLength={2000}
              onChange={(event) => setNotes(event.target.value)}
              className={inputClass}
            />
          </Field>
        </FormGrid>

        {notesOpen.length > 0 && (
          <div className="rounded-lg border border-border">
            <div className="px-3 py-2 bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground font-medium">
              Settle debit notes
            </div>
            <div className="divide-y divide-border">
              {notesOpen.map((note) => {
                const on = note.id in applied;
                return (
                  <label key={note.id} className="flex items-center gap-3 px-3 py-2 text-[13px] cursor-pointer">
                    <input type="checkbox" checked={on} onChange={() => toggleNote(note)} />
                    <span className="flex-1">
                      <span className="font-semibold text-foreground">{note.noteNumber}</span>
                      <span className="text-muted-foreground"> · {formatDate(note.noteDate)} · {money(note.open)} open</span>
                    </span>
                    {on && (
                      <Affix prefix="₹">
                        <input
                          inputMode="decimal"
                          value={applied[note.id]}
                          onClick={(event) => event.preventDefault()}
                          onChange={(event) => {
                            setProblem(null);
                            const value = event.target.value;
                            setApplied((current) => ({ ...current, [note.id]: value }));
                          }}
                          aria-label={`Amount of ${note.noteNumber} to settle`}
                          className={`${inputClass} pl-8 w-32 tabular-nums`}
                        />
                      </Affix>
                    )}
                  </label>
                );
              })}
            </div>
            {credit > 0 && (
              <div className="px-3 py-2 border-t border-border text-[13px] flex flex-wrap justify-end gap-x-6 gap-y-1 tabular-nums">
                <span className="text-muted-foreground">Bills {money(plan.outstanding)}</span>
                <span className="text-success-emphasis">Debit notes −{money(credit)}</span>
                <span className="font-bold text-foreground">Cash {money(cash ?? 0)}</span>
              </div>
            )}
          </div>
        )}

        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-[13px]">
            <thead className="bg-muted/40 text-[11px] uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="text-left px-3 py-2 font-medium">Bill</th>
                <th className="text-left px-3 py-2 font-medium">Due</th>
                <th className="text-right px-3 py-2 font-medium">Outstanding</th>
                <th className="text-right px-3 py-2 font-medium">This payment</th>
              </tr>
            </thead>
            <tbody>
              {bills.map((bill) => {
                const share = plan.allocations.find((row) => row.billId === bill.id)?.amount ?? 0;
                return (
                  <tr key={bill.id} className="border-t border-border">
                    <td className="px-3 py-2 font-medium text-foreground">
                      {bill.supplierBillNo}
                      <span className="block text-[11px] text-muted-foreground">{bill.code}</span>
                    </td>
                    <td className="px-3 py-2 tabular-nums text-muted-foreground">
                      {formatDate(bill.dueDate ?? bill.billDate)}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(bill.outstandingAmount)}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-semibold text-foreground">
                      {share > 0 ? money(share) : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {plan.unallocated > 0 && !plan.error && (
          <Notice tone="info">
            {money(plan.unallocated)} is more than these bills owe. It is recorded as an on-account credit with the
            supplier, not forced onto another bill.
          </Notice>
        )}
        {(problem ?? noteProblem ?? plan.error) && (
          <Notice tone="danger">{problem ?? noteProblem ?? plan.error}</Notice>
        )}
      </div>
    </Modal>
  );
}
