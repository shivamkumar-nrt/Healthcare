'use client';

import React, { useCallback, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { purchaseApi } from '@/lib/pharmacyApi';
import { formatDate, formatExpiry, money, showPackQty, showQty, type QtyUnits } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { rateAgainstLast, receiptRate, type PurchaseInsight } from '@/lib/purchaseInsight';

const TH = 'p-1 font-bold text-slate-600';

/**
 * Beside a purchase entry, for the line being keyed (§11.2): the last five
 * times the item was bought, what is on hand and on order, and which batches
 * are near expiry.
 */
export default function PurchaseItemInsight({
  medicineId,
  keyedRate,
}: {
  medicineId: string;
  /** The rate on the line being keyed, per pack, to compare with the last one. */
  keyedRate?: number;
}) {
  const [insight, setInsight] = useState<PurchaseInsight | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const load = useCallback(async () => {
    setIsLoading(true);
    setInsight(await purchaseApi.purchaseInsight(medicineId));
    setIsLoading(false);
  }, [medicineId]);
  useLoadEffect(load, [load]);

  if (isLoading && !insight) {
    return (
      <div className="bg-card p-3.5 rounded-xl border border-border flex items-center gap-2 text-[11px] text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading item history…
      </div>
    );
  }
  if (!insight) return null;

  const units: QtyUnits = {
    unitsPerPack: insight.unitsPerPurchaseUnit,
    packLabel: insight.purchaseUnitLabel,
    unitLabel: insight.salesUnitLabel,
  };
  const perPack = insight.unitsPerPurchaseUnit;
  const ratesHidden = insight.lastPurchases.length > 0 && insight.lastPurchases.every((row) => receiptRate(row) === null);
  const versusLast = keyedRate !== undefined ? rateAgainstLast(keyedRate, insight.lastPurchases[0]) : null;
  const { stock } = insight;

  return (
    <div className="bg-card p-3.5 rounded-xl border border-border space-y-3">
      <div className="border-b border-border pb-1">
        <div className="font-extrabold text-slate-900 uppercase">Item history</div>
        <div className="font-bold text-blue-700 text-sm break-words">{insight.medicineName}</div>
      </div>

      <section className="space-y-1">
        <div className="font-bold text-slate-700">Last {insight.lastPurchases.length || ''} purchases</div>
        {insight.lastPurchases.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">Never bought before.</p>
        ) : (
          <>
            {versusLast && (
              <div
                className={`text-[11px] font-semibold ${
                  versusLast.includes('above') ? 'text-danger-emphasis' : 'text-success-emphasis'
                }`}
              >
                Rate on this line: {versusLast}
              </div>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-[10px] tabular-nums">
                <thead className="bg-slate-100">
                  <tr>
                    <th className={TH}>Date / supplier</th>
                    <th className={`${TH} text-right`}>Rate</th>
                    <th className={`${TH} text-right`}>Dis / Sch</th>
                    <th className={`${TH} text-right`}>Qty + free</th>
                    <th className={`${TH} text-right`}>MRP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {insight.lastPurchases.map((row) => {
                    const rate = receiptRate(row);
                    return (
                      <tr key={`${row.receiptId}-${row.batchNo ?? ''}`}>
                        <td className="p-1">
                          <div className="whitespace-nowrap">{formatDate(row.receiptDate)}</div>
                          <div
                            className="truncate max-w-28 text-muted-foreground"
                            title={`${row.supplierName ?? ''} ${row.supplierInvoiceNo ?? row.receiptCode}`}
                          >
                            {row.supplierName ?? '—'}
                          </div>
                        </td>
                        <td className="p-1 text-right font-bold">{rate === null ? '—' : money(rate)}</td>
                        <td className="p-1 text-right whitespace-nowrap">
                          {row.discountPercent ? `${Number(row.discountPercent)}%` : '—'} /{' '}
                          {row.schemePercent ? `${Number(row.schemePercent)}%` : '—'}
                        </td>
                        <td className="p-1 text-right whitespace-nowrap">
                          {Number(row.chargedQty)}
                          {row.freeQty ? <span className="text-emerald-600"> +{Number(row.freeQty)}</span> : null}
                        </td>
                        <td className="p-1 text-right">
                          {row.mrp === null ? '—' : money(Number(row.mrp) * perPack)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="text-[10px] text-muted-foreground">
              Rate, quantity and MRP per {(insight.purchaseUnitLabel || 'pack').toLowerCase()}.
              {ratesHidden && ' Rates are hidden: they need the View costs permission.'}
            </div>
          </>
        )}
      </section>

      <section className="space-y-1 border-t border-slate-100 pt-2 font-mono text-[11px] text-slate-600">
        <div className="font-sans font-bold text-slate-700">Current stock</div>
        <div>
          On hand :{' '}
          <span className={`font-bold ${stock.belowMinimum ? 'text-danger-emphasis' : 'text-slate-900'}`}>
            {showQty(stock.onHand, units)}
          </span>
          {stock.belowMinimum && <span className="text-danger-emphasis"> (below minimum)</span>}
        </div>
        <div>
          Min / max : {stock.minStockLevel ? showQty(stock.minStockLevel, units) : '—'} /{' '}
          {stock.maxStockLevel ? showQty(stock.maxStockLevel, units) : '—'}
        </div>
        <div>
          On order : {stock.pendingOrderQty ? showPackQty(stock.pendingOrderQty, units) : 'nothing pending'}
        </div>
      </section>

      <section className="space-y-1 border-t border-slate-100 pt-2">
        <div className="font-bold text-slate-700">
          Batches in stock
          {insight.nearExpiryQty > 0 && (
            <span className="ml-1 font-semibold text-warning-emphasis">
              · {showQty(insight.nearExpiryQty, units)} expiring within {insight.nearExpiryDays} days
            </span>
          )}
        </div>
        {insight.batches.length === 0 ? (
          <p className="text-[11px] text-muted-foreground">No stock in any batch.</p>
        ) : (
          <ul className="space-y-0.5 font-mono text-[10px] tabular-nums">
            {insight.batches.map((batch) => (
              <li key={batch.batchNo} className="flex justify-between gap-2">
                <span className="truncate">
                  {batch.batchNo}
                  {batch.status !== 'Active' && <span className="text-muted-foreground"> ({batch.status})</span>}
                </span>
                <span
                  className={
                    batch.expired
                      ? 'text-danger-emphasis font-bold'
                      : batch.nearExpiry
                        ? 'text-warning-emphasis font-bold'
                        : ''
                  }
                >
                  {formatExpiry(batch.expiryDate)} · {showQty(batch.stockQty, units)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
