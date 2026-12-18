"use client";

import { useState } from "react";
import { ArrowRight, Unlock } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { BloodRequest } from "@/services/blood-bank-requests.service";
import type { BloodReservation } from "@/services/blood-bank-reservations.service";
import {
  BloodBankEmptyState,
  BloodBankStatusBadge,
  BloodGroupBadge,
  useBloodBankCan,
} from "./blood-bank-ui";
import {
  describeTimeLeft,
  formatDateTime,
  TONE_STYLES,
} from "./blood-bank.helpers";
import { useComponentLabels } from "./BloodBankFlowLabels";
import { BloodBankReservationReleaseDialog } from "./BloodBankReservationDialogs";
import {
  getReservationActions,
  reservationExpiryTone,
} from "./reservation.helpers";

const ISSUE_CREATE = "tenant:blood_bank.issue:create";

export function BloodBankRequestReservationPanel({
  request,
  reservations,
  onChanged,
}: {
  request: BloodRequest;
  reservations: BloodReservation[];
  onChanged: () => void;
}) {
  const { navigateTo } = useTenantDashboardContext();
  const can = useBloodBankCan();
  const labels = useComponentLabels(reservations.map((row) => row.componentId));
  const [releasing, setReleasing] = useState<BloodReservation | null>(null);
  const now = new Date();

  return (
    <Card className="p-0 overflow-hidden">
      <div className="border-b border-gray-200 dark:border-zinc-800 px-4 py-3">
        <h3 className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
          Reservations
        </h3>
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          Units held for this request. Release one to return it to stock.
        </p>
      </div>

      {reservations.length === 0 ? (
        <BloodBankEmptyState
          title="No reservations yet"
          description="Reserve a unit from a compatible cross-match."
        />
      ) : (
        <ul className="divide-y divide-gray-100 dark:divide-zinc-900">
          {reservations.map((reservation) => {
            const label = labels[reservation.componentId];
            const tone = reservationExpiryTone(reservation.expiresAt, reservation.status, now);
            const active = reservation.status === "ACTIVE";
            return (
              <li
                key={reservation.id}
                className="flex flex-col gap-2 px-4 py-3 md:flex-row md:items-center md:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm" style={{ fontWeight: 600 }}>
                      {reservation.reservationNumber}
                    </span>
                    <BloodBankStatusBadge status={reservation.status} />
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-600 dark:text-zinc-400">
                    <span>{label?.componentNumber ?? "Component"}</span>
                    <BloodGroupBadge group={label?.bloodGroup} />
                    <span>Reserved {formatDateTime(reservation.reservedAt)}</span>
                  </div>
                  {active && reservation.expiresAt ? (
                    <div
                      className="text-xs"
                      style={tone === "neutral" ? undefined : { color: TONE_STYLES[tone].color, fontWeight: 600 }}
                    >
                      Expires {formatDateTime(reservation.expiresAt)} ·{" "}
                      {describeTimeLeft(reservation.expiresAt, now)}
                    </div>
                  ) : null}
                  {reservation.status === "RELEASED" && reservation.releaseReason ? (
                    <div className="text-xs text-gray-600 dark:text-zinc-400">
                      Released: {reservation.releaseReason}
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  {active && can(ISSUE_CREATE) ? (
                    <Button
                      size="sm"
                      className="h-8 gap-1.5"
                      onClick={() =>
                        navigateTo(
                          `/blood-bank/issues?requestId=${encodeURIComponent(request.id)}&reservationId=${encodeURIComponent(reservation.id)}`,
                        )
                      }
                    >
                      Issue <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                  {getReservationActions(reservation.status, can).includes("release") ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 gap-1.5"
                      onClick={() => setReleasing(reservation)}
                    >
                      <Unlock className="h-3.5 w-3.5" /> Release
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <BloodBankReservationReleaseDialog
        reservation={releasing}
        onClose={() => setReleasing(null)}
        onDone={() => {
          setReleasing(null);
          onChanged();
        }}
      />
    </Card>
  );
}
