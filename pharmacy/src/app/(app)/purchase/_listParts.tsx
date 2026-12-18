'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { inputClass } from '@/components/ui/form';
import type { SupplierOption } from './orders/purchaseParts';

/**
 * Small pieces the purchase and reorder lists share now that they are drawn
 * with the shared `DataTable`: the supplier dropdown's options, a from / to
 * pair sized for `DataTableToolbar`, and the failed-read message with its
 * retry, shown where the rows would be.
 */

/** The supplier filter's options: "all" first, then each supplier as the pickers name it. */
export function supplierFilterOptions(
  suppliers: readonly SupplierOption[],
  allLabel = 'All suppliers',
): Array<{ value: string; label: string }> {
  return [
    { value: '', label: allLabel },
    ...suppliers.map((option) => ({
      value: option.id,
      label: option.code ? `${option.name} (${option.code})` : option.name,
    })),
  ];
}

/** From / to dates inside a `DataTableToolbar`. */
export function ToolbarDateRange({
  from,
  to,
  onFrom,
  onTo,
}: {
  from: string;
  to: string;
  onFrom: (value: string) => void;
  onTo: (value: string) => void;
}) {
  return (
    <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
      <input
        type="date"
        value={from}
        max={to || undefined}
        onChange={(event) => onFrom(event.target.value)}
        aria-label="From date"
        className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
      />
      to
      <input
        type="date"
        value={to}
        min={from || undefined}
        onChange={(event) => onTo(event.target.value)}
        aria-label="To date"
        className={`${inputClass} h-9 w-36 text-[13px] tabular-nums`}
      />
    </div>
  );
}

/** A list that could not be read, in the words of the error, with a retry. */
export function ListError({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <span className="inline-flex flex-col items-center gap-2 text-danger-emphasis">
      <span className="inline-flex items-center gap-2">
        <AlertTriangle className="w-4 h-4" /> {error}
      </span>
      {onRetry && (
        <button type="button" onClick={onRetry} className="font-bold text-foreground underline underline-offset-2">
          Try again
        </button>
      )}
    </span>
  );
}
