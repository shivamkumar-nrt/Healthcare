'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  History,
  IndianRupee,
  Loader2,
  Package,
  Pill,
  RefreshCw,
  RotateCcw,
  Search,
  Truck,
} from 'lucide-react';
import { PatientTabs } from '@/components/PatientTabs';
import { useRBAC } from '@/lib/rbacStore';
import { profilesApi, type CustomerProfile } from '@/lib/pharmacyApi';
import { searchPatients, type PatientOption } from '@/lib/posTypes';
import { customerTimeline, TONE_BADGE, type TimelineKind } from '@/lib/stockCare';
import { count, formatDate, money } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { useTypeahead } from '@/lib/useTypeahead';
import { usePagedRows } from '@/lib/usePagination';
import { permissionHelp } from '@/lib/permissionHelp';
import Pagination from '@/components/Pagination';
import { PermissionNote } from '@/components/PermissionNote';
import { Detail, Figure } from '@/components/ProfileParts';
import { Notice, buttonClass, inputClass } from '@/components/ui/form';
import { clinicalAlertLine } from '@/lib/rxAlerts';

type KindFilter = 'all' | TimelineKind;

const KIND_ICONS: Record<TimelineKind, React.ComponentType<{ className?: string }>> = {
  Purchase: Package,
  Return: RotateCcw,
  Payment: IndianRupee,
  Refill: Pill,
  Delivery: Truck,
};

/**
 * Customer history — one patient's whole relationship with the pharmacy, as a
 * dated timeline and as the ledger behind it.
 *
 * Built on the same profile call as Customers, so the outstanding figure and
 * the bills that make it up are read together and agree. The patient is in
 * the URL so another screen can link straight to them.
 */
function CustomerHistoryScreen() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { currentUser, hasAccess } = useRBAC();

  // customers/:patientId/profile takes dispensing or sales-records (controller L662-665).
  const canRead = hasAccess('CAN_VIEW_PATIENT_LOGS');
  // Finding the patient is the patient directory's search (patients.controller L64).
  const canSearch = hasAccess('CAN_SEARCH_PATIENTS');

  const patientId = searchParams.get('patient');
  const openPatient = (id: string | null) => {
    const params = new URLSearchParams(searchParams.toString());
    if (id) params.set('patient', id);
    else params.delete('patient');
    const query = params.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
  };

  const [term, setTerm] = useState('');
  const { results: matches, isSearching } = useTypeahead<PatientOption>(term, (value) => searchPatients(value, 15), {
    enabled: canRead && canSearch && !patientId,
  });

  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const load = useCallback(async () => {
    if (!canRead || !patientId) {
      setProfile(null);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      setProfile(await profilesApi.customer(patientId));
    } catch (loadError) {
      setProfile(null);
      setError(loadError instanceof Error ? loadError.message : 'Could not open this customer.');
    } finally {
      setIsLoading(false);
    }
  }, [canRead, patientId]);

  useLoadEffect(load, [load, version]);

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open customer history', currentUser?.role, [
          'tenant:nav.pharmacy.sales-records:read',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-info/10 border border-info/30 rounded-xl text-info-emphasis">
            <History className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Patients</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Every purchase, return, payment, refill and delivery for one patient, newest first.
            </p>
          </div>
        </div>
        {patientId && (
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => openPatient(null)} className={buttonClass.secondary}>
              <ArrowLeft className="w-4 h-4" /> Another patient
            </button>
            <button onClick={() => setVersion((value) => value + 1)} className={buttonClass.secondary}>
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
          </div>
        )}
      </div>

      <PatientTabs active="timeline" patientId={patientId} />

      {!patientId ? (
        canSearch ? (
          <div className="max-w-2xl space-y-3">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                value={term}
                onChange={(event) => setTerm(event.target.value)}
                placeholder="Name, patient number or mobile"
                aria-label="Find a customer"
                autoFocus
                className={`${inputClass} pl-9`}
              />
            </div>
            {isSearching && (
              <p className="text-xs text-muted-foreground flex items-center gap-2">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Searching…
              </p>
            )}
            {!isSearching && term.trim().length >= 2 && matches.length === 0 && (
              <p className="text-xs text-muted-foreground">
                No registered patient matches that. A walk-in has no history to show — there is nothing to key it on.
              </p>
            )}
            {matches.length > 0 && (
              <ul className="divide-y divide-border rounded-xl border border-border bg-card">
                {matches.map((patient) => (
                  <li key={patient.id}>
                    <button
                      onClick={() => openPatient(patient.id)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-muted"
                    >
                      <span>
                        <span className="block text-sm font-medium text-foreground">{patient.fullName}</span>
                        <span className="block text-[11px] text-muted-foreground tabular-nums">
                          {patient.patientNumber ?? '—'}
                          {patient.phone ? ` · ${patient.phone}` : ''}
                        </span>
                      </span>
                      <span className="text-[11px] font-bold text-info">Open</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : (
          <PermissionNote>
            {permissionHelp('search patients', currentUser?.role, ['tenant:patient.registration:search'])}
          </PermissionNote>
        )
      ) : isLoading && !profile ? (
        <p className="text-sm text-muted-foreground flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading the customer…
        </p>
      ) : error ? (
        <Notice tone="danger">{error}</Notice>
      ) : profile ? (
        <HistoryView profile={profile} />
      ) : null}
    </div>
  );
}

function HistoryView({ profile }: { profile: CustomerProfile }) {
  const customer = profile.customer;
  const asText = (value: unknown) => (value === null || value === undefined || value === '' ? '—' : String(value));

  const [kind, setKind] = useState<KindFilter>('all');
  const events = useMemo(() => customerTimeline(profile), [profile]);
  const shown = useMemo(() => (kind === 'all' ? events : events.filter((event) => event.kind === kind)), [events, kind]);
  const paged = usePagedRows(shown, kind);

  const kindCounts = useMemo(() => {
    const counts = new Map<TimelineKind, number>();
    for (const event of events) counts.set(event.kind, (counts.get(event.kind) ?? 0) + 1);
    return counts;
  }, [events]);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-base font-bold text-foreground">{asText(customer.name)}</h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
          <Detail label="Patient no." value={asText(customer.code)} />
          <Detail label="Mobile" value={asText(customer.mobile)} />
          <Detail label="Gender" value={asText(customer.gender)} />
          <Detail label="City" value={asText(customer.city)} />
        </dl>
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {profile.figures.map((figure) => (
          <Figure key={figure.key} figure={figure} />
        ))}
      </div>

      {clinicalAlertLine(profile.clinicalAlerts) && (
        <Notice tone="danger" className="font-medium">
          {clinicalAlertLine(profile.clinicalAlerts)}
        </Notice>
      )}

      {profile.account.outstanding > 0 && (
        <Notice tone="warning" icon={AlertTriangle} className="font-medium">
          {money(profile.account.outstanding)} outstanding
          {profile.account.oldestDueDays !== null && `, oldest ${count(profile.account.oldestDueDays)} days old`}
          {profile.account.walletBalance > 0 &&
            ` · ${money(profile.account.walletBalance)} advance held, net ${money(profile.account.netPosition)}`}
        </Notice>
      )}

      <div className="glass-panel rounded-2xl overflow-hidden border border-border">
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-3 border-b border-border">
          {(['all', 'Purchase', 'Return', 'Payment', 'Refill', 'Delivery'] as const).map((option) => {
            const selected = kind === option;
            const total = option === 'all' ? events.length : (kindCounts.get(option) ?? 0);
            return (
              <button
                key={option}
                type="button"
                aria-pressed={selected}
                onClick={() => setKind(option)}
                className={`h-8 rounded-full border px-3 text-[12px] font-medium transition-all ${
                  selected ? 'border-primary/40 bg-primary/10 text-primary' : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                {option === 'all' ? 'Everything' : option} <span className="tabular-nums">{count(total)}</span>
              </button>
            );
          })}
        </div>
        {paged.pageRows.length === 0 ? (
          <p className="px-4 py-10 text-center text-xs text-muted-foreground">Nothing recorded yet.</p>
        ) : (
          <ol className="divide-y divide-border">
            {paged.pageRows.map((event) => {
              const Icon = KIND_ICONS[event.kind];
              return (
                <li key={event.key} className="flex items-start gap-3 px-4 py-3">
                  <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${TONE_BADGE[event.tone]}`}>
                    <Icon className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">{event.kind}</span>
                      <span className="text-sm font-semibold text-foreground truncate">{event.title}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">{event.detail || '—'}</div>
                  </div>
                  <div className="text-right shrink-0">
                    {event.amount !== null && (
                      <div className="text-sm font-bold tabular-nums text-foreground">{money(event.amount)}</div>
                    )}
                    <div className="text-[11px] tabular-nums text-muted-foreground">
                      {event.date ? formatDate(event.date) : 'No date'}
                    </div>
                  </div>
                </li>
              );
            })}
          </ol>
        )}
        <Pagination
          page={paged.page}
          pageSize={paged.pageSize}
          total={paged.total}
          onPageChange={paged.setPage}
          onPageSizeChange={paged.setPageSize}
          noun="entries"
        />
      </div>
    </div>
  );
}

export default function CustomerHistoryPage() {
  return (
    <Suspense fallback={<div className="text-xs text-muted-foreground">Loading the timeline…</div>}>
      <CustomerHistoryScreen />
    </Suspense>
  );
}
