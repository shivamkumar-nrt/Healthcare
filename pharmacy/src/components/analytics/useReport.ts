'use client';

import { useCallback, useRef, useState } from 'react';
import { ApiError } from '@/lib/http';
import { useDebouncedLoadEffect } from '@/lib/useLoadEffect';

export interface ReportState<T> {
  data: T | null;
  error: string | null;
  isLoading: boolean;
}

const IDLE = { data: null, error: null, isLoading: false } as const;

/** What to say when a read fails, in the operator's words. */
export function describeReadError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.isForbidden) return 'Your role may not open this report.';
    if (error.status === 0) return error.message;
    return error.message || `The report could not be built (${error.status}).`;
  }
  return 'The report could not be loaded.';
}

/**
 * One panel's read: loading, the answer, or why there is none.
 *
 * `key` stands for everything the read depends on (dates, branch, grouping),
 * folded into one string; a change starts a fresh read. A slower earlier
 * response that lands after a newer one is dropped, so a filter changed twice
 * quickly never paints the first answer over the second.
 *
 * `enabled: false` (the role may not use this read) makes no request at all.
 */
export function useReport<T>(
  enabled: boolean,
  fetcher: () => Promise<T>,
  key: string,
): ReportState<T> & { reload: () => Promise<void> } {
  const [state, setState] = useState<ReportState<T>>(() =>
    enabled ? { data: null, error: null, isLoading: true } : IDLE,
  );
  const sequence = useRef(0);

  const load = useCallback(async () => {
    sequence.current += 1;
    const id = sequence.current;
    if (!enabled) {
      setState(IDLE);
      return;
    }
    setState((current) => ({ ...current, isLoading: true, error: null }));
    try {
      const data = await fetcher();
      if (id === sequence.current) setState({ data, error: null, isLoading: false });
    } catch (error) {
      if (id === sequence.current) {
        setState({ data: null, error: describeReadError(error), isLoading: false });
      }
    }
    // `fetcher` is rebuilt every render; `key` is what it depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, key]);

  useDebouncedLoadEffect(load, [load], 200);

  return { ...state, reload: load };
}
