'use client';

import React, { Suspense, useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ColumnDef } from '@tanstack/react-table';
import {
  AlertTriangle,
  Coins,
  CreditCard,
  History,
  Lock,
  User,
} from 'lucide-react';
import { useRBAC } from '@/lib/rbacStore';
import { useToast } from '@/lib/toast';
import { posApi, reportsApi, type PosSale } from '@/lib/pharmacyApi';
import { count, formatDate, formatDateTime, money, todayIso } from '@/lib/format';
import { useLoadEffect } from '@/lib/useLoadEffect';
import { usePagedRows } from '@/lib/usePagination';
import Pagination from '@/components/Pagination';
import { DataTable, DataTableToolbar } from '@/components/ui/DataTable';
import { PermissionNote } from '@/components/PermissionNote';
import { permissionHelp } from '@/lib/permissionHelp';
import { Affix, Field, Notice, buttonClass, inputClass, smallButtonClass } from '@/components/ui/form';
import PosCollectDueModal from '@/components/PosCollectDueModal';

interface CreditBill {
  saleId: string;
  invoiceNumber: string;
  invoiceDate: string;
  totalAmount: number;
  paidAmount: number;
  outstanding: number;
  ageDays: number;
}

interface CreditRow {
  key: string;
  patientId: string | null;
  customerName: string;
  customerMobile: string | null;
  billCount: number;
  outstanding: number;
  oldestInvoiceDate: string;
  oldestDays: number;
  buckets: { current: number; days30: number; days60: number; days90Plus: number };
  bills: CreditBill[];
}

interface CreditLedger {
  asOf: string;
  rows: CreditRow[];
  totals: {
    customers: number;
    bills: number;
    outstanding: number;
    current: number;
    days30: number;
    days60: number;
    days90Plus: number;
  };
}

interface WalletEntry {
  id: string;
  amount: number;
  reference?: string | null;
  note?: string | null;
  createdAt: string;
}

const NO_BILLS: CreditBill[] = [];
const NO_WALLET_ENTRIES: WalletEntry[] = [];

/**
 * What customers owe, aged.
 *
 * Ageing runs from the invoice date, never from the last payment: somebody
 * paying a hundred a month against five thousand has not made the debt newer,
 * and a ledger that pretends otherwise hides the collection problem.
 */
export default function KhataPage() {
  // `useSearchParams` needs a Suspense boundary in Next 16.
  return (
    <Suspense fallback={null}>
      <KhataScreen />
    </Suspense>
  );
}

function KhataScreen() {
  const { activeBranch, currentUser, hasAccess } = useRBAC();
  // Opened from a patient's Dues tab: that patient's row is selected.
  const linkedPatientId = useSearchParams().get('patient');
  const toast = useToast();
  const canView = hasAccess('CAN_VIEW_ACCOUNTING');
  // Reading the ledger and posting money to it are separate grants.
  const canRecord = hasAccess('CAN_RECORD_PAYMENTS');
  // Money against one bill is a due collection, the counter's own grant -
  // the same as "Collect due" on the invoices register.
  const canCollect = hasAccess('CAN_CREATE_POS_BILL');
  const [collecting, setCollecting] = useState<PosSale | null>(null);

  const [ledger, setLedger] = useState<CreditLedger | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [asOf, setAsOf] = useState(todayIso());
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const [wallet, setWallet] = useState<{ balance: number; entries: WalletEntry[] } | null>(null);
  const [amount, setAmount] = useState('');
  const [reference, setReference] = useState('');
  const [isRecording, setIsRecording] = useState(false);

  const load = useCallback(async () => {
    if (!canView) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    const data = await reportsApi.patientCredit({
      asOf,
      ...(activeBranch.branchId ? { branchId: activeBranch.branchId } : {}),
    });
    setLedger((data as unknown as CreditLedger) ?? null);
    setIsLoading(false);
  }, [canView, asOf, activeBranch.branchId]);

  useLoadEffect(load, [load]);

  const rows = useMemo(() => {
    const all = ledger?.rows ?? [];
    const term = searchTerm.trim().toLowerCase();
    if (!term) return all;
    return all.filter(
      (row) =>
        row.customerName.toLowerCase().includes(term) ||
        (row.customerMobile ?? '').includes(term),
    );
  }, [ledger, searchTerm]);

  const paged = usePagedRows(rows, `${asOf}|${activeBranch.branchId ?? ''}|${searchTerm.trim()}`);
  // Until someone is picked, the detail follows the first customer on the
  // page being looked at, not the first on page 1.
  const selected =
    rows.find((row) => row.key === selectedKey) ??
    // A linked patient with nothing owed is not on the list; another
    // patient's ledger in their place would read as theirs.
    (linkedPatientId && !selectedKey
      ? (rows.find((row) => row.patientId === linkedPatientId) ?? null)
      : (paged.pageRows[0] ?? null));
  const bills = usePagedRows(selected?.bills ?? NO_BILLS, selected?.key ?? null, 10);

  const selectedRowKey = selected?.key ?? null;

  const isFiltered = searchTerm.trim() !== '' || asOf !== todayIso();
  const resetFilters = () => {
    setSearchTerm('');
    setAsOf(todayIso());
  };

  // Ledger rows are worked out per customer from the bills, not stored, so
  // there is no Date modified column.
  const columns = useMemo<ColumnDef<CreditRow>[]>(
    () => [
      {
        id: 'customer',
        header: 'Patient',
        meta: { className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <>
            <div className="font-bold text-foreground flex items-center gap-1.5">
              <User className="w-3 h-3 text-primary-emphasis shrink-0" />
              {row.customerName}
            </div>
            {/* Muted grey reads 4.60:1 on the plain row — ten hundredths
                over AA — so the selection tint underneath it drops the
                line to 4.12 and out of conformance. The selected row is
                the one being read, so it steps up to full contrast
                rather than the tint being weakened to suit it. */}
            <div
              className={`text-[11px] tabular-nums ${
                selectedRowKey === row.key ? 'text-foreground' : 'text-muted-foreground'
              }`}
            >
              {row.customerMobile ?? 'no mobile'}
              {!row.patientId && ' • walk-in'}
            </div>
          </>
        ),
      },
      {
        id: 'billCount',
        header: 'Bills',
        meta: { align: 'center', className: 'text-xs tabular-nums' },
        cell: ({ row: { original: row } }) => count(row.billCount),
      },
      {
        id: 'oldestDays',
        header: 'Oldest',
        meta: { align: 'center', className: 'text-xs' },
        cell: ({ row: { original: row } }) => (
          <span
            className={`px-2 py-0.5 rounded border text-[11px] font-black ${
              row.oldestDays > 90
                ? 'bg-danger/20 text-danger-emphasis border-danger/40'
                : row.oldestDays > 30
                  ? 'bg-warning/20 text-warning-emphasis border-warning/40'
                  : 'bg-success/20 text-success-emphasis border-success/40'
            }`}
          >
            {count(row.oldestDays)}d
          </span>
        ),
      },
      {
        id: 'outstanding',
        header: 'Outstanding',
        meta: { align: 'right', className: 'text-xs tabular-nums font-bold text-warning-emphasis' },
        cell: ({ row: { original: row } }) => money(row.outstanding),
      },
    ],
    [selectedRowKey],
  );

  const patientId = selected?.patientId ?? null;

  const loadWallet = useCallback(async () => {
    if (!patientId) {
      setWallet(null);
      return;
    }
    const data = await posApi.walletBalance(patientId);
    setWallet(
      data
        ? {
            balance: Number(data.balance ?? 0),
            entries: (data.entries ?? []) as unknown as WalletEntry[],
          }
        : null,
    );
  }, [patientId]);

  useLoadEffect(loadWallet, [loadWallet]);

  const walletEntries = usePagedRows(wallet?.entries ?? NO_WALLET_ENTRIES, patientId, 10);

  const recordAdvance = async (event: React.FormEvent) => {
    event.preventDefault();
    const value = Number.parseFloat(amount);
    if (!selected?.patientId) {
      toast.error('Money can only be posted against a registered patient, not a walk-in bill.');
      return;
    }
    if (!Number.isFinite(value) || value <= 0) {
      toast.error('Enter the amount received.');
      return;
    }

    setIsRecording(true);
    const done = await toast.run(
      () =>
        posApi.topUpWallet(selected.patientId as string, {
          amount: value,
          reference: reference.trim() || undefined,
          note: 'Counter collection against outstanding pharmacy bills',
        }),
      {
        success: `${money(value)} credited to ${selected.customerName}.`,
        failure: 'Could not record the receipt.',
      },
    );
    setIsRecording(false);

    if (done) {
      setAmount('');
      setReference('');
      await loadWallet();
    }
  };

  if (!canView) {
    return (
      <div className="glass-panel p-8 rounded-2xl border border-border bg-card text-center space-y-2">
        <Lock className="w-10 h-10 mx-auto text-muted-foreground" />
        <h2 className="text-foreground font-bold">The credit ledger is not part of your role</h2>
      </div>
    );
  }

  const totals = ledger?.totals;

  return (
    <div className="text-foreground font-sans space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card p-5 rounded-2xl border border-border backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-warning/10 border border-warning/30 rounded-xl text-warning-emphasis">
            <CreditCard className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-foreground">Patient ledger (khata)</h1>
            <p className="text-xs text-muted-foreground mt-0.5">
              Unpaid and part-paid pharmacy bills, aged from the invoice date.
            </p>
          </div>
        </div>
      </div>

      {/* Ageing */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
        {[
          { label: 'Total outstanding', value: totals?.outstanding, tone: 'text-warning-emphasis' },
          { label: 'Current', value: totals?.current, tone: 'text-success-emphasis' },
          { label: '31–60 days', value: totals?.days30, tone: 'text-primary-emphasis' },
          { label: '61–90 days', value: totals?.days60, tone: 'text-warning-emphasis' },
          { label: 'Over 90 days', value: totals?.days90Plus, tone: 'text-danger-emphasis' },
        ].map((card) => (
          <div
            key={card.label}
            className="glass-card p-4 rounded-2xl border border-border bg-card"
          >
            <div className="text-[11px] font-semibold text-muted-foreground">{card.label}</div>
            <div className={`text-lg font-black mt-1 tabular-nums ${card.tone}`}>
              {card.value === undefined ? '—' : money(card.value)}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Customer list */}
        <div className="lg:col-span-2 space-y-3">
          <DataTableToolbar
            search={searchTerm}
            onSearchChange={setSearchTerm}
            searchPlaceholder="Search name or mobile…"
            filters={
              <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
                As of
                <input
                  type="date"
                  value={asOf}
                  onChange={(event) => setAsOf(event.target.value)}
                  aria-label="As of date"
                  className={`${inputClass} h-9 w-40 text-[13px] tabular-nums`}
                />
              </div>
            }
            isFiltered={isFiltered}
            onReset={resetFilters}
            onRefresh={() => void load()}
            isRefreshing={isLoading}
          />

          <DataTable
            columns={columns}
            data={paged.pageRows}
            getRowId={(row) => row.key}
            onRowClick={(row) => setSelectedKey(row.key)}
            rowClassName={(row) => (selected?.key === row.key ? 'bg-primary/10 border-l-4 border-primary' : '')}
            loading={isLoading}
            loadingText="Loading the ledger…"
            noun="patients"
            total={paged.total}
            page={paged.page}
            pageSize={paged.pageSize}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            emptyState="Nothing outstanding."
          />
        </div>

        {/* Detail */}
        <div className="space-y-4">
          <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-3">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2 flex items-center gap-2">
              <History className="w-4 h-4 text-primary-emphasis" /> Outstanding bills
            </h3>

            {!selected ? (
              <p className="py-8 text-center text-muted-foreground">
                {linkedPatientId && !selectedKey
                  ? 'Nothing outstanding for this patient on this date.'
                  : 'Pick a patient from the ledger.'}
              </p>
            ) : (
              <>
                <div className="font-bold text-foreground">{selected.customerName}</div>
                <div className="space-y-1 max-h-52 overflow-y-auto">
                  {bills.pageRows.map((bill) => (
                    <div
                      key={bill.saleId}
                      className="flex items-center justify-between gap-2 py-1.5 border-b border-border tabular-nums"
                    >
                      <div className="min-w-0">
                        <div className="text-primary-emphasis truncate">{bill.invoiceNumber}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {formatDate(bill.invoiceDate)} &bull; {count(bill.ageDays)}d old
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <div className="text-right">
                          <div className="text-warning-emphasis font-bold">{money(bill.outstanding)}</div>
                          <div className="text-[11px] text-muted-foreground">
                            of {money(bill.totalAmount)}
                          </div>
                        </div>
                        {canCollect && (
                          <button
                            type="button"
                            onClick={() =>
                              void posApi
                                .getSale(bill.saleId)
                                .then(setCollecting)
                                .catch(() => toast.error('Could not open the bill.'))
                            }
                            aria-label={`Collect due on ${bill.invoiceNumber}`}
                            className={smallButtonClass.secondary}
                          >
                            Collect
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                <Pagination
                  page={bills.page}
                  pageSize={bills.pageSize}
                  total={bills.total}
                  onPageChange={bills.setPage}
                  noun="bills"
                  variant="compact"
                  hideWhenSinglePage
                />
              </>
            )}
          </div>

          <div className="glass-panel p-4 rounded-2xl border border-border bg-card text-xs space-y-3">
            <h3 className="font-bold text-foreground text-sm border-b border-border pb-2 flex items-center gap-2">
              <Coins className="w-4 h-4 text-success-emphasis" /> Record money received
            </h3>

            {!selected ? (
              <p className="text-muted-foreground">Pick a patient from the ledger to record what they paid.</p>
            ) : !selected.patientId ? (
              <Notice tone="warning" icon={AlertTriangle}>
                This balance is against a walk-in bill with no patient record, so money cannot be
                kept as an advance. Settle the bill with its Collect button above, or register the
                customer as a patient to run a credit account.
              </Notice>
            ) : (
              <>
                {wallet && (
                  <div className="tabular-nums text-success-emphasis">
                    Advance balance: {money(wallet.balance)}
                  </div>
                )}

                {!canRecord ? (
                  <PermissionNote>
                    {permissionHelp('record money received', currentUser?.role, [
                      'tenant:pharmacy.billing:payment',
                    ])}
                  </PermissionNote>
                ) : (
                  <form onSubmit={recordAdvance} className="space-y-4">
                    <Field label="Amount received">
                      <Affix prefix="₹">
                        <input
                          type="number"
                          min={0.01}
                          step="0.01"
                          value={amount}
                          onChange={(event) => setAmount(event.target.value)}
                          className={`${inputClass} pl-8 font-semibold tabular-nums`}
                        />
                      </Affix>
                    </Field>
                    <Field label="Receipt reference">
                      <input
                        value={reference}
                        onChange={(event) => setReference(event.target.value)}
                        placeholder="RCPT-000412"
                        className={`${inputClass} tabular-nums`}
                      />
                    </Field>
                    <button
                      type="submit"
                      disabled={isRecording}
                      className={`${buttonClass.primary} w-full`}
                    >
                      {isRecording ? 'Recording…' : 'Credit to patient account'}
                    </button>
                  </form>
                )}

                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  The money is credited to the patient&apos;s advance balance, which the counter then
                  applies to their next bill. To settle a bill above, use its Collect button instead.
                </p>

                {wallet && wallet.entries.length > 0 && (
                  <div className="pt-2 border-t border-border space-y-1 max-h-40 overflow-y-auto tabular-nums text-[11px]">
                    {walletEntries.pageRows.map((entry) => (
                      <div key={entry.id} className="flex justify-between gap-2">
                        <span className="text-muted-foreground truncate">
                          {formatDateTime(entry.createdAt)}
                        </span>
                        <span
                          className={entry.amount >= 0 ? 'text-success-emphasis' : 'text-danger-emphasis'}
                        >
                          {money(entry.amount)}
                        </span>
                      </div>
                    ))}
                    <Pagination
                      page={walletEntries.page}
                      pageSize={walletEntries.pageSize}
                      total={walletEntries.total}
                      onPageChange={walletEntries.setPage}
                      noun="entries"
                      variant="compact"
                      hideWhenSinglePage
                    />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {collecting && (
        <PosCollectDueModal
          sale={collecting}
          onClose={() => setCollecting(null)}
          onDone={() => {
            setCollecting(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
