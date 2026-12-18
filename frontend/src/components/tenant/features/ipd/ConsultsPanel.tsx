"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Stethoscope,
  Undo2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import { bookingService, type BookingProvider } from "@/services/booking.service";
import { departmentsService, type DepartmentOption } from "@/services/departments.service";
import {
  CONSULT_URGENCIES,
  ipdConsultsService,
  type ConsultRequest,
  type ConsultUrgency,
} from "@/services/ipd-consults.service";
import { ipdRoundsService, type ClinicalNote } from "@/services/ipd-rounds.service";
import {
  addressee,
  consultActions,
  consultStatusLabel,
  consultTone,
  emptyRaiseConsultForm,
  formatWait,
  raiseConsultErrors,
  raiseConsultPayload,
  sortForAdmission,
  type ConsultTone,
  type RaiseConsultForm,
} from "./consults.helpers";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

/**
 * Cross consultation on an admission (BR-05.4).
 *
 * The ward doctor asks here; the specialist answers here or from the queue on
 * the IPD dashboard. The opinion is written as a Consult note on the Visits &
 * Notes tab, signed, and then chosen here to close the request - so there is
 * still only one place where medicine is written in the chart.
 */

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

export const CONSULT_TONE_CLASS: Record<ConsultTone, string> = {
  late: "bg-rose-50 text-rose-700 border-rose-200",
  emergency: "bg-rose-50 text-rose-700 border-rose-200",
  urgent: "bg-amber-50 text-amber-700 border-amber-200",
  routine: "bg-sky-50 text-sky-700 border-sky-200",
  closed: "bg-slate-100 text-slate-600 border-slate-200",
};

type ReasonDialog = { kind: "decline" | "withdraw"; request: ConsultRequest };

interface Props {
  admissionId: string;
  isActive: boolean;
}

export function ConsultsPanel({ admissionId, isActive }: Props) {
  const { user, permissionSlugs, permissionsLoading } = useAuth();
  const { activeBranch } = useTenantDashboardContext();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canRequest = has("tenant:ipd.consult:request");
  const canRespond = has("tenant:ipd.consult:respond");

  const [requests, setRequests] = useState<ConsultRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [raiseOpen, setRaiseOpen] = useState(false);
  const [form, setForm] = useState<RaiseConsultForm>(emptyRaiseConsultForm);
  const [showErrors, setShowErrors] = useState(false);
  const [departments, setDepartments] = useState<DepartmentOption[]>([]);
  const [doctors, setDoctors] = useState<BookingProvider[]>([]);
  // True once both pickers have loaded, so an empty one means nothing is set up.
  const [pickersLoaded, setPickersLoaded] = useState(false);

  const [reasonDialog, setReasonDialog] = useState<ReasonDialog | null>(null);
  const [reasonText, setReasonText] = useState("");

  const [completing, setCompleting] = useState<ConsultRequest | null>(null);
  const [myNotes, setMyNotes] = useState<ClinicalNote[]>([]);
  const [chosenNote, setChosenNote] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRequests(await ipdConsultsService.listForAdmission(admissionId));
    } catch (error) {
      toast.error(errorText(error, "Could not load consults."));
    } finally {
      setLoading(false);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const replace = (updated: ConsultRequest) =>
    setRequests((current) => {
      const others = current.filter((r) => r.id !== updated.id);
      return [updated, ...others];
    });

  const openRaise = async () => {
    setForm(emptyRaiseConsultForm());
    setShowErrors(false);
    setRaiseOpen(true);
    setPickersLoaded(false);
    try {
      const [departmentOptions, doctorOptions] = await Promise.all([
        departmentsService.getDepartmentOptions(),
        bookingService.listProviders({ type: "doctor", branchId: activeBranch?.id }),
      ]);
      setDepartments(departmentOptions.filter((d) => d.isActive !== false));
      // You do not ask yourself.
      setDoctors(doctorOptions.filter((d) => d.id !== user?.id));
      setPickersLoaded(true);
    } catch (error) {
      toast.error(errorText(error, "Could not load departments and doctors."));
    }
  };

  const raise = async () => {
    if (Object.keys(raiseConsultErrors(form)).length > 0) {
      setShowErrors(true);
      return;
    }
    setBusyId("raise");
    try {
      replace(await ipdConsultsService.raise(admissionId, raiseConsultPayload(form)));
      setRaiseOpen(false);
      toast.success("Consult requested.");
    } catch (error) {
      toast.error(errorText(error, "Could not request the consult."));
    } finally {
      setBusyId(null);
    }
  };

  const accept = async (request: ConsultRequest) => {
    setBusyId(request.id);
    try {
      replace(await ipdConsultsService.accept(request.id));
      toast.success("Consult accepted. The ward can see you have it.");
    } catch (error) {
      toast.error(errorText(error, "Could not accept the consult."));
    } finally {
      setBusyId(null);
    }
  };

  const submitReason = async () => {
    if (!reasonDialog) return;
    const reason = reasonText.trim();
    if (reason.length < 3) {
      toast.error("Say why.");
      return;
    }
    const { kind, request } = reasonDialog;
    if (kind === "withdraw") {
      const confirmed = await confirmAction({
        title: `Withdraw the consult asked of ${addressee(request)}?`,
        description: "It leaves their queue. Ask again if it is needed later.",
        confirmLabel: "Withdraw",
      });
      if (!confirmed) return;
    }
    setBusyId(request.id);
    try {
      replace(
        kind === "decline"
          ? await ipdConsultsService.decline(request.id, reason)
          : await ipdConsultsService.cancel(request.id, reason),
      );
      setReasonDialog(null);
      setReasonText("");
      toast.success(kind === "decline" ? "Consult declined." : "Consult withdrawn.");
    } catch (error) {
      toast.error(errorText(error, "Could not update the consult."));
    } finally {
      setBusyId(null);
    }
  };

  const openComplete = async (request: ConsultRequest) => {
    setCompleting(request);
    setChosenNote("");
    try {
      const notes = await ipdRoundsService.listNotes(admissionId);
      // Only what the server will accept: your own signed Consult notes.
      setMyNotes(
        notes.filter(
          (n) => n.noteType === "Consult" && n.status === "Signed" && n.authorId === user?.id,
        ),
      );
    } catch (error) {
      toast.error(errorText(error, "Could not load your notes."));
      setMyNotes([]);
    }
  };

  const complete = async () => {
    if (!completing || !chosenNote) return;
    setBusyId(completing.id);
    try {
      replace(await ipdConsultsService.complete(completing.id, chosenNote));
      setCompleting(null);
      toast.success("Consult answered.");
    } catch (error) {
      toast.error(errorText(error, "Could not close the consult."));
    } finally {
      setBusyId(null);
    }
  };

  const sorted = useMemo(() => sortForAdmission(requests), [requests]);
  const errors = showErrors ? raiseConsultErrors(form) : {};

  return (
    <div className="space-y-4 px-4 py-4 md:px-6 md:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Consults</h3>
          <p className="text-xs text-gray-600 dark:text-zinc-400">
            Ask another specialty to see this patient. The answer is a signed Consult note on the
            Visits &amp; Notes tab.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="mr-2 h-4 w-4" />
            Refresh
          </Button>
          {canRequest && isActive ? (
            <Button size="sm" onClick={() => void openRaise()}>
              <MessageSquarePlus className="mr-2 h-4 w-4" />
              Ask for a consult
            </Button>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-8 text-sm text-gray-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading consults…
        </div>
      ) : sorted.length === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-200 py-8 text-center text-sm text-gray-500 dark:border-zinc-800">
          No consults have been asked for this patient.
        </p>
      ) : (
        <ul className="space-y-3">
          {sorted.map((request) => {
            const tone = consultTone(request);
            const actions = consultActions(request, { respond: canRespond, request: canRequest });
            const busy = busyId === request.id;
            return (
              <li
                key={request.id}
                className="rounded-lg border border-gray-200 bg-white p-4 dark:border-zinc-800 dark:bg-black"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Stethoscope className="h-4 w-4 text-sky-600" />
                      <span className="text-sm font-semibold text-gray-900 dark:text-white">
                        {addressee(request)}
                      </span>
                      <Badge variant="outline" className={CONSULT_TONE_CLASS[tone]}>
                        {tone === "late" ? "Late · " : ""}
                        {request.urgency}
                      </Badge>
                      <Badge variant="outline" className="border-gray-200 text-gray-600">
                        {consultStatusLabel(request)}
                      </Badge>
                    </div>
                    <p className="text-sm text-gray-700 dark:text-zinc-300">{request.reason}</p>
                    <p className="flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400">
                      <Clock className="h-3.5 w-3.5" />
                      Asked by {request.requestedByName} · {when(request.requestedAt)} ·{" "}
                      {request.status === "Pending" || request.status === "Accepted"
                        ? `waiting ${formatWait(request.waitingMinutes)}`
                        : `took ${formatWait(request.waitingMinutes)}`}
                    </p>
                    {request.responseNote ? (
                      <p className="text-xs text-gray-600 dark:text-zinc-400">
                        {request.status === "Cancelled" ? "Withdrawn: " : "Reason: "}
                        {request.responseNote}
                      </p>
                    ) : null}
                    {request.status === "Completed" ? (
                      <p className="flex items-center gap-1 text-xs text-emerald-700">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Answered by {request.respondedByName ?? "the consultant"} ·{" "}
                        {when(request.respondedAt)} - see their Consult note.
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {actions.accept ? (
                      <Button size="sm" disabled={busy} onClick={() => void accept(request)}>
                        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                        Accept
                      </Button>
                    ) : null}
                    {actions.complete ? (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        onClick={() => void openComplete(request)}
                      >
                        <CheckCircle2 className="mr-2 h-4 w-4" />
                        Close with my note
                      </Button>
                    ) : null}
                    {actions.decline ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setReasonText("");
                          setReasonDialog({ kind: "decline", request });
                        }}
                      >
                        <X className="mr-2 h-4 w-4" />
                        Decline
                      </Button>
                    ) : null}
                    {actions.withdraw ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => {
                          setReasonText("");
                          setReasonDialog({ kind: "withdraw", request });
                        }}
                      >
                        <Undo2 className="mr-2 h-4 w-4" />
                        Withdraw
                      </Button>
                    ) : null}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* ── Asking ── */}
      <Dialog open={raiseOpen} onOpenChange={setRaiseOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ask for a consult</DialogTitle>
            <DialogDescription>
              Ask a department, and whoever there is free picks it up - or ask one doctor by name.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="consult-target">Ask</Label>
              <Select
                value={form.target}
                onValueChange={(value) =>
                  setForm((prev) => ({ ...prev, target: value as RaiseConsultForm["target"] }))
                }
              >
                <SelectTrigger id="consult-target">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="department">A department</SelectItem>
                  <SelectItem value="doctor">A doctor by name</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {form.target === "department" ? (
              <div className="space-y-2">
                <Label htmlFor="consult-department">Department</Label>
                <Select
                  value={form.departmentId}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, departmentId: value }))}
                >
                  <SelectTrigger id="consult-department">
                    <SelectValue placeholder="Choose a department" />
                  </SelectTrigger>
                  <SelectContent>
                    {departments.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.department ? (
                  <p className="text-xs text-rose-600">{errors.department}</p>
                ) : null}
                {pickersLoaded && departments.length === 0 ? (
                  <SetupRequiredNotice
                    compact
                    message="No active department is set up, so a consult cannot be sent to one."
                    link={IPD_SETUP_LINKS.departments}
                  />
                ) : null}
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="consult-doctor">Doctor</Label>
                <Select
                  value={form.doctorId}
                  onValueChange={(value) => setForm((prev) => ({ ...prev, doctorId: value }))}
                >
                  <SelectTrigger id="consult-doctor">
                    <SelectValue placeholder="Choose a doctor" />
                  </SelectTrigger>
                  <SelectContent>
                    {doctors.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.departmentName ? `${d.fullName} · ${d.departmentName}` : d.fullName}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {errors.doctor ? <p className="text-xs text-rose-600">{errors.doctor}</p> : null}
                {pickersLoaded && doctors.length === 0 ? (
                  <SetupRequiredNotice
                    compact
                    message="No other doctor works at this branch to ask."
                    link={IPD_SETUP_LINKS.staff}
                  />
                ) : null}
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="consult-urgency">How soon</Label>
              <Select
                value={form.urgency}
                onValueChange={(value) =>
                  setForm((prev) => ({ ...prev, urgency: value as ConsultUrgency }))
                }
              >
                <SelectTrigger id="consult-urgency">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {CONSULT_URGENCIES.map((u) => (
                    <SelectItem key={u} value={u}>
                      {u === "Emergency"
                        ? "Emergency - within 30 minutes"
                        : u === "Urgent"
                          ? "Urgent - within 4 hours"
                          : "Routine - within a day"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="consult-reason">Your question</Label>
              <Textarea
                id="consult-reason"
                rows={4}
                maxLength={1000}
                value={form.reason}
                onChange={(event) => setForm((prev) => ({ ...prev, reason: event.target.value }))}
                placeholder="New onset AF, rate 140. Please advise on rate control."
              />
              {errors.reason ? <p className="text-xs text-rose-600">{errors.reason}</p> : null}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRaiseOpen(false)} disabled={busyId === "raise"}>
              Cancel
            </Button>
            <Button onClick={() => void raise()} disabled={busyId === "raise"}>
              {busyId === "raise" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Send request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Declining or withdrawing: both need a reason ── */}
      <Dialog
        open={reasonDialog !== null}
        onOpenChange={(open) => {
          if (!open) setReasonDialog(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {reasonDialog?.kind === "decline" ? "Decline this consult" : "Withdraw this consult"}
            </DialogTitle>
            <DialogDescription>
              {reasonDialog?.kind === "decline"
                ? "The ward sees your reason. If it is for another service, say which."
                : "The consultant sees why it is no longer needed."}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            maxLength={1000}
            value={reasonText}
            onChange={(event) => setReasonText(event.target.value)}
            placeholder={
              reasonDialog?.kind === "decline"
                ? "Not a cardiology question - please ask general medicine."
                : "Rate settled with fluids."
            }
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setReasonDialog(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busyId !== null}
              onClick={() => void submitReason()}
            >
              {reasonDialog?.kind === "decline" ? "Decline" : "Withdraw"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Closing with the opinion ── */}
      <Dialog
        open={completing !== null}
        onOpenChange={(open) => {
          if (!open) setCompleting(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close with your opinion</DialogTitle>
            <DialogDescription>
              Choose the signed Consult note that answers this request. Write and sign it on the
              Visits &amp; Notes tab first.
            </DialogDescription>
          </DialogHeader>
          {myNotes.length === 0 ? (
            <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              You have no signed Consult note on this admission yet.
            </p>
          ) : (
            <Select value={chosenNote} onValueChange={setChosenNote}>
              <SelectTrigger>
                <SelectValue placeholder="Choose your note" />
              </SelectTrigger>
              <SelectContent>
                {myNotes.map((note) => (
                  <SelectItem key={note.id} value={note.id}>
                    {`Signed ${when(note.signedAt)}${
                      note.assessment ? ` - ${note.assessment.slice(0, 60)}` : ""
                    }`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setCompleting(null)}>
              Cancel
            </Button>
            <Button onClick={() => void complete()} disabled={!chosenNote || busyId !== null}>
              Close consult
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
