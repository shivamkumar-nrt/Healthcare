"use client";

import { useMemo } from "react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Card } from "@/components/ui/card";
import type {
  BloodBankTraceability,
  TraceRecord,
} from "@/services/blood-bank-units.service";
import {
  BloodBankDetailSection,
  BloodBankField,
  BloodBankStatusBadge,
  BloodBankTimeline,
  BloodGroupBadge,
  type TimelineEntry,
} from "./blood-bank-ui";
import { useBloodBankTestTypeLabel } from "./use-test-type-label";
import {
  describeTimeLeft,
  formatDateTime,
  formatVolume,
  humanizeStatus,
} from "./blood-bank.helpers";
import { timelineEventTone } from "./scan.helpers";

const RECORD_SECTIONS: Array<{
  key: keyof Pick<
    BloodBankTraceability,
    | "crossMatches"
    | "reservations"
    | "issues"
    | "transfusions"
    | "reactions"
    | "returns"
    | "transfers"
    | "expiryEvents"
    | "disposals"
    | "wastages"
  >;
  title: string;
}> = [
  { key: "crossMatches", title: "Cross-match" },
  { key: "reservations", title: "Reservations" },
  { key: "issues", title: "Issues" },
  { key: "transfusions", title: "Transfusions" },
  { key: "reactions", title: "Reactions" },
  { key: "returns", title: "Returns" },
  { key: "transfers", title: "Transfers" },
  { key: "expiryEvents", title: "Expiry events" },
  { key: "disposals", title: "Disposals" },
  { key: "wastages", title: "Wastage" },
];

function MutedNote({ children }: { children: string }) {
  return <p className="mt-3 text-xs text-gray-500 dark:text-zinc-400">{children}</p>;
}

function RecordList({
  records,
  componentNumbers,
}: {
  records: TraceRecord[];
  componentNumbers: Map<string, string>;
}) {
  return (
    <ul className="divide-y divide-gray-100 dark:divide-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-800">
      {records.map((record) => (
        <li key={record.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div>
            <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
              {record.number}
            </div>
            <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
              {record.componentId ? `${componentNumbers.get(record.componentId) ?? "Component"} · ` : ""}
              {formatDateTime(record.occurredAt)}
            </div>
          </div>
          <BloodBankStatusBadge status={record.status} />
        </li>
      ))}
    </ul>
  );
}

export function BloodBankUnitTraceability({ data }: { data: BloodBankTraceability }) {
  const testLabel = useBloodBankTestTypeLabel();
  const { navigateTo } = useTenantDashboardContext();
  const now = useMemo(() => new Date(), []);
  const componentNumbers = useMemo(
    () => new Map(data.components.map((c) => [c.id, c.componentNumber])),
    [data.components],
  );
  const { unit, donor, collection } = data;
  const inventoryEntries = Object.entries(data.inventory).filter(([, count]) => count > 0);

  return (
    <Card className="p-0 overflow-hidden">
      <BloodBankDetailSection title="Unit information" description="The collected bag.">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <BloodBankField label="Unit number" value={unit.unitNumber} />
          <BloodBankField label="Blood group" value={<BloodGroupBadge group={unit.bloodGroup} />} />
          <BloodBankField label="Status" value={<BloodBankStatusBadge status={unit.status} />} />
          <BloodBankField label="Volume" value={formatVolume(unit.volumeMl)} />
          <BloodBankField label="Collected" value={formatDateTime(unit.collectedAt)} />
          <BloodBankField label="Released" value={formatDateTime(unit.releasedAt)} />
          <BloodBankField label="Blood bank" value={unit.bloodBank?.name ?? "—"} />
          <BloodBankField label="Labels printed" value={unit.labelPrintCount} />
        </div>
        {unit.rejectionReason ? (
          <div className="mt-4">
            <BloodBankField label="Rejection reason" value={unit.rejectionReason} />
          </div>
        ) : null}
      </BloodBankDetailSection>

      <BloodBankDetailSection title="Donor" description="Donor reference for this unit.">
        {donor ? (
          <>
            <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
              <BloodBankField label="Donor number" value={donor.donorNumber} />
              <BloodBankField label="Blood group" value={<BloodGroupBadge group={donor.bloodGroup} />} />
              {donor.identity ? (
                <>
                  <BloodBankField label="Name" value={donor.identity.fullName} />
                  <BloodBankField label="Contact" value={donor.identity.contactNumber ?? "—"} />
                </>
              ) : null}
            </div>
            {!donor.identity ? <MutedNote>Donor details hidden for your role</MutedNote> : null}
          </>
        ) : (
          <p className="text-xs text-gray-500 dark:text-zinc-400">No donor on record.</p>
        )}
      </BloodBankDetailSection>

      <BloodBankDetailSection title="Collection">
        {collection ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            <BloodBankField label="Collection number" value={collection.collectionNumber} />
            <BloodBankField label="Status" value={<BloodBankStatusBadge status={collection.status} />} />
            <BloodBankField label="Collected" value={formatDateTime(collection.collectedAt)} />
            <BloodBankField label="Collection type" value={collection.collectionType ?? "—"} />
            <BloodBankField label="Donation type" value={collection.donationType ?? "—"} />
          </div>
        ) : (
          <p className="text-xs text-gray-500 dark:text-zinc-400">No collection record.</p>
        )}
      </BloodBankDetailSection>

      <BloodBankDetailSection title="Testing" description="Unit tests and their verification.">
        {data.tests.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">No tests recorded.</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-800">
            {data.tests.map((test) => (
              <li key={test.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div>
                  <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {testLabel(test.testType)}
                  </div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    Performed {formatDateTime(test.performedAt)} · Verified {formatDateTime(test.verifiedAt)}
                  </div>
                </div>
                <BloodBankStatusBadge status={test.resultStatus} />
              </li>
            ))}
          </ul>
        )}
      </BloodBankDetailSection>

      <BloodBankDetailSection title="Components" description="Products processed from this unit.">
        {data.components.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">Not processed into components yet.</p>
        ) : (
          <ul className="divide-y divide-gray-100 dark:divide-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-800">
            {data.components.map((component) => (
              <li key={component.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div>
                  <button
                    onClick={() => navigateTo(`/blood-bank/inventory/${component.id}`)}
                    className="text-sm text-gray-900 dark:text-white hover:underline"
                    style={{ fontWeight: 600 }}
                  >
                    {component.componentNumber}
                  </button>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    {component.componentCode} · {component.storageLocationName ?? "No location"} ·{" "}
                    {describeTimeLeft(component.expiresAt, now)}
                  </div>
                </div>
                <BloodBankStatusBadge status={component.status} />
              </li>
            ))}
          </ul>
        )}
      </BloodBankDetailSection>

      <BloodBankDetailSection title="Inventory" description="Components per inventory status.">
        {inventoryEntries.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">No components in inventory.</p>
        ) : (
          <div className="flex flex-wrap gap-3">
            {inventoryEntries.map(([status, count]) => (
              <div key={status} className="flex items-center gap-2">
                <BloodBankStatusBadge status={status} />
                <span className="text-sm tabular-nums" style={{ fontWeight: 600 }}>
                  {count}
                </span>
              </div>
            ))}
          </div>
        )}
      </BloodBankDetailSection>

      {data.requests.length > 0 ? (
        <BloodBankDetailSection title="Requests" description="Requests this unit's components were held for.">
          <ul className="divide-y divide-gray-100 dark:divide-zinc-900 rounded-lg border border-gray-200 dark:border-zinc-800">
            {data.requests.map((request) => (
              <li key={request.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div>
                  <div className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    {request.requestNumber}
                  </div>
                  <div className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
                    {request.componentCode}
                    {request.patient
                      ? ` · ${request.patient.fullName} (${request.patient.patientNumber})`
                      : ""}
                  </div>
                </div>
                <BloodBankStatusBadge status={request.status} />
              </li>
            ))}
          </ul>
          {!data.access.patientIdentity ? <MutedNote>Patient details hidden for your role</MutedNote> : null}
        </BloodBankDetailSection>
      ) : null}

      {RECORD_SECTIONS.map(({ key, title }) =>
        data[key].length > 0 ? (
          <BloodBankDetailSection key={key} title={title}>
            <RecordList records={data[key]} componentNumbers={componentNumbers} />
          </BloodBankDetailSection>
        ) : null,
      )}
    </Card>
  );
}

export function BloodBankUnitAuditTimeline({ data }: { data: BloodBankTraceability }) {
  const entries: TimelineEntry[] = useMemo(() => {
    const numbers = new Map(data.components.map((c) => [c.id, c.componentNumber]));
    return data.timeline.map((event) => {
      const parts = [
        event.componentId ? numbers.get(event.componentId) : undefined,
        event.fromStatus || event.toStatus
          ? `${humanizeStatus(event.fromStatus)} → ${humanizeStatus(event.toStatus)}`
          : undefined,
      ].filter((part): part is string => Boolean(part));
      return {
        id: event.id,
        title: humanizeStatus(event.eventType),
        subtitle: parts.length > 0 ? parts.join(" · ") : undefined,
        at: event.occurredAt,
        tone: timelineEventTone(event.eventType),
      };
    });
  }, [data.timeline, data.components]);

  return (
    <Card className="p-0 overflow-hidden">
      <BloodBankDetailSection
        title="Audit timeline"
        description="Append-only lifecycle events, oldest first."
      >
        <BloodBankTimeline entries={entries} formatTime={formatDateTime} />
      </BloodBankDetailSection>
    </Card>
  );
}
