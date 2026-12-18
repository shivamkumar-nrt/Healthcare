"use client";

import { useEffect, useMemo, useState } from "react";
import { Controller, useForm, useWatch } from "react-hook-form";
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
import { Input } from "@/components/ui/input";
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
  bloodBankIssuesService,
  type BloodBankIssue,
  type BloodBankReservationRow,
} from "@/services/blood-bank-issues.service";
import {
  departmentsService,
  type DepartmentOption,
} from "@/services/departments.service";
import { BloodBankErrorBanner, RequiredMark, useBloodBankCan } from "./blood-bank-ui";
import { describeTimeLeft } from "./blood-bank.helpers";
import { useComponentRefs, useRequestRefs } from "./BloodBankIssueRefs";
import { generateUuid } from "@/lib/uuid";
import { BloodBankIssueStaffPicker } from "./BloodBankIssueStaffPicker";
import {
  describeIssueFailure,
  issueSummaryLine,
  resolveAuthoriserMode,
  toIssuePayload,
} from "./issue.helpers";
import { buildIssueSchema, type IssueFormValues } from "./issue.validation";

const NO_DEPARTMENT = "__none__";

interface Props {
  /** Pre-selects a reservation (deep link from the reservations screen). */
  initialReservationId?: string | null;
  onClose: () => void;
  onDone: (issue: BloodBankIssue) => void;
}

export function BloodBankIssueDialog({ initialReservationId, onClose, onDone }: Props) {
  const can = useBloodBankCan();
  const mode = resolveAuthoriserMode(can);
  const schema = useMemo(() => buildIssueSchema(mode), [mode]);
  // One key per dialog open: a double click or a retry after a network drop returns the same issue.
  const [idempotencyKey] = useState(() => generateUuid());

  const [reservations, setReservations] = useState<BloodBankReservationRow[]>([]);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ title: string; message: string } | null>(null);
  const [pending, setPending] = useState<IssueFormValues | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setFocus,
    formState: { errors },
  } = useForm<IssueFormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      reservationId: initialReservationId ?? "",
      receivingDepartmentId: "",
      receivedByName: "",
      remarks: "",
      authorizedByUserId: "",
    },
  });
  const reservationId = useWatch({ control, name: "reservationId" });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [page, deptOptions] = await Promise.all([
          bloodBankIssuesService.listActiveReservations(),
          departmentsService.getDepartmentOptions().catch(() => [] as DepartmentOption[]),
        ]);
        let rows = page.data;
        if (initialReservationId && !rows.some((row) => row.id === initialReservationId)) {
          const linked = await bloodBankIssuesService
            .getReservation(initialReservationId)
            .catch(() => null);
          if (linked?.status === "ACTIVE") {
            rows = [linked, ...rows];
          } else {
            setFailure({
              title: "The linked reservation is not available",
              message: linked
                ? `Reservation ${linked.reservationNumber} is ${linked.status} and cannot be issued.`
                : "The linked reservation could not be found.",
            });
          }
        }
        if (cancelled) return;
        setReservations(rows);
        setDepartments(deptOptions.filter((d) => d.isActive !== false));
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : "Failed to load reservations");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [initialReservationId]);

  const components = useComponentRefs(reservations.map((r) => r.componentId));
  const requests = useRequestRefs(reservations.map((r) => r.requestId));
  const selected = reservations.find((r) => r.id === reservationId) ?? null;
  const selectedComponent = selected ? components[selected.componentId] : null;
  const selectedRequest = selected ? requests[selected.requestId] : null;
  const summary = selected
    ? issueSummaryLine({
        componentNumber: selectedComponent?.componentNumber ?? null,
        componentCode: selectedComponent?.componentCode ?? null,
        bloodGroup: selectedComponent?.bloodGroup ?? null,
        requestNumber: selectedRequest?.requestNumber ?? null,
      })
    : null;

  const reservationLabel = (row: BloodBankReservationRow) => {
    const component = components[row.componentId];
    const request = requests[row.requestId];
    return [
      request ? `Request ${request.requestNumber}` : row.reservationNumber,
      component ? `${component.componentNumber} · ${component.bloodGroup}` : null,
      describeTimeLeft(row.expiresAt, new Date()),
    ]
      .filter(Boolean)
      .join(" · ");
  };

  const confirmIssue = async () => {
    if (!pending) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const issue = await bloodBankIssuesService.create(
        toIssuePayload(pending, mode, idempotencyKey),
      );
      toast.success(`Blood issued as ${issue.issueNumber}`);
      onDone(issue);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to issue blood";
      setFailure(describeIssueFailure(message));
      setPending(null);
    } finally {
      setSubmitting(false);
    }
  };

  const submit = handleSubmit(
    (values) => {
      setFailure(null);
      setPending(values);
    },
    (invalid) => {
      const first = (Object.keys(invalid)[0] ?? "reservationId") as keyof IssueFormValues;
      setFocus(first);
    },
  );

  return (
    <>
      <Dialog open onOpenChange={(next) => !next && !submitting && onClose()}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
          <form onSubmit={submit} noValidate className="space-y-4">
            <DialogHeader>
              <DialogTitle>Issue blood</DialogTitle>
              <DialogDescription>
                Hand over a reserved component to the receiving team. Issuing cannot be
                undone; a unit that was not used has to be returned.
              </DialogDescription>
            </DialogHeader>

            {loadError ? <BloodBankErrorBanner message={loadError} /> : null}
            {failure ? (
              <BloodBankErrorBanner message={`${failure.title}. ${failure.message}`} />
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="issue-reservation" className="text-xs">
                Active reservation <RequiredMark />
              </Label>
              <Controller
                control={control}
                name="reservationId"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={loading || submitting}
                  >
                    <SelectTrigger
                      id="issue-reservation"
                      ref={field.ref}
                      aria-invalid={Boolean(errors.reservationId)}
                      className="h-9 text-sm w-full"
                    >
                      <SelectValue
                        placeholder={loading ? "Loading reservations..." : "Select a reservation"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {reservations.map((row) => (
                        <SelectItem key={row.id} value={row.id}>
                          {reservationLabel(row)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              {errors.reservationId ? (
                <p className="text-xs text-red-600">{errors.reservationId.message}</p>
              ) : null}
              {!loading && !loadError && reservations.length === 0 ? (
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  There are no active reservations. Reserve a cross-matched unit first.
                </p>
              ) : null}
            </div>

            {summary ? (
              <div className="rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm dark:border-zinc-800 dark:bg-zinc-900">
                <div className="text-[0.625rem] uppercase tracking-wider text-gray-400 dark:text-zinc-500">
                  You are about to issue
                </div>
                <div style={{ fontWeight: 600 }}>{summary}</div>
                {selected ? (
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    Reservation {selected.reservationNumber} ·{" "}
                    {describeTimeLeft(selected.expiresAt, new Date())}
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="issue-department" className="text-xs">
                  Receiving department
                </Label>
                <Controller
                  control={control}
                  name="receivingDepartmentId"
                  render={({ field }) => (
                    <Select
                      value={field.value || NO_DEPARTMENT}
                      onValueChange={(next) =>
                        field.onChange(next === NO_DEPARTMENT ? "" : next)
                      }
                      disabled={submitting}
                    >
                      <SelectTrigger id="issue-department" className="h-9 text-sm w-full">
                        <SelectValue placeholder="Select department" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NO_DEPARTMENT}>Not specified</SelectItem>
                        {departments.map((department) => (
                          <SelectItem key={department.id} value={department.id}>
                            {department.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="issue-receiver" className="text-xs">
                  Received by
                </Label>
                <Input
                  id="issue-receiver"
                  maxLength={160}
                  placeholder="Receiver name"
                  className="h-9 text-sm"
                  aria-invalid={Boolean(errors.receivedByName)}
                  {...register("receivedByName")}
                />
                {errors.receivedByName ? (
                  <p className="text-xs text-red-600">{errors.receivedByName.message}</p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="issue-remarks" className="text-xs">
                Remarks
              </Label>
              <Textarea
                id="issue-remarks"
                rows={2}
                maxLength={2000}
                aria-invalid={Boolean(errors.remarks)}
                {...register("remarks")}
              />
              {errors.remarks ? (
                <p className="text-xs text-red-600">{errors.remarks.message}</p>
              ) : null}
            </div>

            {mode === "self" ? (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                You will authorise this issue.
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="issue-authoriser" className="text-xs">
                  Authorised by <RequiredMark />
                </Label>
                <Controller
                  control={control}
                  name="authorizedByUserId"
                  render={({ field }) => (
                    <BloodBankIssueStaffPicker
                      id="issue-authoriser"
                      value={field.value}
                      onChange={field.onChange}
                      disabled={submitting}
                      invalid={Boolean(errors.authorizedByUserId)}
                    />
                  )}
                />
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  Your role cannot authorise an issue. Pick a staff member who can; the
                  system refuses anyone without that permission.
                </p>
                {errors.authorizedByUserId ? (
                  <p className="text-xs text-red-600">{errors.authorizedByUserId.message}</p>
                ) : null}
              </div>
            )}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose} disabled={submitting}>
                Cancel
              </Button>
              <Button type="submit" disabled={loading || submitting || Boolean(loadError)}>
                Review and issue
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={pending !== null} onOpenChange={(next) => !next && !submitting && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Issue this unit?</AlertDialogTitle>
            <AlertDialogDescription>
              {summary ?? "This unit"} will be handed over. This cannot be undone; if the
              unit is not used it must be recorded as a return.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>Go back</AlertDialogCancel>
            <Button onClick={() => void confirmIssue()} disabled={submitting}>
              {submitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Issue blood
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
