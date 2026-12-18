"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { BloodBankErrorBanner } from "./blood-bank-ui";

/**
 * Loads one dashboard endpoint on its own, so a failing endpoint only affects
 * its own card. `refreshKey` lets the page reload every section at once, and a
 * response that arrives after a newer request has started is dropped.
 */
export function useDashboardSection<T>(
  fetcher: (bloodBankId?: string) => Promise<T>,
  bloodBankId: string | undefined,
  refreshKey: number,
) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const current = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetcher(bloodBankId);
      if (current === requestId.current) setData(result);
    } catch (caught) {
      if (current === requestId.current) {
        setError(caught instanceof Error ? caught.message : "Failed to load");
      }
    } finally {
      if (current === requestId.current) setLoading(false);
    }
  }, [fetcher, bloodBankId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  return { data, loading, error, reload: load };
}

export interface DashboardSectionState {
  loading: boolean;
  error: string | null;
  hasData: boolean;
  reload: () => void | Promise<void>;
}

/** Card with its own skeleton, error banner and retry. */
export function DashboardCard({
  title,
  description,
  state,
  skeletonHeight = "h-40",
  actions,
  children,
}: {
  title: string;
  description?: string;
  state: DashboardSectionState;
  skeletonHeight?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const showSkeleton = state.loading && !state.hasData;
  return (
    <section className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md dark:border-zinc-800 dark:bg-black">
      <div className="mb-3 flex items-start justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-2 text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            <span aria-hidden className="h-4 w-1 rounded-full bg-[var(--brand-primary)]" />
            {title}
          </h3>
          {description ? (
            <p className="text-xs text-gray-500 dark:text-zinc-400">{description}</p>
          ) : null}
        </div>
        <div className="flex items-center gap-1">{actions}</div>
      </div>
      {showSkeleton ? (
        <Skeleton className={`${skeletonHeight} w-full`} />
      ) : state.error && !state.hasData ? (
        <div className="space-y-2">
          <BloodBankErrorBanner message={state.error} />
          <Button variant="outline" size="sm" onClick={() => void state.reload()}>
            <RefreshCw className="h-3.5 w-3.5" /> Try again
          </Button>
        </div>
      ) : (
        <>
          {state.error ? <BloodBankErrorBanner message={state.error} /> : null}
          {children}
        </>
      )}
    </section>
  );
}
