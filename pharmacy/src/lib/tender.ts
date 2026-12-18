import { money } from './format';
import type { PosPaymentMethod } from './pharmacyApi';

/**
 * How a bill is settled at the counter, between the payment-mode buttons on
 * the billing screen and the payment window that takes the money.
 *
 * The two used to be unconnected: picking UPI on the screen and then opening
 * the payment window showed the whole bill as cash, so the receipt said "Cash"
 * while the sale said UPI, and no UPI reference was ever asked for. Wallet and
 * Credit went through the same all-cash window, which is why a wallet bill was
 * always refused (it tendered the whole bill on top of the advance).
 */

/** The five buttons on the billing screen. Only three are tenders. */
export type PaymentMode = PosPaymentMethod | 'Wallet' | 'Credit';

export interface TenderSplit {
  method: PosPaymentMethod;
  amount: number;
  referenceNo?: string;
}

export interface TenderBreakdown {
  /** As handed over, change included. What the receipt shows. */
  splits: TenderSplit[];
  totalTendered: number;
  /** Cash to hand back. Never negative - a short bill is refused. */
  changeDue: number;
  summary: string;
  /** As recorded: what the clinic keeps, per tender. Adds up to `paidAmount`. */
  payments: TenderSplit[];
  /** The sale's own method: the tender that carried most of the bill. */
  paymentMethod: PosPaymentMethod;
  /** Collected now, excluding any advance applied and any change returned. */
  paidAmount: number;
  /** Left owing on the bill: a short tender where a due is allowed, else 0. */
  leftDue?: number;
}

export interface TenderPlan {
  /** What the payment window asks for now. */
  dueNow: number;
  /** Taken from the patient's advance before any tender. */
  walletApplied: number;
  /** The tender the window opens on, holding the whole amount due now. */
  defaultMethod: PosPaymentMethod;
  /** Credit: nothing changes hands now; the bill is left owing. */
  isCredit: boolean;
}

const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

/** The order tenders are listed in, and the tie-break for the sale's method. */
export const TENDER_ORDER: PosPaymentMethod[] = ['Cash', 'UPI', 'Card'];

/**
 * What the payment window opens with, for the mode chosen on the screen.
 *
 * Cash, Card and UPI open on that tender for the full bill. Wallet applies the
 * advance first - the server does the same - and asks for the remainder, in
 * cash unless the operator changes it. Credit collects nothing.
 */
export function tenderPlan(
  mode: PaymentMode,
  netPayable: number,
  walletBalance: number | null,
): TenderPlan {
  const net = round2(Math.max(0, netPayable));
  if (mode === 'Credit') {
    return { dueNow: 0, walletApplied: 0, defaultMethod: 'Cash', isCredit: true };
  }
  if (mode === 'Wallet') {
    const applied = round2(Math.min(Math.max(0, walletBalance ?? 0), net));
    return { dueNow: round2(net - applied), walletApplied: applied, defaultMethod: 'Cash', isCredit: false };
  }
  return { dueNow: net, walletApplied: 0, defaultMethod: mode, isCredit: false };
}

/**
 * Turns what was handed over into what the sale records.
 *
 * The server keeps the money received, never more than the bill, and its
 * tenders must add up to that exactly. So change comes out of the cash - and
 * only cash can be over-tendered: nobody hands back change from a card swipe.
 */
export function settleTender(
  tendered: TenderSplit[],
  dueNow: number,
  fallbackMethod: PosPaymentMethod,
  options: { allowDue?: boolean } = {},
): TenderBreakdown | { error: string } {
  const due = round2(Math.max(0, dueNow));
  const splits = tendered
    .map((split) => ({ ...split, amount: round2(split.amount) }))
    .filter((split) => split.amount > 0);
  const totalTendered = round2(splits.reduce((sum, split) => sum + split.amount, 0));

  // A short tender is a bill left owing. That is allowed only where the
  // counter may run a due (a registered patient, or a walk-in when the clinic
  // has switched that on); otherwise it is a counting mistake and refused.
  const shortBy = round2(due - totalTendered);
  if (shortBy > 0.005 && !options.allowDue) {
    return {
      error: `Short by ${money(shortBy)}. Tender the full amount, or bill it to the patient on credit instead.`,
    };
  }

  const changeDue = round2(Math.max(0, totalTendered - due));
  const cashTendered = splits.find((split) => split.method === 'Cash')?.amount ?? 0;
  if (changeDue > 0 && cashTendered < changeDue) {
    return {
      error: 'Change can only be given from cash. Bring the card or UPI amount down to the bill.',
    };
  }

  const payments = splits
    .map((split) =>
      split.method === 'Cash' ? { ...split, amount: round2(split.amount - changeDue) } : split,
    )
    .filter((split) => split.amount > 0);

  const paymentMethod =
    payments.length === 0
      ? fallbackMethod
      : [...payments].sort(
          (a, b) =>
            b.amount - a.amount || TENDER_ORDER.indexOf(a.method) - TENDER_ORDER.indexOf(b.method),
        )[0].method;

  return {
    splits,
    totalTendered,
    changeDue,
    summary: splits.map((split) => `${split.method} ${money(split.amount)}`).join(' + '),
    payments,
    paymentMethod,
    paidAmount: round2(payments.reduce((sum, split) => sum + split.amount, 0)),
    leftDue: Math.max(0, shortBy),
  };
}
