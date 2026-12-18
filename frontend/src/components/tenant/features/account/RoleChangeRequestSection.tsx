"use client";

import { useCallback, useEffect, useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { AppModal } from "@/components/admin/ui/AppModal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  roleChangeRequestsService,
  type MyRoleChangeStatus,
  type RequestableRole,
} from "@/services/role-change-requests.service";

const requestSchema = z.object({
  requestedRoleId: z.string().min(1, "Choose the role you need"),
  reason: z
    .string()
    .trim()
    .min(3, "Tell the Director why you need this role")
    .max(1000, "Keep it under 1000 characters"),
});

type RequestValues = z.infer<typeof requestSchema>;

const STATUS_BADGE: Record<string, string> = {
  Pending:
    "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800",
  Approved:
    "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800",
  Rejected:
    "bg-red-50 text-red-700 border-red-200 dark:bg-red-900/20 dark:text-red-300 dark:border-red-800",
};

/**
 * Nobody changes their own role. A member asks here and a Director decides,
 * so the profile shows the button, the latest request and its answer. The
 * clinic owner sees a note instead: their role never changes.
 */
export function RoleChangeRequestSection() {
  const [status, setStatus] = useState<MyRoleChangeStatus | null>(null);
  const [roles, setRoles] = useState<RequestableRole[]>([]);
  const [open, setOpen] = useState(false);

  const form = useForm<RequestValues>({
    resolver: zodResolver(requestSchema),
    defaultValues: { requestedRoleId: "", reason: "" },
  });

  const load = useCallback(async () => {
    try {
      setStatus(await roleChangeRequestsService.getMine());
    } catch {
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    roleChangeRequestsService
      .getMine()
      .then((next) => {
        if (active) setStatus(next);
      })
      .catch(() => {
        if (active) setStatus(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const openRequest = async () => {
    form.reset({ requestedRoleId: "", reason: "" });
    setOpen(true);
    try {
      setRoles(await roleChangeRequestsService.listRequestableRoles());
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not load the roles",
      );
    }
  };

  const onSubmit = async (values: RequestValues) => {
    try {
      await roleChangeRequestsService.create(values);
      toast.success("Request sent. A Director will review it.");
      setOpen(false);
      await load();
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not send the request";
      const field = message.toLowerCase().includes("reason")
        ? "reason"
        : message.toLowerCase().includes("role")
          ? "requestedRoleId"
          : "root";
      form.setError(field, { type: "server", message });
    }
  };

  if (!status) {
    return null;
  }

  const latest = status.latest;
  const isPending = latest?.status === "Pending";

  return (
    <div className="md:col-span-2 rounded-lg border border-gray-200 dark:border-zinc-800 p-3 space-y-2">
      {status.canRequest ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-gray-600 dark:text-zinc-400">
              Your role is changed by a Director. Need a different one? Send a
              request.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isPending}
              onClick={() => void openRequest()}
            >
              Request role change
            </Button>
          </div>
          {latest ? (
            <div className="text-xs text-gray-700 dark:text-zinc-300 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span>
                  Last request: <b>{latest.requestedRoleName}</b>
                </span>
                <Badge
                  variant="outline"
                  className={STATUS_BADGE[latest.status] ?? ""}
                >
                  {latest.status === "Pending"
                    ? "Waiting for a Director"
                    : latest.status}
                </Badge>
              </div>
              {latest.status !== "Pending" && latest.reviewNote ? (
                <p className="text-gray-500 dark:text-zinc-400">
                  {latest.reviewedByName ? `${latest.reviewedByName}: ` : ""}
                  {latest.reviewNote}
                </p>
              ) : null}
            </div>
          ) : null}
        </>
      ) : (
        <p className="text-xs text-gray-600 dark:text-zinc-400">
          You are the clinic owner. Your Director role is permanent and cannot
          be changed.
        </p>
      )}

      <AppModal
        open={open}
        onOpenChange={(next) => {
          if (!form.formState.isSubmitting) {
            setOpen(next);
          }
        }}
        title="Request role change"
        description="A Director will review your request. Your role changes only if they approve it."
      >
        <form
          onSubmit={form.handleSubmit(onSubmit)}
          className="px-6 py-5 space-y-4"
        >
          <div>
            <Label className="text-xs font-medium text-gray-700 dark:text-zinc-300">
              Role you need
            </Label>
            <div className="mt-1">
              <Controller
                control={form.control}
                name="requestedRoleId"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Choose a role" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((role) => (
                        <SelectItem key={role.id} value={role.id}>
                          {role.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </div>
            {form.formState.errors.requestedRoleId?.message ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {form.formState.errors.requestedRoleId.message}
              </p>
            ) : null}
          </div>

          <div>
            <Label
              htmlFor="roleChangeReason"
              className="text-xs font-medium text-gray-700 dark:text-zinc-300"
            >
              Why do you need it?
            </Label>
            <Textarea
              id="roleChangeReason"
              rows={4}
              maxLength={1000}
              className="mt-1"
              placeholder="e.g. I now handle billing at the front desk."
              {...form.register("reason")}
            />
            {form.formState.errors.reason?.message ? (
              <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                {form.formState.errors.reason.message}
              </p>
            ) : null}
          </div>

          {form.formState.errors.root?.message ? (
            <p className="text-xs text-red-600 dark:text-red-400">
              {form.formState.errors.root.message}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={form.formState.isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              className="bg-primary hover:bg-primary-hover text-white min-w-[132px]"
              disabled={form.formState.isSubmitting}
            >
              {form.formState.isSubmitting ? "Sending..." : "Send request"}
            </Button>
          </div>
        </form>
      </AppModal>
    </div>
  );
}
