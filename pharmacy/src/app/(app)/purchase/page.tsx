'use client';

import React, { Suspense } from 'react';
import PurchaseEntry from '@/components/PurchaseEntry';

// PurchaseEntry reads `?tab=` to choose between entry and return, and a
// component using useSearchParams needs a Suspense boundary above it.
export default function PurchasePage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading purchase entry…</div>}>
      <PurchaseEntry />
    </Suspense>
  );
}
