'use client';

import React, { useState } from 'react';
import { CornerDownLeft, CreditCard, IndianRupee, Loader2, QrCode } from 'lucide-react';
import { PosPaymentMethod } from '@/lib/pharmacyApi';
import { money } from '@/lib/format';
import { Affix, inputClass, ModalHeader, Notice } from '@/components/ui/form';
import { settleTender, type TenderBreakdown, type TenderPlan } from '@/lib/tender';

export type { TenderBreakdown, TenderSplit } from '@/lib/tender';

interface SplitPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** The whole bill, before any advance is applied. */
  netPayableTotal: number;
  /**
   * What to collect and how, from the payment mode picked on the screen. The
   * window opens on that tender - it used to open on cash whatever was picked.
   */
  plan: TenderPlan;
  customerName: string;
  isSubmitting?: boolean;
  /**
   * The customer may leave part of the bill owing (a registered patient, or a
   * walk-in where the clinic allows it). A short tender then saves with the
   * rest as due instead of being refused.
   */
  allowDue?: boolean;
  onConfirmPayment: (tenderBreakdown: TenderBreakdown) => void;
}

const TENDERS: Array<{
  method: PosPaymentMethod;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
  needsReference: boolean;
}> = [
  {
    method: 'Cash',
    label: 'Cash',
    hint: 'Physical currency in the drawer',
    icon: IndianRupee,
    accent: 'bg-success/10 border-success/30 text-success-emphasis',
    needsReference: false,
  },
  {
    method: 'UPI',
    label: 'UPI / QR',
    hint: 'GPay, PhonePe, Paytm',
    icon: QrCode,
    accent: 'bg-primary/10 border-primary/30 text-primary-emphasis',
    needsReference: true,
  },
  {
    method: 'Card',
    label: 'Card',
    hint: 'Swipe or tap on the POS terminal',
    icon: CreditCard,
    accent: 'bg-info/10 border-info/30 text-info-emphasis',
    needsReference: true,
  },
];

/**
 * How the bill was actually settled.
 *
 * Only the three tenders the backend records appear here. "Credit" is not a
 * tender - it is the absence of one, chosen on the billing screen and recorded
 * as an amount due. Overpayment is allowed and shown as change; underpayment
 * is refused unless the customer may leave a due, because a bill that does
 * not reconcile is worse than no split.
 */
export default function SplitPaymentModal({
  isOpen,
  onClose,
  netPayableTotal,
  plan,
  customerName,
  isSubmitting = false,
  allowDue = false,
  onConfirmPayment,
}: SplitPaymentModalProps) {
  // Untouched, the whole amount due sits on the tender picked on the billing
  // screen. Splitting is the exception, so the split is what gets recorded in
  // state, not the default. The parent remounts this window each time it
  // opens, so a split from an earlier attempt never carries over.
  const [split, setSplit] = useState<Partial<Record<PosPaymentMethod, number>> | null>(null);
  const [references, setReferences] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);

  const dueNow = plan.dueNow;
  const defaultLabel =
    TENDERS.find((tender) => tender.method === plan.defaultMethod)?.label ?? plan.defaultMethod;

  const amounts: Record<PosPaymentMethod, number> = split
    ? { Cash: split.Cash ?? 0, UPI: split.UPI ?? 0, Card: split.Card ?? 0 }
    : { Cash: 0, UPI: 0, Card: 0, [plan.defaultMethod]: dueNow };

  const setAmount = (method: PosPaymentMethod, value: number) =>
    setSplit({ ...amounts, [method]: value });

  const totalTendered = Object.values(amounts).reduce(
    (sum, value) => sum + (Number(value) || 0),
    0,
  );
  const difference = totalTendered - dueNow;

  const confirm = () => {
    if (plan.isCredit) {
      onConfirmPayment({
        splits: [],
        totalTendered: 0,
        changeDue: 0,
        summary: 'Credit',
        payments: [],
        paymentMethod: plan.defaultMethod,
        paidAmount: 0,
      });
      return;
    }

    const settled = settleTender(
      TENDERS.map((tender) => ({
        method: tender.method,
        amount: Number(amounts[tender.method]) || 0,
        referenceNo: references[tender.method]?.trim() || undefined,
      })),
      dueNow,
      plan.defaultMethod,
      { allowDue },
    );
    if ('error' in settled) {
      setError(settled.error);
      return;
    }
    onConfirmPayment(settled);
  };

  if (!isOpen) return null;

  return (
    <div
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
          return;
        }
        // F4 again, or Enter from an amount or reference, saves the bill; Enter
        // on a button is that button's.
        const onButton = (event.target as HTMLElement).tagName === 'BUTTON';
        if (event.key === 'F4' || (event.key === 'Enter' && !onButton)) {
          event.preventDefault();
          if (!isSubmitting) confirm();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-sm sm:p-6"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Take payment"
        className="flex max-h-[94vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
      >
        <ModalHeader
          title="Take payment"
          description={
            <span className="inline-flex items-center gap-1.5">
              <kbd className="rounded-md border border-border bg-muted/50 px-1.5 py-px text-[11px] font-semibold text-primary-emphasis">
                F4
              </kbd>
              again or Enter saves the bill
            </span>
          }
          icon={IndianRupee}
          onClose={onClose}
        />

        <div className="flex items-center justify-between gap-4 border-b border-border bg-muted/40 px-6 py-4">
          <div>
            <div className="text-[13px] font-medium text-muted-foreground">
              {plan.isCredit ? 'Billed on credit' : plan.walletApplied > 0 ? 'Collect now' : 'Net amount payable'}
            </div>
            <div className="mt-1 text-3xl font-bold tracking-tight text-primary-emphasis tabular-nums">
              {money(plan.isCredit ? netPayableTotal : dueNow)}
            </div>
            {plan.walletApplied > 0 && (
              <div className="mt-1 text-xs text-muted-foreground tabular-nums">
                Bill {money(netPayableTotal)} &bull; advance balance applied{' '}
                <span className="font-semibold text-success-emphasis">{money(plan.walletApplied)}</span>
              </div>
            )}
          </div>
          <div className="text-right text-[13px] text-muted-foreground">
            Billing to <strong className="block font-semibold text-foreground">{customerName}</strong>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5 text-sm">
          {plan.isCredit ? (
            <Notice tone="info">
              Nothing is collected now. The full {money(netPayableTotal)} is recorded against the
              patient as an amount due, and shows on the credit ledger.
            </Notice>
          ) : (
            <div className="space-y-3">
              {TENDERS.map((tender) => {
                const Icon = tender.icon;
                return (
                  <div
                    key={tender.method}
                    className="space-y-2.5 rounded-xl border border-border bg-card p-3.5 shadow-xs"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`flex h-9 w-9 items-center justify-center rounded-lg border ${tender.accent}`}
                        >
                          <Icon className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="text-sm font-semibold text-foreground">{tender.label}</div>
                          <div className="text-xs text-muted-foreground">{tender.hint}</div>
                        </div>
                      </div>
                      <div className="w-40 shrink-0">
                        <Affix prefix="₹">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            aria-label={`${tender.label} amount`}
                            // The window opens on the tender picked on the
                            // screen, its amount selected so a cash note typed
                            // replaces it and the change shows at once.
                            autoFocus={tender.method === plan.defaultMethod}
                            onFocus={(event) => event.currentTarget.select()}
                            value={amounts[tender.method] || ''}
                            onChange={(event) => {
                              setError(null);
                              setAmount(tender.method, Number(event.target.value) || 0);
                            }}
                            placeholder="0.00"
                            className={`${inputClass} pl-8 text-right font-semibold tabular-nums`}
                          />
                        </Affix>
                      </div>
                    </div>

                    {tender.needsReference && (amounts[tender.method] || 0) > 0 && (
                      <input
                        type="text"
                        aria-label={`${tender.label} reference`}
                        value={references[tender.method] ?? ''}
                        onChange={(event) =>
                          setReferences((prev) => ({ ...prev, [tender.method]: event.target.value }))
                        }
                        placeholder="Reference / last 4 digits (optional)"
                        className={`${inputClass} tabular-nums`}
                      />
                    )}
                  </div>
                );
              })}

              {dueNow > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setSplit(null);
                    setReferences({});
                  }}
                  className="text-[13px] font-medium text-primary-emphasis hover:underline"
                >
                  Reset to full {defaultLabel}
                </button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2 border-t border-border bg-card px-6 py-4">
          {!plan.isCredit && (
            <>
              <div className="flex items-center justify-between text-[13px]">
                <span className="text-muted-foreground">Total tendered</span>
                <span className="text-sm font-semibold tabular-nums text-foreground">{money(totalTendered)}</span>
              </div>

              <div className="flex items-center justify-between text-[13px]">
                <span className="text-muted-foreground">
                  {difference >= 0 ? 'Change to return' : allowDue ? 'Left as due' : 'Still short'}
                </span>
                <span
                  className={`rounded-md px-2.5 py-0.5 text-sm font-bold tabular-nums ${
                    difference >= 0
                      ? 'bg-success/15 text-success-emphasis border border-success/30'
                      : allowDue
                        ? 'bg-warning/15 text-warning-emphasis border border-warning/30'
                        : 'bg-danger/15 text-danger-emphasis border border-danger/30'
                  }`}
                >
                  {money(Math.abs(difference))}
                </span>
              </div>
            </>
          )}

          {error && (
            <Notice tone="danger" className="mt-1">
              {error}
            </Notice>
          )}

          <button
            onClick={confirm}
            disabled={isSubmitting}
            // A credit bill has no amount to type: the window opens here.
            autoFocus={plan.isCredit}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-base font-semibold shadow-sm transition-all hover:shadow-md hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60 mt-3 h-12 bg-primary text-primary-foreground"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" /> Saving the bill…
              </>
            ) : (
              <>
                <CornerDownLeft className="w-4 h-4 stroke-[2.5]" />{' '}
                {plan.isCredit ? 'Save bill on credit' : 'Confirm payment & save bill'}
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
