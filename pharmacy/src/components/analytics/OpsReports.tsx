'use client';

import React from 'react';
import Link from 'next/link';
import {
  Activity,
  ArrowUpRight,
  BellRing,
  ClipboardList,
  FileWarning,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import {
  analyticsApi,
  LEDGER_SCOPES,
  type LedgerScope,
  type OutstandingRefundsReport,
  type UnclaimedWriteOffsReport,
} from '@/lib/api/analyticsApi';
import { describeSealCheck } from '@/lib/analyticsReports';
import { count, formatDate, money, moneyWhole, percent, showQty } from '@/lib/format';
import { Notice } from '@/components/ui/form';
import type { AnalyticsFilters } from './filters';
import { useReport } from './useReport';
import { GateNote, KpiGrid, KpiTile, Panel, PanelBody, ReportTable, useGate, type Column } from './ReportKit';

function OpenLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-[11px] font-bold text-primary-emphasis flex items-center gap-1">
      {children} <ArrowUpRight className="w-3.5 h-3.5" />
    </Link>
  );
}

// ---------------------------------------------------------------------------
// Compliance
// ---------------------------------------------------------------------------

type WriteOffRow = UnclaimedWriteOffsReport['rows'][number];

const WRITE_OFF_COLUMNS: Column<WriteOffRow>[] = [
  { key: 'code', label: 'Write-off', sortValue: (row) => row.code, render: (row) => <span className="font-bold text-primary-emphasis">{row.code}</span> },
  { key: 'medicineName', label: 'Item', sortValue: (row) => row.medicineName, render: (row) => row.medicineName },
  { key: 'batchNo', label: 'Batch', sortValue: (row) => row.batchNo, render: (row) => <span className="tabular-nums">{row.batchNo ?? '—'}</span> },
  { key: 'reason', label: 'Reason', sortValue: (row) => row.reason, render: (row) => row.reason },
  { key: 'supplierName', label: 'Supplier', sortValue: (row) => row.supplierName, render: (row) => row.supplierName ?? '—' },
  { key: 'approvedAt', label: 'Approved', sortValue: (row) => row.approvedAt, firstDirection: 'DESC', render: (row) => formatDate(row.approvedAt) },
  { key: 'quantity', label: 'Qty', align: 'right', sortValue: (row) => row.quantity, render: (row) => <span className="whitespace-nowrap">{showQty(row.quantity, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })}</span> },
  {
    key: 'lostValue',
    label: 'Lost',
    align: 'right',
    sortValue: (row) => row.lostValue,
    render: (row) => <span className="font-bold text-danger-emphasis">{row.lostValue === undefined ? '—' : money(row.lostValue)}</span>,
  },
];

/** `lostValue` is purchase-rate money, left out by the API without costs:read. */
const WRITE_OFF_COLUMNS_NO_COST = WRITE_OFF_COLUMNS.filter((column) => column.key !== 'lostValue');

function UnclaimedWriteOffsPanel({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  const allowed = useGate('unclaimedWriteOffs');
  const report = useReport(
    allowed,
    () => analyticsApi.unclaimedWriteOffs({ dateFrom: filters.dateFrom, dateTo: filters.dateTo }),
    filters.key,
  );
  return (
    <Panel
      title="Losses never put to the supplier"
      icon={FileWarning}
      hint="Approved write-offs of supplier stock with no purchase return against the batch."
      actions={<OpenLink href="/purchase?tab=RETURN">Raise a purchase return</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="unclaimedWriteOffs" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-3">
              <Notice tone={data.rows.length ? 'warning' : 'success'}>{data.note}</Notice>
              <ReportTable
                rows={data.rows}
                columns={canSeeCosts ? WRITE_OFF_COLUMNS : WRITE_OFF_COLUMNS_NO_COST}
                rowKey={(row) => row.writeOffId}
                noun="write-offs"
                persistKey="analytics.ops.write-offs"
                csvName="unclaimed write-offs"
                period={{ from: filters.dateFrom, to: filters.dateTo }}
                emptyText="Nothing unclaimed."
                totals={canSeeCosts && data.totalLostValue !== undefined ? { lostValue: money(data.totalLostValue) } : undefined}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

type RefundRow = OutstandingRefundsReport['rows'][number];

const REFUND_COLUMNS: Column<RefundRow>[] = [
  { key: 'noteNumber', label: 'Credit note', sortValue: (row) => row.noteNumber, render: (row) => <span className="font-bold text-primary-emphasis">{row.noteNumber}</span> },
  { key: 'noteDate', label: 'Date', sortValue: (row) => row.noteDate, firstDirection: 'DESC', render: (row) => formatDate(row.noteDate) },
  { key: 'customerName', label: 'Customer', sortValue: (row) => row.customerName, render: (row) => row.customerName },
  { key: 'totalAmount', label: 'Note value', align: 'right', sortValue: (row) => row.totalAmount, render: (row) => money(row.totalAmount) },
  { key: 'refundedAmount', label: 'Refunded', align: 'right', sortValue: (row) => row.refundedAmount, render: (row) => money(row.refundedAmount) },
  { key: 'adjustedAgainstDueAmount', label: 'Set off', align: 'right', sortValue: (row) => row.adjustedAgainstDueAmount, render: (row) => money(row.adjustedAgainstDueAmount) },
  {
    key: 'outstandingAmount',
    label: 'Owed',
    align: 'right',
    sortValue: (row) => row.outstandingAmount,
    render: (row) => <span className="font-bold text-warning-emphasis">{money(row.outstandingAmount)}</span>,
  },
  { key: 'daysOutstanding', label: 'Waiting (days)', align: 'right', sortValue: (row) => row.daysOutstanding, render: (row) => count(row.daysOutstanding) },
];

function OutstandingRefundsPanel({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('outstandingRefunds');
  const report = useReport(
    allowed,
    () => analyticsApi.outstandingRefunds({ dateFrom: filters.dateFrom, dateTo: filters.dateTo }),
    filters.key,
  );
  return (
    <Panel
      title="Refunds owed to patients"
      icon={ReceiptText}
      hint="Credit notes raised in the window that have not been refunded or set off in full. Oldest first."
      actions={<OpenLink href="/returns">Returns register</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="outstandingRefunds" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-3">
              <Notice tone={data.rows.length ? 'warning' : 'success'}>{data.note}</Notice>
              <ReportTable
                rows={data.rows}
                columns={REFUND_COLUMNS}
                rowKey={(row) => row.creditNoteId}
                noun="credit notes"
                persistKey="analytics.ops.refunds"
                csvName="refunds owed"
                period={{ from: filters.dateFrom, to: filters.dateTo }}
                emptyText="No refund is owed."
                totals={{ outstandingAmount: money(data.totalOutstanding) }}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

const SCOPE_LABELS: Record<LedgerScope, string> = {
  StockLedger: 'Stock ledger',
  ActivityLog: 'Activity log',
};

const SEAL_TONE = {
  success: 'text-success-emphasis',
  danger: 'text-danger-emphasis',
  muted: 'text-muted-foreground',
} as const;

function LedgerScopeLine({ scope }: { scope: LedgerScope }) {
  const report = useReport(true, () => analyticsApi.verifyLedger(scope), scope);
  const summary = describeSealCheck(report.data);
  const firstBreak = report.data?.checks.find((check) => check.verdict !== 'intact');
  return (
    <li className="py-2 border-b border-border last:border-0">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">{SCOPE_LABELS[scope]}</span>
        <span className={`font-bold ${report.error ? 'text-danger-emphasis' : SEAL_TONE[summary.tone]}`}>
          {report.isLoading && !report.data ? 'Checking…' : report.error ? report.error : summary.label}
        </span>
      </div>
      {report.data && <p className="text-[11px] text-muted-foreground mt-0.5">{report.data.coverage}</p>}
      {firstBreak && (
        <p className="text-[11px] text-danger-emphasis mt-0.5">
          {firstBreak.periodStart} to {firstBreak.periodEnd}: {firstBreak.detail}
        </p>
      )}
    </li>
  );
}

function LedgerSealPanel() {
  const allowed = useGate('ledgerVerify');
  return (
    <Panel
      title="Ledger seals"
      icon={ShieldCheck}
      hint="Every sealed period re-hashed against what the ledger holds now."
      actions={<OpenLink href="/audit-log">Audit log</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="ledgerVerify" />
      ) : (
        <ul>
          {LEDGER_SCOPES.map((scope) => (
            <LedgerScopeLine key={scope} scope={scope} />
          ))}
        </ul>
      )}
    </Panel>
  );
}

function H1RegisterPanel({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('h1Register');
  const report = useReport(
    allowed,
    () => analyticsApi.h1Register({ dateFrom: filters.dateFrom, dateTo: filters.dateTo }),
    filters.key,
  );
  return (
    <Panel
      title="Schedule H1 register"
      icon={ClipboardList}
      hint="Entries written for H1 and X sales in the window. Kept three years and produced on inspection."
      actions={<OpenLink href="/h1-register">Open the register</OpenLink>}
    >
      {!allowed ? (
        <GateNote gate="h1Register" />
      ) : (
        <PanelBody state={report}>
          {(rows) => {
            const patients = new Set(rows.map((row) => row.patientName)).size;
            const withoutPrescriber = rows.filter((row) => !row.prescriberRegistrationNo).length;
            return (
              <div className="grid grid-cols-2 gap-3">
                <KpiTile label="Entries" value={count(rows.length)} tone="primary" />
                <KpiTile label="Patients" value={count(patients)} />
                <KpiTile
                  label="No prescriber reg. no."
                  value={count(withoutPrescriber)}
                  tone={withoutPrescriber > 0 ? 'warning' : 'plain'}
                  hint="An inspector asks for it on every line"
                />
              </div>
            );
          }}
        </PanelBody>
      )}
    </Panel>
  );
}

export function ComplianceReport({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-start">
        <LedgerSealPanel />
        <H1RegisterPanel filters={filters} />
      </div>
      <UnclaimedWriteOffsPanel filters={filters} canSeeCosts={canSeeCosts} />
      <OutstandingRefundsPanel filters={filters} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

export function OpsDashboard({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  const allowed = useGate('opsKpi');
  const report = useReport(
    allowed,
    () =>
      analyticsApi.opsKpi({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    filters.key,
  );

  return (
    <Panel
      title="Operations at a glance"
      icon={Activity}
      hint="The numbers an owner reads weekly. Stock-outs and expiry at risk are as of the end of the window, tenant-wide."
    >
      {!allowed ? (
        <GateNote gate="opsKpi" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                <KpiTile label="Net sales" value={moneyWhole(data.netSales)} tone="primary" hint={`${count(data.period.days)} days`} />
                <KpiTile label="Bills" value={count(data.bills.count)} hint={`${data.bills.perDay} a day`} />
                <KpiTile label="Average bill" value={money(data.bills.averageValue)} hint={`${data.bills.averageItems} items`} />
                <KpiTile label="Prescription-linked" value={percent(data.prescriptionLinkedPercent)} tone="info" />
              </KpiGrid>
              <KpiGrid>
                <KpiTile
                  label="Items out of stock"
                  value={count(data.stockOuts)}
                  tone={data.stockOuts > 0 ? 'danger' : 'plain'}
                />
                {canSeeCosts && data.nearExpiryValueAtRisk !== undefined && (
                  <KpiTile
                    label="Near-expiry value at risk"
                    value={moneyWhole(data.nearExpiryValueAtRisk)}
                    tone={data.nearExpiryValueAtRisk > 0 ? 'warning' : 'plain'}
                    hint="At purchase price"
                  />
                )}
                <KpiTile
                  label="Refill reminders sent"
                  value={count(data.reminderOutcome.remindersSent)}
                  hint={`${count(data.reminderOutcome.patientsReminded)} patients`}
                />
                <KpiTile
                  label="Came back after a reminder"
                  value={percent(data.reminderOutcome.returnRatePercent)}
                  tone="success"
                  hint={`${count(data.reminderOutcome.patientsReturned)} within ${data.reminderOutcome.windowDays} days`}
                />
              </KpiGrid>
              <div className="flex flex-wrap gap-2">
                <Link href="/alerts" className="text-[11px] font-bold text-primary-emphasis flex items-center gap-1">
                  <BellRing className="w-3.5 h-3.5" /> What needs attention today
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}
