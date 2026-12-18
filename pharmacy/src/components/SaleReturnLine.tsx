import React from 'react';
import { saleReturnLine } from '@/lib/salesDelivery';
import type { PosSale } from '@/lib/pharmacyApi';

/** The small line under a bill's amount once something has come back on it. */
export function SaleReturnLine({ sale }: { sale: PosSale }) {
  const line = saleReturnLine(sale);
  if (!line) return null;
  return (
    <>
      <span className="block text-[11px] font-normal text-muted-foreground whitespace-nowrap" title={line.title}>
        {line.text}
      </span>
      {line.items && (
        <span
          className="ml-auto block max-w-56 truncate text-[11px] font-normal text-muted-foreground"
          title={line.items}
        >
          {line.items}
        </span>
      )}
    </>
  );
}
