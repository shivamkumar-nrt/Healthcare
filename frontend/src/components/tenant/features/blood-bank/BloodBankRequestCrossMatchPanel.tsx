"use client";

import { useState } from "react";
import { Plus, ShieldCheck } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { BloodCrossMatch } from "@/services/blood-bank-crossmatch.service";
import type { BloodRequest } from "@/services/blood-bank-requests.service";
import type { BloodReservation } from "@/services/blood-bank-reservations.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import { formatDateTime } from "./blood-bank.helpers";
import {
  BloodBankCrossMatchActionDialogs,
  BloodBankCrossMatchCreateDialog,
} from "./BloodBankCrossMatchDialogs";
import { BloodBankCrossMatchRowMenu } from "./BloodBankCrossMatchRowMenu";
import {
  describeActor,
  useComponentLabels,
  useStaffNames,
} from "./BloodBankFlowLabels";
import { BloodBankReserveConfirmDialog } from "./BloodBankReservationDialogs";
import {
  CROSSMATCH_PERMISSIONS,
  getCrossMatchActions,
  type CrossMatchRowAction,
} from "./crossmatch.helpers";
import { isAllocatableRequest } from "./request.helpers";
import { canReserve, RESERVATION_PERMISSIONS } from "./reservation.helpers";

export function BloodBankRequestCrossMatchPanel({
  request,
  crossMatches,
  reservations,
  onChanged,
}: {
  request: BloodRequest;
  crossMatches: BloodCrossMatch[];
  reservations: BloodReservation[];
  onChanged: () => void;
}) {
  const { user } = useAuth();
  const can = useBloodBankCan();
  const staffNames = useStaffNames();
  const componentLabels = useComponentLabels(crossMatches.map((row) => row.componentId));

  const [createOpen, setCreateOpen] = useState(false);
  const [pending, setPending] = useState<{
    action: CrossMatchRowAction;
    crossMatch: BloodCrossMatch;
  } | null>(null);
  const [reserving, setReserving] = useState<BloodCrossMatch | null>(null);

  const canCreate = can(CROSSMATCH_PERMISSIONS.create) && isAllocatableRequest(request.status);

  return (
    <Card className="p-0 overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-gray-200 dark:border-zinc-800 px-4 py-3">
        <div>
          <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
            Cross-matches
          </h3>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            Match available units to the patient sample, then reserve a compatible one.
          </p>
        </div>
        {canCreate ? (
          <Button size="sm" className="h-8 gap-1.5" onClick={() => setCreateOpen(true)}>
            <Plus className="h-3.5 w-3.5" /> New cross-match
          </Button>
        ) : null}
      </div>

      {crossMatches.length === 0 ? (
        <BloodBankEmptyState
          title="No cross-matches yet"
          description={
            isAllocatableRequest(request.status)
              ? "Create a cross-match to start allocating units."
              : "Cross-matching opens once the request is approved."
          }
        />
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-zinc-900">
          {crossMatches.map((crossMatch) => {
            const label = componentLabels[crossMatch.componentId];
            const rule = canReserve({
              crossMatch,
              request,
              reservations,
              canCreate: can(RESERVATION_PERMISSIONS.create),
            });
            const actions = getCrossMatchActions(crossMatch, can);
            return (
              <li
                key={crossMatch.id}
                className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm" style={{ fontWeight: 600 }}>
                      {crossMatch.crossMatchNumber}
                    </span>
                    <BloodBankStatusBadge status={crossMatch.status} />
                    {crossMatch.verifiedAt ? (
                      <span className="inline-flex items-center gap-1 text-xs text-emerald-600">
                        <ShieldCheck className="h-3.5 w-3.5" /> Verified
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                    <span>{label?.componentNumber ?? "Component"}</span>
                    <BloodGroupBadge group={label?.bloodGroup} />
                    <span>Sample {crossMatch.sampleReference}</span>
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {crossMatch.performedAt
                      ? `Result by ${describeActor(crossMatch.performedByUserId, user?.id, staffNames)} · ${formatDateTime(crossMatch.performedAt)}`
                      : `Created ${formatDateTime(crossMatch.createdAt)}`}
                    {crossMatch.verifiedAt
                      ? ` · Verified by ${describeActor(crossMatch.verifiedByUserId, user?.id, staffNames)}`
                      : ""}
                  </div>
                  {crossMatch.remarks ? (
                    <div className="text-xs text-gray-600 dark:text-zinc-400">
                      {crossMatch.remarks}
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {crossMatch.status === "COMPATIBLE" ? (
                    <span title={rule.reason ?? undefined}>
                      <Button
                        size="sm"
                        className="h-8"
                        disabled={!rule.enabled}
                        onClick={() => setReserving(crossMatch)}
                      >
                        Reserve
                      </Button>
                    </span>
                  ) : null}
                  <BloodBankCrossMatchRowMenu
                    actions={actions}
                    onSelect={(action) => setPending({ action, crossMatch })}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <BloodBankCrossMatchCreateDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        fixedRequest={request}
        onCreated={onChanged}
      />
      <BloodBankCrossMatchActionDialogs
        pending={pending}
        onClose={() => setPending(null)}
        onDone={() => {
          setPending(null);
          onChanged();
        }}
      />
      <BloodBankReserveConfirmDialog
        request={request}
        crossMatch={reserving}
        componentNumber={reserving ? (componentLabels[reserving.componentId]?.componentNumber ?? null) : null}
        onClose={() => setReserving(null)}
        onDone={() => {
          setReserving(null);
          onChanged();
        }}
      />
    </Card>
  );
}
