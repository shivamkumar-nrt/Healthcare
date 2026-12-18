import React from 'react';
import { money } from '@/lib/format';
import type { PosSale } from '@/lib/pharmacyApi';

type SalePayment = Pick<PosSale, 'paymentMethod' | 'tenders' | 'paidAmount' | 'dueAmount'>;

/**
 * Nothing tendered and an amount due: the bill went out on credit. The sale
 * still carries a payment method (the API needs one), which the lists showed
 * as "Cash" against money nobody handed over.
 */
function singleMethod(sale: SalePayment): string {
  const tenders = sale.tenders ?? [];
  if (!tenders.length && Number(sale.paidAmount ?? 0) <= 0 && Number(sale.dueAmount ?? 0) > 0) {
    return 'Credit';
  }
  return tenders[0]?.method ?? sale.paymentMethod;
}

/**
 * How a bill was paid, as the lists show it: the one method, or each method
 * with its amount when the bill was settled several ways. Falls back to the
 * sale's single method for a server that does not send the breakdown.
 */
export function PaymentBreakdown({
  sale,
  className = '',
}: {
  sale: SalePayment;
  className?: string;
}) {
  const tenders = sale.tenders ?? [];
  if (tenders.length <= 1) {
    return <span className={className}>{singleMethod(sale)}</span>;
  }
  return (
    <span className={`inline-flex flex-col ${className}`}>
      {tenders.map((share) => (
        <span key={share.method} className="whitespace-nowrap">
          {share.method} {money(share.amount)}
        </span>
      ))}
    </span>
  );
}

/** The same, on one line: "Cash ₹12.16 + UPI ₹5.00". */
export function paymentText(sale: SalePayment): string {
  const tenders = sale.tenders ?? [];
  if (tenders.length <= 1) return singleMethod(sale);
  return tenders.map((share) => `${share.method} ${money(share.amount)}`).join(' + ');
}
