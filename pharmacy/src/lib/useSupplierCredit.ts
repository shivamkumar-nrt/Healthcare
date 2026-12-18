'use client';

import { useCallback, useState } from 'react';
import { purchaseApi } from './pharmacyApi';
import { creditBreachMessage } from './supplierCredit';
import { useDebouncedLoadEffect } from './useLoadEffect';

/**
 * The credit-limit warning for an order being drafted, re-checked as the
 * supplier or the total changes. A failed check shows nothing: the limit is
 * advice, and a missing warning must never stop an order being saved.
 */
export function useSupplierCreditWarning(supplierId: string, orderTotal: number): string | null {
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!supplierId) {
      setMessage(null);
      return;
    }
    try {
      setMessage(creditBreachMessage(await purchaseApi.getSupplierCreditExposure(supplierId, orderTotal)));
    } catch {
      setMessage(null);
    }
  }, [supplierId, orderTotal]);

  useDebouncedLoadEffect(load, [load], 400);
  return message;
}
