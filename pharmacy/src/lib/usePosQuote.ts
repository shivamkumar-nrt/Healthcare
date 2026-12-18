'use client';

import { useEffect, useMemo, useState } from 'react';
import { posApi } from './pharmacyApi';
import type { BilledItem } from './posTypes';
import { PosQuote, quoteKey, quoteRequestFor } from './posQuote';

interface QuoteState {
  key: string;
  quote: PosQuote | null;
  error: string | null;
}

export interface PosQuoteStatus {
  /** The server's pricing of exactly this cart, or null while it is not known. */
  quote: PosQuote | null;
  /** A quote for this cart has been asked for and has not come back. */
  isPending: boolean;
  /** The server refused to price this cart; the message says why. */
  error: string | null;
}

/**
 * Keeps a server quote in step with the cart.
 *
 * Debounced, because a quantity typed as "12" is two edits. The key ties each
 * answer to the cart it priced, so a slow reply for an older cart is dropped
 * instead of being shown against the current one.
 */
export function usePosQuote(
  items: BilledItem[],
  options: { branchId?: string | null; enabled: boolean; delayMs?: number; billDiscountPercent?: number },
): PosQuoteStatus {
  const { branchId, enabled, delayMs = 250, billDiscountPercent = 0 } = options;
  const request = useMemo(
    () => quoteRequestFor(items, branchId, billDiscountPercent),
    [items, branchId, billDiscountPercent],
  );
  const key = quoteKey(request);
  const [state, setState] = useState<QuoteState | null>(null);

  useEffect(() => {
    if (!enabled || request.items.length === 0) return;
    let active = true;
    const handle = window.setTimeout(() => {
      void (async () => {
        try {
          const quote = await posApi.quote(request);
          if (active) setState({ key, quote, error: null });
        } catch (error) {
          if (active) {
            setState({
              key,
              quote: null,
              error: error instanceof Error ? error.message : 'The bill could not be priced.',
            });
          }
        }
      })();
    }, delayMs);

    return () => {
      active = false;
      window.clearTimeout(handle);
    };
    // `key` is the serialised `request`; it is the dependency that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, delayMs]);

  const current = state && state.key === key ? state : null;
  const hasCart = enabled && request.items.length > 0;
  return {
    quote: hasCart ? (current?.quote ?? null) : null,
    isPending: hasCart && current === null,
    error: hasCart ? (current?.error ?? null) : null,
  };
}
