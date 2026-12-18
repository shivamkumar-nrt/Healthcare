"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CheckCircle2, OctagonX, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  bloodBankTransfusionsService,
  type BloodBankTransfusion,
} from "@/services/blood-bank-transfusions.service";
import {
  BloodBankErrorBanner,
  BloodBankField,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import { useComponentRefs, useIssueRefs, useRequestRefs } from "./BloodBankIssueRefs";
import {
  BloodBankTransfusionCompleteDialog,
  BloodBankTransfusionStopDialog,
} from "./BloodBankTransfusionActionDialogs";
import { BloodBankTransfusionObservationForm } from "./BloodBankTransfusionObservationForm";
import { buildMonitoringRows, getTransfusionActions } from "./transfusion.helpers";

interface Props {
  transfusionId: string | null;
  onClose: () => void;
  /** Called after any change so the list behind the sheet refreshes. */
  onChanged: () => void;
  onReportReaction: (transfusion: BloodBankTransfusion) => void;
}

export function BloodBankTransfusionSheet({
  transfusionId,
  onClose,
  onChanged,
  onReportReaction,
}: Props) {
  const can = useBloodBankCan();
  const [data, setData] = useState<BloodBankTransfusion | null>(null);
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const [stopping, setStopping] = useState(false);

  const load = useCallback(async (id: string) => {
    setError(null);
    try {
      setData(await bloodBankTransfusionsService.get(id));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Failed to load transfusion");
    } finally {
      setLoadedId(id);
    }
  }, []);

  useEffect(() => {
    if (!transfusionId) return;
    setData(null);
    void load(transfusionId);
  }, [transfusionId, load]);

  const loading = Boolean(transfusionId) && loadedId !== transfusionId && !error;
  const components = useComponentRefs([data?.componentId]);
  const issues = useIssueRefs([data?.issueId]);
  const requests = useRequestRefs([data?.requestId]);
  const component = data ? components[data.componentId] : null;
  const actions = data ? getTransfusionActions(data.status, can) : [];
  const rows = useMemo(() => buildMonitoringRows(data?.monitoring ?? []), [data]);

  const changed = (updated: BloodBankTransfusion) => {
    setData(updated);
    onChanged();
  };

  return (
    <>
      <Sheet open={transfusionId !== null} onOpenChange={(next) => !next && onClose()}>
        <SheetContent className="w-full sm:max-w-lg overflow-y-auto">
          <SheetHeader variant="brand">
            <SheetTitle>{data?.transfusionNumber ?? "Transfusion"}</SheetTitle>
            <SheetDescription>Transfusion details and monitoring</SheetDescription>
          </SheetHeader>
          <div className="space-y-5 px-4 pb-6">
            {error ? <BloodBankErrorBanner message={error} /> : null}
            {loading ? (
              <div className="space-y-2">
                <Skeleton className="h-6 w-1/2" />
                <Skeleton className="h-24 w-full" />
              </div>
            ) : null}
            {data ? (
              <>
                <div className="flex items-center gap-2">
                  <BloodBankStatusBadge status={data.status} />
                  <BloodGroupBadge group={component?.bloodGroup} />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <BloodBankField label="Issue" value={issues[data.issueId]?.issueNumber ?? "—"} />
                  <BloodBankField
                    label="Request"
                    value={requests[data.requestId]?.requestNumber ?? "—"}
                  />
                  <BloodBankField label="Component" value={component?.componentNumber ?? "—"} />
                  <BloodBankField label="Started at" value={formatDateTime(data.startedAt)} />
                  <BloodBankField label="Ended at" value={formatDateTime(data.endedAt)} />
                </div>
                {data.remarks ? (
                  <BloodBankField label="Remarks" value={<span className="whitespace-pre-line">{data.remarks}</span>} />
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {actions.includes("complete") ? (
                    <Button type="button" size="sm" className="gap-1.5" onClick={() => setCompleting(true)}>
                      <CheckCircle2 className="h-3.5 w-3.5" /> Complete
                    </Button>
                  ) : null}
                  {actions.includes("stop") ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-red-600"
                      onClick={() => setStopping(true)}
                    >
                      <OctagonX className="h-3.5 w-3.5" /> Stop
                    </Button>
                  ) : null}
                  {actions.includes("reportReaction") ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="gap-1.5"
                      onClick={() => onReportReaction(data)}
                    >
                      <TriangleAlert className="h-3.5 w-3.5" /> Report reaction
                    </Button>
                  ) : null}
                </div>

                <section className="space-y-2">
                  <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                    Monitoring
                  </h3>
                  {rows.length === 0 ? (
                    <p className="text-xs text-gray-500 dark:text-zinc-400">
                      No observations recorded yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
                      <table className="w-full text-xs">
                        <thead className="bg-gray-50 text-left text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
                          <tr>
                            <th className="px-3 py-2" style={{ fontWeight: 600 }}>Time</th>
                            <th className="px-3 py-2" style={{ fontWeight: 600 }}>Readings</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((row) => (
                            <tr key={row.key} className="border-t border-gray-200 align-top dark:border-zinc-800">
                              <td className="whitespace-nowrap px-3 py-2">
                                {formatDateTime(row.recordedAt)}
                              </td>
                              <td className="px-3 py-2">
                                {row.readings.map((reading) => (
                                  <span key={reading.label} className="mr-3 inline-block">
                                    <span className="text-gray-500 dark:text-zinc-400">
                                      {reading.label}:
                                    </span>{" "}
                                    {reading.value}
                                  </span>
                                ))}
                                {row.note ? <div className="mt-0.5 italic">{row.note}</div> : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {actions.includes("observe") ? (
                  <section className="space-y-2 border-t border-gray-200 pt-4 dark:border-zinc-800">
                    <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                      Add observation
                    </h3>
                    <BloodBankTransfusionObservationForm
                      transfusionId={data.id}
                      onSaved={changed}
                    />
                  </section>
                ) : null}
              </>
            ) : null}
          </div>
        </SheetContent>
      </Sheet>

      {data && completing ? (
        <BloodBankTransfusionCompleteDialog
          transfusion={data}
          onClose={() => setCompleting(false)}
          onDone={(updated) => {
            setCompleting(false);
            changed(updated);
          }}
        />
      ) : null}
      {data && stopping ? (
        <BloodBankTransfusionStopDialog
          transfusion={data}
          onClose={() => setStopping(false)}
          onDone={(updated) => {
            setStopping(false);
            changed(updated);
          }}
        />
      ) : null}
    </>
  );
}
