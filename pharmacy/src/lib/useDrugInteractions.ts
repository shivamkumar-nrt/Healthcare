'use client';

import { useCallback, useMemo, useState } from 'react';
import { drugInteractionsApi, type FoundInteraction } from './drugInteractions';
import { useDebouncedLoadEffect } from './useLoadEffect';

/**
 * The interactions among the medicines on a bill, re-checked as the cart
 * changes. A failed check shows nothing: this is advice, and a missing warning
 * must never stop a bill from being made.
 */
export function useDrugInteractions(medicineIds: readonly string[]): FoundInteraction[] {
  const key = useMemo(() => [...new Set(medicineIds)].sort().join(','), [medicineIds]);
  const [found, setFound] = useState<FoundInteraction[]>([]);

  const load = useCallback(async () => {
    const ids = key ? key.split(',') : [];
    if (ids.length < 2) {
      setFound([]);
      return;
    }
    try {
      setFound(await drugInteractionsApi.check(ids));
    } catch {
      setFound([]);
    }
  }, [key]);

  useDebouncedLoadEffect(load, [load], 300);
  return found;
}
