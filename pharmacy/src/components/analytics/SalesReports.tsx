'use client';

import React from 'react';
import Link from 'next/link';
import { ArrowUpRight, Banknote, BarChart3, Stethoscope, Users, Wallet } from 'lucide-react';
import {
  analyticsApi,
  SALES_GROUPINGS,
  type DayEndReport,
  type PatientCreditRow,
  type RxConversionRow,
  type SalesGrouping,
  type SalesReportRow,
} from '@/lib/api/analyticsApi';
import { SALES_GROUPING_LABELS } from '@/lib/analyticsReports';
import { count, money, moneyWhole, percent, showQty } from '@/lib/format';
import { Modal, Notice, SelectBox } from '@/components/ui/form';
import type { AnalyticsFilters } from './filters';
import { useReport } from './useReport';
import { BarList, GateNote, KpiGrid, KpiTile, Panel, PanelBody, ReportTable, useGate, type Column } from './ReportKit';

/**
 * The reports that read `reports/sales` one way or another - sales itself,
 * and the customer, doctor and payment views that group the same lines by
 * patient, prescriber and tender beside a report of their own.
 */

const TREND_GROUPINGS: readonly SalesGrouping[] = ['day', 'month'];

function salesColumns(
  groupBy: SalesGrouping,
  canSeeCosts: boolean,
  /** Given, the name becomes a button that opens the row's detail. */
  onOpen?: (row: SalesReportRow) => void,
): Column<SalesReportRow>[] {
  const columns: Column<SalesReportRow>[] = [
    {
      key: 'label',
      label: SALES_GROUPING_LABELS[groupBy],
      sortValue: (row) => row.label,
      render: (row) =>
        onOpen ? (
          <button
            type="button"
            onClick={() => onOpen(row)}
            title="See what was sold"
            className="font-semibold text-primary-emphasis hover:underline text-left"
          >
            {row.label}
          </button>
        ) : (
          <span className="font-semibold">{row.label}</span>
        ),
    },
    { key: 'billCount', label: 'Bills', align: 'right', sortValue: (row) => row.billCount, render: (row) => count(row.billCount) },
    {
      key: 'qty',
      label: 'Qty',
      align: 'right',
      sortValue: (row) => row.qty,
      // Only item rows carry a unit; a bill or a customer mixes items, so stays bare.
      render: (row) => <span className="whitespace-nowrap">{showQty(row.qty, { unitsPerPack: row.unitsPerPurchaseUnit, packLabel: row.purchaseUnitLabel, unitLabel: row.salesUnitLabel })}</span>,
    },
    { key: 'grossAmount', label: 'Gross', align: 'right', sortValue: (row) => row.grossAmount, render: (row) => money(row.grossAmount) },
    {
      key: 'discountAmount',
      label: 'Discount',
      align: 'right',
      sortValue: (row) => row.discountAmount,
      render: (row) => (row.discountAmount > 0 ? <span className="text-success-emphasis">-{money(row.discountAmount)}</span> : '—'),
    },
    { key: 'taxableValue', label: 'Taxable', align: 'right', sortValue: (row) => row.taxableValue, render: (row) => money(row.taxableValue) },
    { key: 'taxAmount', label: 'GST', align: 'right', sortValue: (row) => row.taxAmount, render: (row) => money(row.taxAmount) },
    {
      key: 'netAmount',
      label: 'Net',
      align: 'right',
      sortValue: (row) => row.netAmount,
      render: (row) => <span className="font-bold text-primary-emphasis">{money(row.netAmount)}</span>,
    },
  ];
  if (canSeeCosts) {
    columns.push(
      { key: 'cogs', label: 'Cost', align: 'right', sortValue: (row) => row.cogs, render: (row) => money(row.cogs) },
      { key: 'margin', label: 'Margin', align: 'right', sortValue: (row) => row.margin, render: (row) => money(row.margin) },
      {
        key: 'marginPercent',
        label: 'Margin %',
        align: 'right',
        sortValue: (row) => row.marginPercent,
        render: (row) => percent(row.marginPercent),
      },
    );
  }
  return columns;
}

/** What one company sold in the window, item by item. */
function CompanyItemsModal({
  company,
  filters,
  canSeeCosts,
  onClose,
}: {
  company: SalesReportRow;
  filters: AnalyticsFilters;
  canSeeCosts: boolean;
  onClose: () => void;
}) {
  const report = useReport(
    true,
    () =>
      analyticsApi.sales({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        groupBy: 'item',
        manufacturer: company.key,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    `${filters.key}|company|${company.key}`,
  );

  return (
    <Modal
      title={company.label}
      description={`Items sold, ${filters.dateFrom} to ${filters.dateTo}`}
      icon={BarChart3}
      size="xl"
      onClose={onClose}
    >
      <PanelBody state={report}>
        {(data) => (
          <ReportTable
            rows={data.rows}
            columns={salesColumns('item', canSeeCosts)}
            rowKey={(row) => row.key}
            noun="items"
            csvName={`${company.label} items sold`}
            period={{ from: filters.dateFrom, to: filters.dateTo }}
            initialSort={{ column: 'netAmount', direction: 'DESC' }}
            emptyText="Nothing sold for this company in this window."
            totals={{
              billCount: count(data.totals.billCount),
              qty: count(data.totals.qty),
              grossAmount: money(data.totals.grossAmount),
              discountAmount: money(data.totals.discountAmount),
              taxableValue: money(data.totals.taxableValue),
              taxAmount: money(data.totals.taxAmount),
              netAmount: money(data.totals.netAmount),
              ...(canSeeCosts
                ? {
                    cogs: money(data.totals.cogs),
                    margin: money(data.totals.margin),
                    marginPercent: percent(data.totals.marginPercent),
                  }
                : {}),
            }}
          />
        )}
      </PanelBody>
    </Modal>
  );
}

/**
 * `reports/sales` for one grouping: totals, a bar view, and the table.
 * `onGroupByChange` shows the grouping picker; without it the grouping is fixed.
 */
export function SalesBreakdown({
  filters,
  canSeeCosts,
  groupBy,
  onGroupByChange,
  title,
  icon = BarChart3,
}: {
  filters: AnalyticsFilters;
  canSeeCosts: boolean;
  groupBy: SalesGrouping;
  onGroupByChange?: (groupBy: SalesGrouping) => void;
  title: string;
  icon?: React.ComponentType<{ className?: string }>;
}) {
  const allowed = useGate('sales');
  const report = useReport(
    allowed,
    () =>
      analyticsApi.sales({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        groupBy,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    `${filters.key}|${groupBy}`,
  );

  const isTrend = TREND_GROUPINGS.includes(groupBy);
  // A company row opens what that company sold, item by item.
  const [openCompany, setOpenCompany] = React.useState<SalesReportRow | null>(null);

  return (
    <>
    {openCompany && (
      <CompanyItemsModal
        company={openCompany}
        filters={filters}
        canSeeCosts={canSeeCosts}
        onClose={() => setOpenCompany(null)}
      />
    )}
    <Panel
      title={title}
      icon={icon}
      hint={`Bills raised ${filters.dateFrom} to ${filters.dateTo}. Adjustments are left out, as in the GST returns.`}
      actions={
        onGroupByChange && (
          <div className="w-40">
            <SelectBox
              compact
              value={groupBy}
              onChange={(value) => onGroupByChange(value as SalesGrouping)}
              aria-label="Group sales by"
            >
              {SALES_GROUPINGS.map((grouping) => (
                <option key={grouping} value={grouping}>
                  By {SALES_GROUPING_LABELS[grouping].toLowerCase()}
                </option>
              ))}
            </SelectBox>
          </div>
        )
      }
    >
      {!allowed ? (
        <GateNote gate="sales" />
      ) : (
        <PanelBody state={report}>
          {(data) => {
            const bars = isTrend
              ? [...data.rows].sort((a, b) => a.label.localeCompare(b.label))
              : data.rows.slice(0, 10);
            return (
              <div className="space-y-4">
                <KpiGrid>
                  <KpiTile label="Net sales" value={moneyWhole(data.totals.netAmount)} tone="primary" />
                  <KpiTile label="Bills" value={count(data.totals.billCount)} />
                  <KpiTile label="Units sold" value={count(data.totals.qty)} />
                  <KpiTile label="Discount given" value={moneyWhole(data.totals.discountAmount)} tone="success" />
                  <KpiTile label="GST collected" value={moneyWhole(data.totals.taxAmount)} tone="info" />
                  {canSeeCosts && (
                    <>
                      <KpiTile label="Cost of goods" value={moneyWhole(data.totals.cogs)} />
                      <KpiTile label="Margin" value={moneyWhole(data.totals.margin)} tone="success" />
                      <KpiTile label="Margin %" value={percent(data.totals.marginPercent)} hint="On taxable value" />
                    </>
                  )}
                </KpiGrid>

                {data.adjustmentAmount !== 0 && (
                  <Notice tone="muted">
                    Bill adjustments worth {money(data.adjustmentAmount)} in this window are not in these figures.
                  </Notice>
                )}

                <div>
                  <h4 className="text-[11px] font-bold text-muted-foreground mb-2">
                    {isTrend ? 'Net sales over time' : `Top ${Math.min(10, data.rows.length)} by net sales`}
                  </h4>
                  <BarList
                    rows={bars.map((row) => ({
                      key: row.key,
                      label: row.label,
                      value: row.netAmount,
                      display: moneyWhole(row.netAmount),
                    }))}
                    emptyText="No sales in this window."
                  />
                </div>

                <ReportTable
                  rows={data.rows}
                  columns={salesColumns(groupBy, canSeeCosts, groupBy === 'manufacturer' ? setOpenCompany : undefined)}
                  rowKey={(row) => row.key}
                  noun="rows"
                  persistKey={`analytics.sales.${groupBy}`}
                  csvName={`sales by ${groupBy}`}
                  period={{ from: filters.dateFrom, to: filters.dateTo }}
                  initialSort={isTrend ? { column: 'label', direction: 'ASC' } : undefined}
                  emptyText="No sales in this window."
                  totals={{
                    billCount: count(data.totals.billCount),
                    qty: count(data.totals.qty),
                    grossAmount: money(data.totals.grossAmount),
                    discountAmount: money(data.totals.discountAmount),
                    taxableValue: money(data.totals.taxableValue),
                    taxAmount: money(data.totals.taxAmount),
                    netAmount: money(data.totals.netAmount),
                    ...(canSeeCosts
                      ? {
                          cogs: money(data.totals.cogs),
                          margin: money(data.totals.margin),
                          marginPercent: percent(data.totals.marginPercent),
                        }
                      : {}),
                  }}
                />
              </div>
            );
          }}
        </PanelBody>
      )}
    </Panel>
    </>
  );
}

export function SalesReport({
  filters,
  canSeeCosts,
  groupBy,
  onGroupByChange,
}: {
  filters: AnalyticsFilters;
  canSeeCosts: boolean;
  groupBy: SalesGrouping;
  onGroupByChange: (groupBy: SalesGrouping) => void;
}) {
  return (
    <SalesBreakdown
      filters={filters}
      canSeeCosts={canSeeCosts}
      groupBy={groupBy}
      onGroupByChange={onGroupByChange}
      title="Sales"
    />
  );
}

// ---------------------------------------------------------------------------
// Customer
// ---------------------------------------------------------------------------

const CREDIT_COLUMNS: Column<PatientCreditRow>[] = [
  {
    key: 'customerName',
    label: 'Customer',
    sortValue: (row) => row.customerName,
    render: (row) => <span className="font-semibold">{row.customerName}</span>,
  },
  {
    key: 'customerMobile',
    label: 'Mobile',
    sortValue: (row) => row.customerMobile,
    render: (row) => <span className="tabular-nums text-muted-foreground">{row.customerMobile ?? '—'}</span>,
  },
  { key: 'billCount', label: 'Bills', align: 'right', sortValue: (row) => row.billCount, render: (row) => count(row.billCount) },
  { key: 'current', label: '0–30 days', align: 'right', sortValue: (row) => row.buckets.current, render: (row) => money(row.buckets.current) },
  { key: 'days30', label: '31–60', align: 'right', sortValue: (row) => row.buckets.days30, render: (row) => money(row.buckets.days30) },
  { key: 'days60', label: '61–90', align: 'right', sortValue: (row) => row.buckets.days60, render: (row) => money(row.buckets.days60) },
  {
    key: 'days90Plus',
    label: '90+',
    align: 'right',
    sortValue: (row) => row.buckets.days90Plus,
    render: (row) => <span className={row.buckets.days90Plus > 0 ? 'text-danger-emphasis font-bold' : ''}>{money(row.buckets.days90Plus)}</span>,
  },
  {
    key: 'outstanding',
    label: 'Outstanding',
    align: 'right',
    sortValue: (row) => row.outstanding,
    render: (row) => <span className="font-bold text-warning-emphasis">{money(row.outstanding)}</span>,
  },
  { key: 'oldestDays', label: 'Oldest (days)', align: 'right', sortValue: (row) => row.oldestDays, render: (row) => count(row.oldestDays) },
];

function PatientCreditPanel({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('patientCredit');
  const report = useReport(
    allowed,
    () =>
      analyticsApi.patientCredit({
        asOf: filters.dateTo,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    filters.key,
  );
  return (
    <Panel
      title="Customer dues"
      icon={Wallet}
      hint={`What customers owe, aged from the invoice date, as of ${filters.dateTo}.`}
      actions={
        <Link href="/khata" className="text-[11px] font-bold text-primary-emphasis flex items-center gap-1">
          Open the khata <ArrowUpRight className="w-3.5 h-3.5" />
        </Link>
      }
    >
      {!allowed ? (
        <GateNote gate="patientCredit" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                <KpiTile label="Owed by customers" value={moneyWhole(data.totals.outstanding)} tone="warning" />
                <KpiTile label="Customers" value={count(data.totals.customers)} hint={`${count(data.totals.bills)} bills`} />
                <KpiTile label="31–90 days" value={moneyWhole(data.totals.days30 + data.totals.days60)} />
                <KpiTile label="Over 90 days" value={moneyWhole(data.totals.days90Plus)} tone="danger" />
              </KpiGrid>
              <ReportTable
                rows={data.rows}
                columns={CREDIT_COLUMNS}
                rowKey={(row) => row.key}
                noun="customers"
                persistKey="analytics.sales.patient-credit"
                csvName="customer dues"
                period={{ to: filters.dateTo }}
                emptyText="No customer owes anything."
                totals={{
                  billCount: count(data.totals.bills),
                  current: money(data.totals.current),
                  days30: money(data.totals.days30),
                  days60: money(data.totals.days60),
                  days90Plus: money(data.totals.days90Plus),
                  outstanding: money(data.totals.outstanding),
                }}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

export function CustomerReport({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  return (
    <div className="space-y-4">
      <SalesBreakdown filters={filters} canSeeCosts={canSeeCosts} groupBy="patient" title="Sales by customer" icon={Users} />
      <PatientCreditPanel filters={filters} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Doctor
// ---------------------------------------------------------------------------

const RX_COLUMNS: Column<RxConversionRow>[] = [
  { key: 'doctorName', label: 'Prescriber', sortValue: (row) => row.doctorName, render: (row) => <span className="font-semibold">{row.doctorName}</span> },
  { key: 'prescriptions', label: 'Prescriptions', align: 'right', sortValue: (row) => row.prescriptions, render: (row) => count(row.prescriptions) },
  { key: 'dispensed', label: 'Reached the counter', align: 'right', sortValue: (row) => row.dispensed, render: (row) => count(row.dispensed) },
  {
    key: 'conversionPercent',
    label: 'Conversion',
    align: 'right',
    sortValue: (row) => row.conversionPercent,
    render: (row) => <span className="font-bold text-primary-emphasis">{percent(row.conversionPercent)}</span>,
  },
];

function RxConversionPanel({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('rxConversion');
  const report = useReport(
    allowed,
    () =>
      analyticsApi.rxConversion({
        dateFrom: filters.dateFrom,
        dateTo: filters.dateTo,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    filters.key,
  );

  return (
    <Panel
      title="Prescription conversion"
      icon={Stethoscope}
      hint="Of each prescriber's prescriptions written in the window, how many were bought here. Counted per prescription, not per line."
    >
      {!allowed ? (
        <GateNote gate="rxConversion" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                <KpiTile label="Prescriptions written" value={count(data.totals.prescriptions)} />
                <KpiTile label="Reached the counter" value={count(data.totals.dispensed)} tone="success" />
                <KpiTile label="Conversion" value={percent(data.totals.conversionPercent)} tone="primary" />
                <KpiTile label="Prescribers" value={count(data.rows.length)} />
              </KpiGrid>
              <ReportTable
                rows={data.rows}
                columns={RX_COLUMNS}
                rowKey={(row) => row.doctorId ?? 'none'}
                noun="prescribers"
                persistKey="analytics.sales.rx-conversion"
                csvName="prescription conversion"
                period={{ from: filters.dateFrom, to: filters.dateTo }}
                emptyText="No prescriptions were written in this window."
                totals={{
                  prescriptions: count(data.totals.prescriptions),
                  dispensed: count(data.totals.dispensed),
                  conversionPercent: percent(data.totals.conversionPercent),
                }}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

export function DoctorReport({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  return (
    <div className="space-y-4">
      <RxConversionPanel filters={filters} />
      <SalesBreakdown filters={filters} canSeeCosts={canSeeCosts} groupBy="doctor" title="Sales by prescriber" icon={Stethoscope} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Payment
// ---------------------------------------------------------------------------

const DAY_END_COLUMNS: Column<DayEndReport['methods'][number]>[] = [
  { key: 'method', label: 'Tender', sortValue: (row) => row.method, render: (row) => <span className="font-semibold">{row.method}</span> },
  { key: 'collected', label: 'Collected', align: 'right', sortValue: (row) => row.collected, render: (row) => money(row.collected) },
  {
    key: 'refunded',
    label: 'Refunded',
    align: 'right',
    sortValue: (row) => row.refunded,
    render: (row) => (row.refunded > 0 ? <span className="text-danger-emphasis">-{money(row.refunded)}</span> : '—'),
  },
  {
    key: 'net',
    label: 'Net',
    align: 'right',
    sortValue: (row) => row.net,
    render: (row) => <span className="font-bold text-primary-emphasis">{money(row.net)}</span>,
  },
];

function DayEndPanel({ filters }: { filters: AnalyticsFilters }) {
  const allowed = useGate('dayEnd');
  const report = useReport(
    allowed,
    () =>
      analyticsApi.dayEnd({
        date: filters.dateTo,
        ...(filters.branchId ? { branchId: filters.branchId } : {}),
      }),
    filters.key,
  );

  return (
    <Panel
      title={`Day-end position · ${filters.dateTo}`}
      icon={Banknote}
      hint="What should be in the drawers and the bank, across the branch, for the last day of the window. Advance-settled bills and dues are kept apart from cash."
    >
      {!allowed ? (
        <GateNote gate="dayEnd" />
      ) : (
        <PanelBody state={report}>
          {(data) => (
            <div className="space-y-4">
              <KpiGrid>
                <KpiTile label="Billed" value={moneyWhole(data.billedAmount)} tone="primary" hint={`${count(data.billCount)} bills`} />
                <KpiTile label="Expected cash" value={moneyWhole(data.expectedCash)} tone="success" />
                <KpiTile label="Expected in bank" value={moneyWhole(data.expectedBanked)} tone="info" />
                <KpiTile label="Left unpaid" value={moneyWhole(data.dueAmount)} tone="warning" hint={`Advance-settled ${money(data.walletSettled)}`} />
              </KpiGrid>
              <ReportTable
                rows={data.methods}
                columns={DAY_END_COLUMNS}
                rowKey={(row) => row.method}
                noun="tenders"
                persistKey="analytics.sales.day-end"
                csvName="day end"
                period={{ to: data.date }}
                emptyText="No money moved on this day."
                totals={{ net: money(data.expectedTotal) }}
              />
            </div>
          )}
        </PanelBody>
      )}
    </Panel>
  );
}

export function PaymentReport({ filters, canSeeCosts }: { filters: AnalyticsFilters; canSeeCosts: boolean }) {
  return (
    <div className="space-y-4">
      <SalesBreakdown filters={filters} canSeeCosts={canSeeCosts} groupBy="tender" title="Sales by tender" icon={Wallet} />
      <DayEndPanel filters={filters} />
    </div>
  );
}
