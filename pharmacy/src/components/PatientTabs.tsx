'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';

export type PatientTab = 'overview' | 'timeline' | 'medicines' | 'dues';

/**
 * Patients › one patient, four views. Each tab is its own screen (the profile,
 * the dated timeline, the medicines taken, the ledger), linked so the patient
 * picked on one stays picked on the next.
 */
export function patientTabHref(tab: PatientTab, patientId: string | null): string {
  const id = patientId ? encodeURIComponent(patientId) : '';
  switch (tab) {
    case 'overview':
      return id ? `/customers?patientId=${id}` : '/customers';
    case 'timeline':
      return id ? `/customer-history?patient=${id}` : '/customer-history';
    case 'medicines':
      return id ? `/patient-medicines?patient=${id}` : '/patient-medicines';
    case 'dues':
      return id ? `/khata?patient=${id}` : '/khata';
  }
}

/**
 * `leaves`: the tab opens another section's screen (the ledger is in
 * Accounts). It is named as that screen is and carries the leave-arrow, so
 * landing somewhere else is never a surprise.
 */
const TABS: ReadonlyArray<{ tab: PatientTab; label: string; leaves?: boolean }> = [
  { tab: 'overview', label: 'Overview' },
  { tab: 'timeline', label: 'Timeline' },
  { tab: 'medicines', label: 'Medicines' },
  { tab: 'dues', label: 'Patient Ledger', leaves: true },
];

export function PatientTabs({ active, patientId }: { active: PatientTab; patientId: string | null }) {
  const { hasAccess } = useRBAC();
  // Dues is the accounts ledger, read on its own grant.
  const shown = TABS.filter((entry) => entry.tab !== 'dues' || hasAccess('CAN_VIEW_ACCOUNTING'));
  return (
    <nav className="flex flex-wrap gap-1.5" aria-label="Patient views">
      {shown.map(({ tab, label, leaves }) => (
        <Link
          key={tab}
          href={patientTabHref(tab, patientId)}
          aria-current={tab === active ? 'page' : undefined}
          title={leaves ? `Opens ${label} in Accounts` : undefined}
          className={`inline-flex h-8 items-center gap-1 px-3 rounded-lg text-xs font-bold border transition-colors ${
            tab === active
              ? 'bg-primary text-primary-foreground border-primary'
              : 'bg-card text-muted-foreground border-border hover:text-foreground'
          }`}
        >
          {label}
          {leaves && <ArrowUpRight className="h-3.5 w-3.5" aria-label="opens another page" />}
        </Link>
      ))}
    </nav>
  );
}
