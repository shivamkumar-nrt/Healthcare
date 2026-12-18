'use client';

import React, { Suspense, useCallback, useEffect } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import SalesPOSView, { type CounterTab } from '@/components/SalesPOSView';
import { useRBAC } from '@/lib/rbacStore';

/** `?tab=` values the menu links to; anything else is the billing screen. */
function tabFrom(value: string | null): CounterTab {
  return value === 'RETURN' || value === 'RX' || value === 'RECENT' ? value : 'POS';
}

function PosScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const tab = tabFrom(searchParams.get('tab'));
  const { setIsSidebarCollapsed } = useRBAC();

  // The counter wants the whole width: the menu folds to its icons on the way
  // in and goes back to how it was on the way out. It can still be opened.
  useEffect(() => {
    let wasCollapsed = false;
    setIsSidebarCollapsed((prev) => {
      wasCollapsed = prev;
      return true;
    });
    return () => setIsSidebarCollapsed(wasCollapsed);
  }, [setIsSidebarCollapsed]);

  // The tab lives in the URL, so the menu's Sales Return and Pending
  // Prescriptions links land on it and highlight while it is open.
  const changeTab = useCallback(
    (next: CounterTab) => {
      router.replace(next === 'POS' ? pathname : `${pathname}?tab=${next}`, { scroll: false });
    },
    [router, pathname],
  );

  return (
    <SalesPOSView
      tab={tab}
      onTabChange={changeTab}
      prefill={{
        patientId: searchParams.get('patientId'),
        prescriptionId: searchParams.get('prescriptionId'),
        consultationId: searchParams.get('consultationId'),
        // From the Sale Register's "Raise a return": the bill to open.
        returnBill: tab === 'RETURN' ? searchParams.get('bill') : null,
      }}
    />
  );
}

export default function POSPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading the counter…</div>}>
      <PosScreen />
    </Suspense>
  );
}
