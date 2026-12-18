'use client';

import { useEffect } from 'react';

/**
 * Runs a loader on mount and whenever it changes, and stops caring once the
 * screen has moved on.
 *
 * The `active` guard is not ceremony: without it a filter changed twice in
 * quick succession can have the first, slower response land after the second
 * and put stale rows on screen. It also keeps the loader from starting at all
 * when the effect is torn down in the same tick, which React's strict mode
 * does on every mount in development.
 */
export function useLoadEffect(load: () => Promise<unknown>, deps: readonly unknown[]): void {
  useEffect(() => {
    let active = true;

    const run = async () => {
      if (!active) return;
      await load();
    };

    void run();

    return () => {
      active = false;
    };
    // The caller owns the dependency list; `load` is expected to be memoised.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

/**
 * The same, delayed — for anything driven by typing, where firing on every
 * keystroke means a request per character.
 */
export function useDebouncedLoadEffect(
  load: () => Promise<unknown>,
  deps: readonly unknown[],
  delayMs = 250,
): void {
  useEffect(() => {
    let active = true;

    const handle = window.setTimeout(() => {
      void (async () => {
        if (!active) return;
        await load();
      })();
    }, delayMs);

    return () => {
      active = false;
      window.clearTimeout(handle);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}
