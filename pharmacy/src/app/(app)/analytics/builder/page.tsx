'use client';

import React, { Suspense } from 'react';
import { ReportBuilder } from '@/components/analytics/ReportBuilder';

/** Reports & Analytics → Custom Report Builder. `?report=<id>` opens a saved one. */
export default function ReportBuilderPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading report builder…</div>}>
      <ReportBuilder />
    </Suspense>
  );
}
