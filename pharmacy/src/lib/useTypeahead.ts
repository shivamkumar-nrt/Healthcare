'use client';

import { useEffect, useState } from 'react';

/**
 * A debounced lookup for a text box.
 *
 * Two things this gets right that a hand-rolled effect usually does not: a
 * response that arrives after the operator has typed on is discarded rather
 * than replacing fresher results, and a term that is too short simply has no
 * results rather than needing to be cleared - so the last search does not
 * flash back when the box is emptied.
 */
export function useTypeahead<T>(
  term: string,
  fetcher: (term: string) => Promise<T[]>,
  options: { minLength?: number; delayMs?: number; enabled?: boolean } = {},
): { results: T[]; isSearching: boolean } {
  const { minLength = 2, delayMs = 250, enabled = true } = options;
  const trimmed = term.trim();
  const isActive = enabled && trimmed.length >= minLength;

  const [state, setState] = useState<{ term: string; results: T[] }>({ term: '', results: [] });
  const [isSearching, setIsSearching] = useState(false);

  useEffect(() => {
    if (!isActive) return;

    let live = true;
    const handle = window.setTimeout(() => {
      void (async () => {
        if (!live) return;
        setIsSearching(true);
        try {
          const results = await fetcher(trimmed);
          if (live) setState({ term: trimmed, results });
        } finally {
          if (live) setIsSearching(false);
        }
      })();
    }, delayMs);

    return () => {
      live = false;
      window.clearTimeout(handle);
    };
    // `fetcher` is expected to be stable or cheap to recreate; the term is what
    // drives the search.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trimmed, isActive, delayMs]);

  // Results belong to the term they were fetched for. Anything else is stale,
  // and showing it under a different query is worse than showing nothing.
  return {
    results: isActive && state.term === trimmed ? state.results : [],
    isSearching: isActive && isSearching,
  };
}
