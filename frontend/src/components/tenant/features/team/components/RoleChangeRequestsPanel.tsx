"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowRight, Check, Loader2, ShieldQuestion, X } from "lucide-react";
import { AppModal } from "@/components/admin/ui/AppModal";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  roleChangeRequestsService,
  type RoleChangeRequestItem,
} from "@/services/role-change-requests.service";

const formatRequestDate = (value: string) =>
  new Date(value).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });

const rejectSchema = z.object({
  note: z
    .string()
    .trim()
    .min(3, "Give the member a reason")
    .max(1000, "Keep it under 1000 characters"),
});

type RejectValues = z.infer<typeof rejectSchema>;

/**
 * Role change requests waiting for a Director.
 *
 * Shown on the Staff page to Directors only, and only while something is
 * waiting. Approving assigns the requested role (the member is signed out so
 * the new role takes effect); rejecting needs a reason, which the member sees.
 */
export function RoleChangeRequestsPanel({
  onChanged,
}: {
  /** The staff list re-reads after an approval changes someone's role. */
  onChanged?: () => void;
}) {
  const [requests, setRequests] = useState<RoleChangeRequestItem[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<RoleChangeRequestItem | null>(
    null,
  );

  const rejectForm = useForm<RejectValues>({
    resolver: zodResolver(rejectSchema),
    defaultValues: { note: "" },
  });

  const load = useCallback(async () => {
    try {
      setRequests(await roleChangeRequestsService.list("Pending"));
    } catch {
      setRequests([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const approve = async (request: RoleChangeRequestItem) => {
    setBusyId(request.id);
    try {
      await roleChangeRequestsService.approve(request.id);
      toast.success(
        `${request.userName} is now ${request.requestedRoleName}.`,
      );
      await load();
      onChanged?.();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not approve the request",
      );
    } finally {
      setBusyId(null);
    }
  };

  const submitReject = async (values: RejectValues) => {
    if (!rejecting) {
      return;
    }
    try {
      await roleChangeRequestsService.reject(rejecting.id, values.note);
      toast.success("Request rejected. The member has been told why.");
      setRejecting(null);
      await load();
    } catch (error) {
      rejectForm.setError("note", {
        type: "server",
        message:
          error instanceof Error ? error.message : "Could not reject the request",
      });
    }
  };

  if (requests.length === 0) {
    return null;
  }

  return (
    <Card className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <ShieldQuestion className="h-4 w-4 text-amber-600" />
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
          Role change requests
        </h3>
        <span className="text-xs text-gray-500 dark:text-zinc-400">
          {requests.length} waiting for a Director
        </span>
      </div>

      <div className="divide-y divide-gray-200 dark:divide-zinc-800">
        {requests.map((request) => (
          <div
            key={request.id}
            className="flex flex-col md:flex-row md:items-center gap-3 py-3"
          >
            <div className="flex-1 min-w-0 space-y-1">
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {request.userName}{" "}
                <span className="text-xs font-normal text-gray-500 dark:text-zinc-400">
                  {request.userEmail}
                </span>
              </p>
              <p className="flex flex-wrap items-center gap-1.5 text-xs text-gray-700 dark:text-zinc-300">
                {request.currentRoleName ?? "No role"}
                <ArrowRight className="h-3 w-3" />
                <b>{request.requestedRoleName}</b>
                <span className="text-gray-400">
                  · {formatRequestDate(request.createdAt)}
                </span>
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400 break-words">
                {request.reason}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busyId === request.id}
                onClick={() => {
                  rejectForm.reset({ note: "" });
                  setRejecting(request);
                }}
              >
                <X className="mr-1 h-3.5 w-3.5" />
                Reject
              </Button>
              <Button
                type="button"
                size="sm"
                className="bg-primary hover:bg-primary-hover text-white"
                disabled={busyId === request.id}
                onClick={() => void approve(request)}
              >
                {busyId === request.id ? (
                  <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="mr-1 h-3.5 w-3.5" />
                )}
                Approve
              </Button>
            </div>
          </div>
        ))}
      </div>

      <AppModal
        open={rejecting !== null}
        onOpenChange={(open) => {
          if (!open && !rejectForm.formState.isSubmitting) {
            setRejecting(null);
          }
        }}
        title="Reject role change"
        description={
          rejecting
            ? `${rejecting.userName} keeps their current role. Tell them why.`
            : undefined
        }
      >
        <form
          onSubmit={rejectForm.handleSubmit(submitReject)}
          className="px-6 py-5 space-y-4"
        >
          <div>
            <Label
              htmlFor="roleChangeRejectNote"
              className="text-xs font-medium text-gray-700 dark:text-zinc-300"
            >
              Reason
            </Label>
            <Textarea
              id="roleChangeRejectNote"
              rows={4}
              maxLength={1000}
              className="mt-1"
              placeholder="e.g. Billing stays with Accounts for now."
              {...rejectForm.register("note")}
            />
            {rejectForm.formState.errors.note?.message ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {rejectForm.formState.errors.note.message}
              </p>
            ) : null}
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setRejecting(null)}
              disabled={rejectForm.formState.isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="destructive"
              disabled={rejectForm.formState.isSubmitting}
            >
              {rejectForm.formState.isSubmitting ? "Rejecting..." : "Reject"}
            </Button>
          </div>
        </form>
      </AppModal>
    </Card>
  );
}
