"use client";

import { useState } from "react";
import { Loader2, Send } from "lucide-react";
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
import { Textarea } from "@/components/ui/textarea";
import { labService, type LabOrder } from "@/services/lab.service";
import { joinRefs } from "@/lib/display-ref";

/** Kept in step with the API's `MaxLength` on `labObservations`. */
export const LAB_OBSERVATIONS_MAX_LENGTH = 4000;

/**
 * Marking a lab order delivered, with the lab's observations to confirm or
 * edit on the way (27-10-2026). The Lab Instructions are the doctor's and
 * are shown as they came; the lab writes only its observations.
 */
export function MarkDeliveredDialog({
  order,
  open,
  onOpenChange,
  onDelivered,
}: {
  order: Pick<LabOrder, "id" | "notes" | "labObservations">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDelivered: (order: LabOrder) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        {/* Keyed by order so reopening starts from what is saved. */}
        {open ? (
          <MarkDeliveredForm
            key={order.id}
            order={order}
            onCancel={() => onOpenChange(false)}
            onDelivered={(updated) => {
              onOpenChange(false);
              onDelivered(updated);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function MarkDeliveredForm({
  order,
  onCancel,
  onDelivered,
}: {
  order: Pick<LabOrder, "id" | "notes" | "labObservations">;
  onCancel: () => void;
  onDelivered: (order: LabOrder) => void;
}) {
  const [observations, setObservations] = useState(order.labObservations ?? "");
  const [saving, setSaving] = useState(false);
  const instructions = order.notes?.trim() ?? "";

  const deliver = async () => {
    setSaving(true);
    try {
      const updated = await labService.updateOrderStatus(order.id, "Delivered", {
        labObservations: observations.trim(),
      });
      toast.success(`${order.id} report delivered`);
      onDelivered(updated);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to deliver report");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <DialogHeader>
        <DialogTitle>{joinRefs(["Mark", order.id, "delivered"], " ")}</DialogTitle>
        <DialogDescription>
          Add or check the lab&apos;s observations before the report is marked delivered.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-3">
        {instructions ? (
          <div>
            <p className="mb-1 text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
              Lab Instructions (from the doctor)
            </p>
            <p className="whitespace-pre-wrap rounded-md border border-gray-200 bg-gray-50 p-2.5 text-xs text-gray-700 dark:border-zinc-800 dark:bg-zinc-900/50 dark:text-zinc-300">
              {instructions}
            </p>
          </div>
        ) : null}
        <div>
          <Label htmlFor={`lab-observations-${order.id}`} className="mb-1.5 block text-xs">
            Lab Observations
          </Label>
          <Textarea
            id={`lab-observations-${order.id}`}
            value={observations}
            onChange={(event) => setObservations(event.target.value)}
            maxLength={LAB_OBSERVATIONS_MAX_LENGTH}
            rows={4}
            placeholder="What the lab observed about the sample or the results"
          />
        </div>
      </div>

      <DialogFooter>
        <Button variant="outline" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
        <Button onClick={() => void deliver()} disabled={saving} className="gap-1.5">
          {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          Mark Delivered
        </Button>
      </DialogFooter>
    </>
  );
}
