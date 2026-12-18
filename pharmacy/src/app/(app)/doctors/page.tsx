'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, FileText, Loader2, Pill, Search, Stethoscope, Users } from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { doctorsApi, type DoctorProfile, type PrescriberOption } from '@/lib/pharmacyApi';
import { count, formatDate, money, showQty } from '@/lib/format';
import { useDebouncedLoadEffect, useLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { Detail, Figure, Panel, Table } from '@/components/ProfileParts';
import { permissionHelp } from '@/lib/permissionHelp';
import { inputClass } from '@/components/ui/form';
import { OutsideDoctorsPanel } from '@/components/OutsideDoctors';

/**
 * Doctors, as §8 asks for them: who prescribes, to whom, and what.
 *
 * The list is the clinic's own doctors — the pharmacy never keeps a copy,
 * because a copy drifts from the master the EMR maintains. So this screen
 * reads rather than edits: adding a doctor or correcting a registration
 * number is done in the EMR under Team → Staff, and shows up here.
 *
 * Same layout as Customers: find on the list, open for the whole profile.
 */
export default function DoctorsPage() {
  // `useSearchParams` needs a Suspense boundary in Next 16.
  return (
    <Suspense fallback={null}>
      <DoctorsScreen />
    </Suspense>
  );
}

function DoctorsScreen() {
  const { currentUser, hasAccess } = useRBAC();
  const canRead = hasAccess('CAN_CREATE_POS_BILL');

  const [doctors, setDoctors] = useState<PrescriberOption[]>([]);
  const [term, setTerm] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [profile, setProfile] = useState<DoctorProfile | null>(null);
  const [isOpening, setIsOpening] = useState(false);

  const load = useCallback(async () => {
    if (!canRead) return;
    setIsLoading(true);
    setDoctors(await doctorsApi.list());
    setIsLoading(false);
  }, [canRead]);

  useDebouncedLoadEffect(load, [load], 0);

  const shown = useMemo(() => {
    const needle = term.trim().toLowerCase();
    if (!needle) return doctors;
    return doctors.filter(
      (doctor) =>
        doctor.name.toLowerCase().includes(needle) ||
        (doctor.registrationNo ?? '').toLowerCase().includes(needle),
    );
  }, [doctors, term]);

  const open = useCallback(async (doctorId: string) => {
    setIsOpening(true);
    try {
      setProfile(await doctorsApi.profile(doctorId));
    } finally {
      setIsOpening(false);
    }
  }, []);

  // Opened from the top bar's search: `?doctorId=` goes straight to the profile.
  const searchParams = useSearchParams();
  const linkedDoctorId = searchParams.get('doctorId');
  // Clinic doctors come from the EMR; outside doctors are kept here.
  const tab = searchParams.get('tab') === 'outside' ? 'outside' : 'clinic';
  const router = useRouter();
  const pathname = usePathname();
  const setTab = (next: 'clinic' | 'outside') =>
    router.replace(next === 'outside' ? `${pathname}?tab=outside` : pathname, { scroll: false });
  const openLinked = useCallback(async () => {
    if (canRead && linkedDoctorId) await open(linkedDoctorId);
  }, [canRead, linkedDoctorId, open]);
  useLoadEffect(openLinked, [openLinked]);

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open the doctor list', currentUser?.role, [
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-lg font-bold text-foreground flex items-center gap-2">
          <Stethoscope className="w-5 h-5 text-info" />
          Doctors
        </h1>
        <p className="text-xs text-muted-foreground mt-0.5">
          Who prescribes the medicines you dispense: the clinic&apos;s own doctors, and doctors outside it.
        </p>
      </header>

      <nav className="flex flex-wrap gap-1.5" aria-label="Doctor lists">
        {(
          [
            { value: 'clinic', label: 'Clinic doctors' },
            { value: 'outside', label: 'Outside doctors' },
          ] as const
        ).map((entry) => (
          <button
            key={entry.value}
            onClick={() => {
              setProfile(null);
              setTab(entry.value);
            }}
            aria-pressed={entry.value === tab}
            className={`inline-flex h-8 items-center px-3 rounded-lg text-xs font-bold border transition-colors ${
              entry.value === tab
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card text-muted-foreground border-border hover:text-foreground'
            }`}
          >
            {entry.label}
          </button>
        ))}
      </nav>

      {tab === 'outside' ? (
        <OutsideDoctorsPanel canEdit={canRead} />
      ) : profile ? (
        <>
          <button
            onClick={() => setProfile(null)}
            className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to the list
          </button>
          <DoctorView profile={profile} />
        </>
      ) : (
        <div className="max-w-2xl space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              value={term}
              onChange={(event) => setTerm(event.target.value)}
              placeholder="Name or registration number"
              aria-label="Find a doctor"
              autoFocus
              className={`${inputClass} pl-9`}
            />
          </div>

          {isLoading ? (
            <p className="text-xs text-muted-foreground flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Loading doctors…
            </p>
          ) : shown.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {doctors.length === 0
                ? 'No clinic doctors on file yet. Add them in the EMR under Team → Staff.'
                : 'No doctor matches that.'}
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-xl border border-border bg-card">
              {shown.map((doctor) => (
                <li key={doctor.id}>
                  <button
                    onClick={() => void open(doctor.id)}
                    disabled={isOpening}
                    className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-muted disabled:opacity-60"
                  >
                    <span>
                      <span className="block text-sm font-medium text-foreground">{doctor.name}</span>
                      <span className="block text-[11px] text-muted-foreground tabular-nums">
                        {doctor.registrationNo ? `Reg. no. ${doctor.registrationNo}` : 'No registration number on file'}
                      </span>
                    </span>
                    <span className="text-[11px] font-bold text-info">Open</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {!isLoading && doctors.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              {count(doctors.length)} doctor{doctors.length === 1 ? '' : 's'}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function DoctorView({ profile }: { profile: DoctorProfile }) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-base font-bold text-foreground">{profile.doctor.name}</h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
          <Detail
            label="Registration no."
            value={profile.doctor.registrationNumber ?? '—'}
          />
        </dl>
        {!profile.doctor.registrationNumber && (
          <p className="mt-2 text-[11px] text-warning">
            No registration number on file. The Schedule H1 register needs one —
            add it to this doctor&apos;s staff record in the EMR.
          </p>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {profile.figures.map((figure) => (
          <Figure key={figure.key} figure={figure} />
        ))}
      </div>

      <Panel title="Recent bills" icon={FileText} rows={profile.bills.length}>
        <Table
          head={['Invoice', 'Date', 'Customer', 'Total']}
          rows={profile.bills.map((bill) => [
            bill.invoiceNumber ?? bill.code,
            formatDate(bill.invoiceDate ?? ''),
            bill.customerName ?? 'Walk-in',
            money(bill.totalAmount),
          ])}
        />
      </Panel>

      <Panel title="Patients" icon={Users} rows={profile.patients.length}>
        <Table
          head={['Patient', 'Bills', 'Value', 'Last seen']}
          rows={profile.patients.map((patient) => [
            patient.name,
            count(patient.bills),
            money(patient.value),
            formatDate(patient.lastSeen ?? ''),
          ])}
        />
      </Panel>

      <Panel title="Medicines prescribed" icon={Pill} rows={profile.medicines.length}>
        <Table
          head={['Medicine', 'Qty', 'Value']}
          rows={profile.medicines.map((line) => [
            line.medicineName,
            showQty(line.qty, { unitsPerPack: line.unitsPerPurchaseUnit, packLabel: line.purchaseUnitLabel, unitLabel: line.salesUnitLabel }),
            money(line.value),
          ])}
        />
      </Panel>
    </div>
  );
}
