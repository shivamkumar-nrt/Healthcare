"use client";

import type { ReactNode } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type {
  BloodBankDonorDetail,
  BloodBankDonorHistory,
} from "@/services/blood-bank-donors.service";
import {
  BloodBankEmptyState,
  BloodBankField,
  BloodBankStatusBadge,
  BloodBankTimeline,
  type TimelineEntry,
} from "./blood-bank-ui";
import {
  formatDate,
  formatDateTime,
  formatVolume,
  humanizeStatus,
  statusTone,
} from "./blood-bank.helpers";

interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
}

function HistoryTable<T>({
  rows,
  columns,
  empty,
  rowKey,
}: {
  rows: T[];
  columns: Column<T>[];
  empty: string;
  rowKey: (row: T) => string;
}) {
  if (rows.length === 0) {
    return <BloodBankEmptyState title={empty} />;
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      <Table>
        <TableHeader>
          <TableRow>
            {columns.map((column) => (
              <TableHead key={column.header} className="text-xs">
                {column.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={rowKey(row)}>
              {columns.map((column) => (
                <TableCell key={column.header} className="text-xs">
                  {column.cell(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

const dash = (value: string | null | undefined) => value || "—";

export function BloodBankDonorHistoryTabs({
  donor,
  history,
}: {
  donor: BloodBankDonorDetail;
  history: BloodBankDonorHistory;
}) {
  const { navigateTo } = useTenantDashboardContext();

  const activity: TimelineEntry[] = history.relatedActivity.map((event) => ({
    id: event.id,
    title: humanizeStatus(event.eventType),
    subtitle:
      event.fromStatus || event.toStatus
        ? `${humanizeStatus(event.fromStatus)} → ${humanizeStatus(event.toStatus)}`
        : undefined,
    at: event.occurredAt,
    tone: statusTone(event.toStatus),
  }));

  const counts = {
    donations: history.donations.length,
    eligibility: history.eligibilityHistory.length,
    screenings: history.screeningHistory.length,
    deferrals: history.deferralHistory.length,
    collections: history.collections.length,
    units: history.unitsGenerated.length,
    testing: history.testingHistory.length,
    activity: history.relatedActivity.length,
  };
  const label = (name: string, count: number) => `${name} (${count})`;

  return (
    <Tabs defaultValue="overview" className="space-y-4">
      <TabsList className="h-auto flex-wrap justify-start">
        <TabsTrigger value="overview">Overview</TabsTrigger>
        <TabsTrigger value="donations">{label("Donations", counts.donations)}</TabsTrigger>
        <TabsTrigger value="eligibility">{label("Eligibility", counts.eligibility)}</TabsTrigger>
        <TabsTrigger value="screenings">{label("Screenings", counts.screenings)}</TabsTrigger>
        <TabsTrigger value="deferrals">{label("Deferrals", counts.deferrals)}</TabsTrigger>
        <TabsTrigger value="collections">{label("Collections", counts.collections)}</TabsTrigger>
        <TabsTrigger value="units">{label("Units", counts.units)}</TabsTrigger>
        <TabsTrigger value="testing">{label("Testing", counts.testing)}</TabsTrigger>
        <TabsTrigger value="activity">{label("Activity", counts.activity)}</TabsTrigger>
      </TabsList>

      <TabsContent value="overview">
        <div className="grid gap-4 rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black md:grid-cols-3">
          <BloodBankField label="Date of birth" value={formatDate(donor.dateOfBirth)} />
          <BloodBankField label="Gender" value={donor.gender} />
          <BloodBankField label="Contact number" value={dash(donor.contactNumber)} />
          <div className="md:col-span-3">
            <BloodBankField label="Address" value={dash(donor.address)} />
          </div>
          <div className="md:col-span-3">
            <BloodBankField label="Notes" value={dash(donor.notes)} />
          </div>
          {donor.eligibilityStatus !== "ELIGIBLE" && donor.deferralReason ? (
            <div className="md:col-span-3">
              <BloodBankField
                label={`Deferral${donor.deferredUntil ? ` until ${formatDate(donor.deferredUntil)}` : ""}`}
                value={donor.deferralReason}
              />
            </div>
          ) : null}
          <div className="md:col-span-3">
            <BloodBankField
              label="Previous donation dates"
              value={
                history.previousDonationDates.length > 0
                  ? history.previousDonationDates.map((date) => formatDate(date)).join(", ")
                  : "None yet"
              }
            />
          </div>
          <BloodBankField label="Registered" value={formatDateTime(donor.createdAt)} />
          <BloodBankField label="Donations" value={String(history.donationCount)} />
        </div>
        <p className="mt-2 text-[0.625rem] text-gray-500 dark:text-zinc-400">
          Each history list shows at most {history.limitPerSection} most recent rows.
        </p>
      </TabsContent>

      <TabsContent value="donations">
        <HistoryTable
          rows={history.donations}
          rowKey={(row) => row.collectionId}
          empty="No donations recorded"
          columns={[
            { header: "Collection", cell: (r) => (
              <button
                type="button"
                className="hover:underline"
                style={{ fontWeight: 600 }}
                onClick={() => navigateTo(`/blood-bank/collections/${r.collectionId}`)}
              >
                {r.collectionNumber}
              </button>
            ) },
            { header: "Collected", cell: (r) => formatDateTime(r.collectedAt) },
            { header: "Type", cell: (r) => dash(r.donationType) },
            { header: "Volume", cell: (r) => formatVolume(r.volumeMl) },
            { header: "Unit", cell: (r) => dash(r.unitNumber) },
            { header: "Unit status", cell: (r) => r.unitStatus ? <BloodBankStatusBadge status={r.unitStatus} /> : "—" },
          ]}
        />
      </TabsContent>

      <TabsContent value="eligibility">
        <HistoryTable
          rows={history.eligibilityHistory}
          rowKey={(row) => row.id}
          empty="No eligibility assessments"
          columns={[
            { header: "Assessed", cell: (r) => formatDateTime(r.assessedAt) },
            { header: "Outcome", cell: (r) => <BloodBankStatusBadge status={r.status} /> },
            { header: "Deferred until", cell: (r) => formatDate(r.deferredUntil) },
            { header: "Reason", cell: (r) => dash(r.reason) },
          ]}
        />
      </TabsContent>

      <TabsContent value="screenings">
        <HistoryTable
          rows={history.screeningHistory}
          rowKey={(row) => row.id}
          empty="No screenings"
          columns={[
            { header: "Screening", cell: (r) => r.screeningNumber },
            { header: "Test", cell: (r) => r.testType },
            { header: "Screened", cell: (r) => formatDateTime(r.screenedAt) },
            { header: "Result", cell: (r) => <BloodBankStatusBadge status={r.resultStatus} /> },
            { header: "Verified", cell: (r) => (r.verified ? "Yes" : "No") },
          ]}
        />
      </TabsContent>

      <TabsContent value="deferrals">
        <HistoryTable
          rows={history.deferralHistory}
          rowKey={(row) => row.id}
          empty="No deferrals"
          columns={[
            { header: "Date", cell: (r) => formatDateTime(r.assessedAt) },
            { header: "Type", cell: (r) => <BloodBankStatusBadge status={r.status} /> },
            { header: "Until", cell: (r) => formatDate(r.deferredUntil) },
            { header: "Reason", cell: (r) => dash(r.reason) },
          ]}
        />
      </TabsContent>

      <TabsContent value="collections">
        <HistoryTable
          rows={history.collections}
          rowKey={(row) => row.id}
          empty="No collections"
          columns={[
            { header: "Collection", cell: (r) => (
              <button
                type="button"
                className="hover:underline"
                style={{ fontWeight: 600 }}
                onClick={() => navigateTo(`/blood-bank/collections/${r.id}`)}
              >
                {r.collectionNumber}
              </button>
            ) },
            { header: "Collected", cell: (r) => formatDateTime(r.collectedAt) },
            { header: "Type", cell: (r) => dash(r.donationType) },
            { header: "Volume", cell: (r) => formatVolume(r.volumeMl) },
            { header: "Status", cell: (r) => <BloodBankStatusBadge status={r.status} /> },
          ]}
        />
      </TabsContent>

      <TabsContent value="units">
        <HistoryTable
          rows={history.unitsGenerated}
          rowKey={(row) => row.id}
          empty="No units generated"
          columns={[
            { header: "Unit", cell: (r) => (
              <button
                type="button"
                className="hover:underline"
                style={{ fontWeight: 600 }}
                onClick={() => navigateTo(`/blood-bank/inventory/units/${r.id}`)}
              >
                {r.unitNumber}
              </button>
            ) },
            { header: "Blood group", cell: (r) => r.bloodGroup },
            { header: "Collected", cell: (r) => formatDateTime(r.collectedAt) },
            { header: "Status", cell: (r) => <BloodBankStatusBadge status={r.status} /> },
          ]}
        />
      </TabsContent>

      <TabsContent value="testing">
        <HistoryTable
          rows={history.testingHistory}
          rowKey={(row) => row.id}
          empty="No unit tests"
          columns={[
            { header: "Test", cell: (r) => r.testType },
            { header: "Result", cell: (r) => <BloodBankStatusBadge status={r.resultStatus} /> },
            { header: "Details", cell: (r) => dash(r.result) },
            { header: "Performed", cell: (r) => formatDateTime(r.performedAt) },
            { header: "Verified", cell: (r) => formatDateTime(r.verifiedAt) },
          ]}
        />
      </TabsContent>

      <TabsContent value="activity">
        <div className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black">
          <BloodBankTimeline entries={activity} formatTime={formatDateTime} />
        </div>
      </TabsContent>
    </Tabs>
  );
}
