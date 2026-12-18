"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import { Textarea } from "@/components/ui/textarea";
import {
  bloodBankInventoryService,
  type BloodBankInventoryItem,
  type BloodBankStorageLocation,
} from "@/services/blood-bank-inventory.service";
import { BloodBankErrorBanner, RequiredMark } from "./blood-bank-ui";
import { mapServerErrorToField } from "./blood-bank.helpers";
import {
  quarantineSchema,
  type QuarantineFormValues,
} from "./inventory.validation";

export type InventoryDialogAction = "quarantine" | "release" | "move";

interface InventoryActionDialogsProps {
  action: InventoryDialogAction | null;
  item: BloodBankInventoryItem | null;
  onClose: () => void;
  onDone: (updated: BloodBankInventoryItem) => void;
}

export function BloodBankInventoryActionDialogs({
  action,
  item,
  onClose,
  onDone,
}: InventoryActionDialogsProps) {
  if (!item || !action) return null;
  return (
    <>
      {action === "quarantine" ? (
        <QuarantineDialog item={item} onClose={onClose} onDone={onDone} />
      ) : null}
      {action === "release" ? (
        <ReleaseDialog item={item} onClose={onClose} onDone={onDone} />
      ) : null}
      {action === "move" ? (
        <MoveLocationDialog item={item} onClose={onClose} onDone={onDone} />
      ) : null}
    </>
  );
}

// Each dialog is mounted only while its action is active, so form state starts fresh every time.
interface DialogProps {
  item: BloodBankInventoryItem;
  onClose: () => void;
  onDone: (updated: BloodBankInventoryItem) => void;
}

function QuarantineDialog({ item, onClose, onDone }: DialogProps) {
  const [rootError, setRootError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<QuarantineFormValues>({
    resolver: zodResolver(quarantineSchema),
    defaultValues: { reason: "" },
  });

  const submit = handleSubmit(
    async (values) => {
      setRootError(null);
      try {
        const updated = await bloodBankInventoryService.quarantine(
          item.id,
          values.reason,
        );
        toast.success(`${item.componentNumber} moved to quarantine`);
        onDone(updated);
      } catch (error) {
        setRootError(mapServerErrorToField(error, [] as const).message);
      }
    },
    () => setFocus("reason"),
  );

  return (
    <Dialog open onOpenChange={(next) => !next && !isSubmitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>Quarantine {item.componentNumber}</DialogTitle>
            <DialogDescription>
              The component is withheld from stock until it is released from
              quarantine.
            </DialogDescription>
          </DialogHeader>
          {rootError ? <BloodBankErrorBanner message={rootError} /> : null}
          <div className="space-y-1.5">
            <Label htmlFor="quarantine-reason" className="text-xs">
              Reason <RequiredMark />
            </Label>
            <Textarea
              id="quarantine-reason"
              rows={3}
              maxLength={1000}
              aria-invalid={Boolean(errors.reason)}
              {...register("reason")}
            />
            {errors.reason ? (
              <p className="text-xs text-red-600">{errors.reason.message}</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Quarantine
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReleaseDialog({ item, onClose, onDone }: DialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const updated = await bloodBankInventoryService.releaseQuarantine(item.id);
      toast.success(`${item.componentNumber} released from quarantine`);
      onDone(updated);
    } catch (caught) {
      // The refusal text says exactly why (unit not released, expired, reactive test).
      setError(mapServerErrorToField(caught, [] as const).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AlertDialog open onOpenChange={(next) => !next && !submitting && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Release {item.componentNumber} from quarantine?</AlertDialogTitle>
          <AlertDialogDescription>
            The component returns to available stock. This is refused unless the
            parent unit is released, the component has not expired and no test is
            reactive or rejected.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {error ? <BloodBankErrorBanner message={error} /> : null}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={submitting}>Cancel</AlertDialogCancel>
          <Button onClick={() => void confirm()} disabled={submitting}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Release from quarantine
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

const NO_LOCATION = "__none__";

function MoveLocationDialog({ item, onClose, onDone }: DialogProps) {
  const [locations, setLocations] = useState<BloodBankStorageLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(item.storageLocationId ?? NO_LOCATION);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    bloodBankInventoryService
      .listActiveStorageLocations(item.bloodBankId)
      .then((response) => {
        if (!cancelled) setLocations(response.data);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(
            caught instanceof Error ? caught.message : "Failed to load storage locations",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [item.bloodBankId]);

  const submit = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const updated = await bloodBankInventoryService.updateLocation(
        item.id,
        selected === NO_LOCATION ? null : selected,
      );
      toast.success("Storage location updated");
      onDone(updated);
    } catch (caught) {
      setError(mapServerErrorToField(caught, [] as const).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open onOpenChange={(next) => !next && !submitting && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Move {item.componentNumber}</DialogTitle>
          <DialogDescription>
            Choose an active storage location of {item.bloodBankName ?? "this blood bank"}, or
            clear the location.
          </DialogDescription>
        </DialogHeader>
        {error ? <BloodBankErrorBanner message={error} /> : null}
        <div className="space-y-1.5">
          <Label htmlFor="move-location" className="text-xs">
            Storage location
          </Label>
          <Select value={selected} onValueChange={setSelected} disabled={loading || submitting}>
            <SelectTrigger id="move-location" className="h-9 text-sm w-full">
              <SelectValue placeholder={loading ? "Loading..." : "Select location"} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_LOCATION}>No location (clear)</SelectItem>
              {locations.map((location) => (
                <SelectItem key={location.id} value={location.id}>
                  {location.name} ({location.code})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={loading || submitting}>
            {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Save location
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
