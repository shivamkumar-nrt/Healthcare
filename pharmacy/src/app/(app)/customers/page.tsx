'use client';

import React, { Suspense, useCallback, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  IndianRupee,
  Loader2,
  Package,
  Pill,
  RotateCcw,
  Truck,
  User,
} from 'lucide-react';
import { PatientTabs } from '@/components/PatientTabs';
import { PatientsList } from '@/components/PatientsList';
import { useRBAC } from '@/lib/rbacStore';
import { profilesApi, type CustomerProfile } from '@/lib/pharmacyApi';
import { count, formatDate, money, showQty } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { PermissionNote } from '@/components/PermissionNote';
import { Detail, Figure, Panel, Table } from '@/components/ProfileParts';
import { permissionHelp } from '@/lib/permissionHelp';
import { Notice } from '@/components/ui/form';
import { clinicalAlertLine } from '@/lib/rxAlerts';

/**
 * A customer, as §7 asks for them: "not simply a name attached to an invoice".
 *
 * Search on the left, the whole relationship on the right — purchases, what
 * they have taken, returns, payments, what they owe and how old it is, the
 * advance the clinic holds for them, refills and deliveries.
 *
 * One call fills all of it. The alternative — a request per panel — lets the
 * outstanding total and the bills that produce it be fetched a second apart,
 * and a reader looking at two numbers that disagree has no way to tell which
 * one is stale.
 */
export default function CustomersPage() {
  // `useSearchParams` needs a Suspense boundary in Next 16.
  return (
    <Suspense fallback={null}>
      <CustomersScreen />
    </Suspense>
  );
}

function CustomersScreen() {
  const { currentUser, hasAccess } = useRBAC();
  // The same key the route checks: patient purchase history.
  const canRead = hasAccess('CAN_VIEW_PATIENT_LOGS');

  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  const open = useCallback(async (patientId: string) => {
    setIsLoading(true);
    try {
      setProfile(await profilesApi.customer(patientId));
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Opened from the top bar's search: `?patientId=` goes straight to the profile.
  const linkedPatientId = useSearchParams().get('patientId');
  const openLinked = useCallback(async () => {
    if (canRead && linkedPatientId) await open(linkedPatientId);
  }, [canRead, linkedPatientId, open]);
  useLoadEffect(openLinked, [openLinked]);

  if (!canRead) {
    return (
      <PermissionNote>
        {permissionHelp('open a customer', currentUser?.role, [
          'tenant:nav.pharmacy.sales-records:read',
          'tenant:pharmacy.dispensing:issue',
        ])}
      </PermissionNote>
    );
  }

  return (
    <div className="space-y-5">
      <div className="glass-panel p-5 rounded-2xl border border-border bg-card flex items-center gap-3">
        <div className="p-2.5 bg-info/10 border border-info/30 rounded-xl text-info-emphasis">
          <User className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-foreground">Patients</h1>
          <p className="text-xs text-muted-foreground mt-0.5">
            Everyone billed at the pharmacy. Open one for everything they have bought, returned, paid and
            still owe.
          </p>
        </div>
      </div>

      <PatientTabs active="overview" patientId={profile ? String(profile.customer.id ?? '') || null : linkedPatientId} />

      {profile ? (
        <>
          <button
            onClick={() => setProfile(null)}
            className="flex items-center gap-1.5 text-xs font-bold text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to the list
          </button>
          <CustomerView profile={profile} />
        </>
      ) : (
        <>
          {isLoading && (
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Opening the patient…
            </p>
          )}
          <PatientsList onOpen={(patientId) => void open(patientId)} />
        </>
      )}
    </div>
  );
}

function CustomerView({ profile }: { profile: CustomerProfile }) {
  const customer = profile.customer;
  const asText = (value: unknown) =>
    value === null || value === undefined || value === '' ? '—' : String(value);

  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-4">
        <h2 className="text-base font-bold text-foreground">
          {asText(customer.name)}
        </h2>
        <dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-4">
          <Detail label="Patient no." value={asText(customer.code)} />
          <Detail label="Mobile" value={asText(customer.mobile)} />
          <Detail label="Alternate" value={asText(customer.alternateMobile)} />
          <Detail label="Email" value={asText(customer.email)} />
          <Detail label="Gender" value={asText(customer.gender)} />
          <Detail label="Date of birth" value={asText(customer.dateOfBirth)} />
          <Detail
            label="Address"
            value={[customer.address, customer.city, customer.pincode]
              .filter(Boolean)
              .join(', ') || '—'}
          />
          <Detail
            label="WhatsApp"
            value={customer.whatsappConsent ? 'Consented' : 'No consent'}
          />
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
          {profile.account.oldestDueDays !== null &&
            `, oldest ${count(profile.account.oldestDueDays)} days old`}
          {profile.account.walletBalance > 0 &&
            ` · ${money(profile.account.walletBalance)} advance held, net ${money(profile.account.netPosition)}`}
        </Notice>
      )}

      <Panel title="Purchases" icon={Package} rows={profile.bills.length}>
        <Table
          head={['Invoice', 'Date', 'Lines', 'Total', 'Paid', 'Due', 'Status']}
          rows={profile.bills.map((bill) => [
            String(bill.invoiceNumber ?? bill.code ?? ''),
            formatDate(String(bill.invoiceDate ?? '')),
            count(Number(bill.itemCount ?? 0)),
            money(Number(bill.totalAmount ?? 0)),
            money(Number(bill.paidAmount ?? 0)),
            money(Number(bill.dueAmount ?? 0)),
            String(bill.paymentStatus ?? ''),
          ])}
        />
      </Panel>

      <Panel title="Medicines taken" icon={Pill} rows={profile.medicines.length}>
        <Table
          head={['Medicine', 'Units', 'Times', 'Last bought']}
          rows={profile.medicines.map((line) => [
            String(line.medicineName ?? ''),
            // No-break spaces keep "3 strips + 5 tablets" on one line in the shared table.
            showQty(Number(line.totalQty ?? 0), {
              unitsPerPack: line.unitsPerPurchaseUnit,
              packLabel: String(line.purchaseUnitLabel ?? ''),
              unitLabel: String(line.salesUnitLabel ?? ''),
            }).replace(/ /g, ' '),
            count(Number(line.timesBought ?? 0)),
            formatDate(String(line.lastBoughtOn ?? '')),
          ])}
        />
      </Panel>

      <Panel title="Returns" icon={RotateCcw} rows={profile.returns.length}>
        <Table
          head={['Credit note', 'Date', 'Value', 'Refunded', 'Set against due']}
          rows={profile.returns.map((note) => [
            String(note.noteNumber ?? ''),
            formatDate(String(note.noteDate ?? '')),
            money(Number(note.totalAmount ?? 0)),
            money(Number(note.refundedAmount ?? 0)),
            money(Number(note.adjustedAgainstDueAmount ?? 0)),
          ])}
        />
      </Panel>

      <Panel title="Payments" icon={IndianRupee} rows={profile.payments.length}>
        <Table
          head={['Method', 'Amount', 'Kind', 'Taken on']}
          rows={profile.payments.map((tender) => [
            String(tender.method ?? ''),
            money(Number(tender.amount ?? 0)),
            String(tender.entryType ?? 'Sale'),
            formatDate(String(tender.collectedOn ?? tender.createdAt ?? '')),
          ])}
        />
      </Panel>

      <Panel title="Refills" icon={Pill} rows={profile.refills.length}>
        <Table
          head={['Medicine', 'Runs out', 'Status']}
          rows={profile.refills.map((refill) => [
            String(refill.medicineName ?? ''),
            formatDate(String(refill.runOutDate ?? '')),
            String(refill.status ?? ''),
          ])}
        />
      </Panel>

      <Panel title="Deliveries" icon={Truck} rows={profile.deliveries.length}>
        <Table
          head={['Reference', 'Status', 'Scheduled', 'Courier']}
          rows={profile.deliveries.map((delivery) => [
            String(delivery.code ?? ''),
            String(delivery.status ?? ''),
            formatDate(String(delivery.scheduledFor ?? '')),
            String(delivery.courier ?? '—'),
          ])}
        />
      </Panel>
    </div>
  );
}
