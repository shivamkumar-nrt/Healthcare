"use client";

import { useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  bloodBankCrossMatchService,
  type BloodCrossMatch,
} from "@/services/blood-bank-crossmatch.service";
import {
  bloodBankReservationsService,
  type BloodReservation,
} from "@/services/blood-bank-reservations.service";
import type { BloodRequest } from "@/services/blood-bank-requests.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { BloodBankConfirmDialog } from "./BloodBankBanksConfirmDialog";
import { BloodBankCollectionReasonDialog } from "./BloodBankCollectionReasonDialog";
import { useComponentLabels } from "./BloodBankFlowLabels";
import { BloodBankRequestPicker } from "./BloodBankRequestPickers";
import {
  reservationCreateSchema,
  type ReservationCreateValues,
} from "./crossmatch.validation";
import { canReserve } from "./reservation.helpers";

function FieldError({ message }: { message?: string }) {
  return message ? <p className="text-xs text-red-600 mt-1">{message}</p> : null;
}

/**
 * New reservation: pick an approved request, then one of its COMPATIBLE
 * cross-matches. A lost race ("already reserved") keeps the dialog open and
 * shows the server's message as written.
 */
export function BloodBankReservationCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (reservation: BloodReservation) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <CreateBody onClose={() => onOpenChange(false)} onCreated={onCreated} />
      ) : null}
    </Dialog>
  );
}

interface Candidate {
  crossMatch: BloodCrossMatch;
  blockedReason: string | null;
}

function CreateBody({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (reservation: BloodReservation) => void;
}) {
  const [request, setRequest] = useState<BloodRequest | null>(null);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const {
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ReservationCreateValues>({
    resolver: zodResolver(reservationCreateSchema),
    defaultValues: { requestId: "", crossMatchId: "" },
  });
  const crossMatchId = useWatch({ control, name: "crossMatchId" });
  const labels = useComponentLabels(
    (candidates ?? []).map((candidate) => candidate.crossMatch.componentId),
  );

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    Promise.all([
      bloodBankCrossMatchService.listForRequest(request.id, "COMPATIBLE"),
      bloodBankReservationsService.listForRequest(request.id),
    ])
      .then(([crossMatches, reservations]) => {
        if (cancelled) return;
        setCandidates(
          crossMatches.data.map((crossMatch) => {
            const rule = canReserve({
              crossMatch,
              request,
              reservations: reservations.data,
              canCreate: true,
            });
            return { crossMatch, blockedReason: rule.reason };
          }),
        );
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : "Failed to load cross-matches";
        setLoadError(message);
        setCandidates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [request]);

  const selected = candidates?.find((candidate) => candidate.crossMatch.id === crossMatchId);

  const submit = handleSubmit(async (values) => {
    if (!selected) return;
    try {
      const created = await bloodBankReservationsService.create({
        requestId: values.requestId,
        crossMatchId: values.crossMatchId,
        componentId: selected.crossMatch.componentId,
      });
      toast.success(`Reservation ${created.reservationNumber} created`);
      onCreated(created);
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create reservation";
      setError("root", { type: "server", message });
      toast.error(message);
    }
  });

  return (
    <DialogContent className="sm:max-w-lg">
      <DialogHeader>
        <DialogTitle>New reservation</DialogTitle>
        <DialogDescription>
          Reserve a unit with a compatible cross-match for an approved request.
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={submit} noValidate className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="rsv-requestId" className="text-xs">
            Approved request <RequiredMark />
          </Label>
          <BloodBankRequestPicker
            id="rsv-requestId"
            value={request}
            invalid={Boolean(errors.requestId)}
            onChange={(next) => {
              setRequest(next);
              setCandidates(null);
              setLoadError(null);
              setValue("requestId", next?.id ?? "", { shouldValidate: true });
              setValue("crossMatchId", "");
            }}
          />
          <FieldError message={errors.requestId?.message} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="rsv-crossMatchId" className="text-xs">
            Compatible cross-match <RequiredMark />
          </Label>
          <Select
            value={crossMatchId}
            onValueChange={(next) => setValue("crossMatchId", next, { shouldValidate: true })}
            disabled={!request || candidates === null}
          >
            <SelectTrigger id="rsv-crossMatchId" className="h-9 text-sm w-full">
              <SelectValue
                placeholder={
                  !request
                    ? "Select a request first"
                    : candidates === null
                      ? "Loading..."
                      : "Select a cross-match"
                }
              />
            </SelectTrigger>
            <SelectContent>
              {(candidates ?? []).map(({ crossMatch, blockedReason }) => {
                const label = labels[crossMatch.componentId];
                return (
                  <SelectItem
                    key={crossMatch.id}
                    value={crossMatch.id}
                    disabled={blockedReason !== null}
                  >
                    {crossMatch.crossMatchNumber} · {label?.componentNumber ?? "Component"}
                    {label ? ` · ${label.bloodGroup}` : ""}
                    {blockedReason ? ` (${blockedReason})` : ""}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
          {candidates && candidates.length === 0 && !loadError ? (
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              This request has no compatible cross-match yet. Create and record one first.
            </p>
          ) : null}
          <FieldError message={errors.crossMatchId?.message} />
        </div>
        {loadError ? <BloodBankErrorBanner message={loadError} /> : null}
        {errors.root?.message ? <BloodBankErrorBanner message={errors.root.message} /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={isSubmitting || !selected}
            style={{ backgroundColor: "var(--brand-primary)", color: "white" }}
          >
            {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Reserve unit
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/** Reserve straight from a request's cross-match row; keeps the server message on a lost race. */
export function BloodBankReserveConfirmDialog({
  request,
  crossMatch,
  componentNumber,
  onClose,
  onDone,
}: {
  request: BloodRequest;
  crossMatch: BloodCrossMatch | null;
  componentNumber: string | null;
  onClose: () => void;
  onDone: (reservation: BloodReservation) => void;
}) {
  if (!crossMatch) return null;
  return (
    <BloodBankConfirmDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Reserve unit"
      description={`Reserve ${componentNumber ?? "this unit"} for ${request.requestNumber} using cross-match ${crossMatch.crossMatchNumber}. The unit is held until it is issued or the reservation is released or expires.`}
      confirmLabel="Reserve"
      destructive={false}
      onConfirm={async () => {
        const created = await bloodBankReservationsService.create({
          requestId: request.id,
          componentId: crossMatch.componentId,
          crossMatchId: crossMatch.id,
        });
        toast.success(`Reservation ${created.reservationNumber} created`);
        onDone(created);
      }}
    />
  );
}

export function BloodBankReservationReleaseDialog({
  reservation,
  onClose,
  onDone,
}: {
  reservation: BloodReservation | null;
  onClose: () => void;
  onDone: (updated: BloodReservation) => void;
}) {
  if (!reservation) return null;
  return (
    <BloodBankCollectionReasonDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title="Release reservation"
      description={`Release ${reservation.reservationNumber}. The unit returns to available stock and can be reserved for another request.`}
      confirmLabel="Release reservation"
      onConfirm={async (reason) => {
        const updated = await bloodBankReservationsService.release(reservation.id, reason);
        toast.success(`Reservation ${updated.reservationNumber} released`);
        onDone(updated);
      }}
    />
  );
}
