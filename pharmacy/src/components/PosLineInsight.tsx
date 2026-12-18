'use client';

import React, { useCallback, useState } from 'react';
import { Info } from 'lucide-react';
import { posApi, type PosSaleInsight } from '@/lib/pharmacyApi';
import { formatDate, money, showQty } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import type { BilledItem } from '@/lib/posTypes';

/** Inside this many days a batch is flagged as near expiry at the counter. */
const NEAR_EXPIRY_DAYS = 90;

/**
 * Under the cart, for the highlighted line (§10.4): where it sits, what is
 * here, the batch's expiry, and the last sale and purchase rates.
 */
export default function PosLineInsight({ item, patientId }: { item: BilledItem; patientId?: string | null }) {
  const { batch } = item;
  const [insight, setInsight] = useState<PosSaleInsight | null>(null);

  const load = useCallback(async () => {
    setInsight(await posApi.saleInsight(batch.medicineId, patientId ?? undefined));
  }, [batch.medicineId, patientId]);
  useLoadEffect(load, [load]);

  const unit = (batch.salesUnitLabel || 'unit').toLowerCase();
  const days = batch.daysToExpiry;
  const expiryNote = batch.isExpired
    ? { text: 'Expired batch', tone: 'text-danger-emphasis' }
    : days !== null && days <= NEAR_EXPIRY_DAYS
      ? { text: `Expires in ${days} day${days === 1 ? '' : 's'}`, tone: 'text-warning-emphasis' }
      : null;
  const units = { unitsPerPack: batch.unitsPerPack, packLabel: batch.packLabel, unitLabel: batch.salesUnitLabel };

  return (
    <div className="p-3 bg-card border border-border rounded-xl shadow-xs text-[12px]">
      <div className="flex items-center gap-2 mb-1.5 font-semibold text-foreground">
        <Info className="w-4 h-4 text-primary-emphasis" />
        {batch.medicineName}
        {expiryNote && <span className={`font-bold ${expiryNote.tone}`}>· {expiryNote.text}</span>}
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-x-4 gap-y-1 tabular-nums">
        <Fact label="Rack" value={batch.rackLocation && batch.rackLocation !== '—' ? batch.rackLocation : 'Not set'} />
        <Fact label="Stock here" value={showQty(batch.stockQuantity, units)} />
        <Fact label="MRP" value={money(batch.mrp)} />
        <Fact
          label="Last sold at"
          value={
            insight?.lastSale
              ? `${money(insight.lastSale.unitPrice)} / ${unit}${
                  insight.lastSale.discountPercent ? ` −${insight.lastSale.discountPercent}%` : ''
                }`
              : insight
                ? 'Never sold'
                : '…'
          }
          hint={insight?.lastSale ? formatDate(insight.lastSale.soldAt) : undefined}
        />
        {patientId && (
          <Fact
            label="Last to this patient"
            value={
              insight?.lastSaleToPatient
                ? `${money(insight.lastSaleToPatient.unitPrice)} / ${unit}`
                : insight
                  ? 'Not before'
                  : '…'
            }
            hint={insight?.lastSaleToPatient ? formatDate(insight.lastSaleToPatient.soldAt) : undefined}
          />
        )}
        {insight && 'lastPurchase' in insight && (
          <Fact
            label="Last purchase rate"
            value={insight.lastPurchase ? `${money(insight.lastPurchase.unitCost)} / ${unit}` : 'Not bought yet'}
            hint={
              insight.lastPurchase
                ? [formatDate(insight.lastPurchase.receiptDate), insight.lastPurchase.supplierName]
                    .filter(Boolean)
                    .join(' · ')
                : undefined
            }
          />
        )}
      </dl>
    </div>
  );
}

function Fact({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="font-semibold text-foreground truncate" title={hint ? `${value} (${hint})` : value}>
        {value}
      </dd>
      {hint && <dd className="text-[10px] text-muted-foreground truncate">{hint}</dd>}
    </div>
  );
}
