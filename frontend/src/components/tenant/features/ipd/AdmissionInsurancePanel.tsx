"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Link2,
  Link2Off,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { displayRef, joinRefs } from "@/lib/display-ref";
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  insuranceMastersService,
  type PatientInsuranceLinkItem,
} from "@/services/insurance-masters.service";
import {
  ipdInsuranceService,
  type AdmissionInsurance,
} from "@/services/ipd-insurance.service";
import {
  canSubmitPreAuth,
  coverageSummary,
  describeLiability,
  emptyPreAuthForm,
  formatMoney,
  groupDocuments,
  liabilityLines,
  preAuthErrors,
  preAuthPayload,
  statusLabel,
  statusTone,
  type PreAuthForm,
  type StatusTone,
} from "./insurance.helpers";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { IPD_SETUP_LINKS } from "./setup-links";

/**
 * The insurance tab on an admission (BR-10.4).
 *
 * It shows one thing the billing tab cannot: how much of this stay the insurer
 * has agreed to carry, and therefore what the family is actually being asked
 * for. The money comes from the same billing summary the bill is built from,
 * so the two tabs cannot disagree.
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

const TONE_CLASS: Record<StatusTone, string> = {
  approved: "bg-emerald-50 text-emerald-700 border-emerald-200",
  settled: "bg-sky-50 text-sky-700 border-sky-200",
  pending: "bg-amber-50 text-amber-700 border-amber-200",
  rejected: "bg-rose-50 text-rose-700 border-rose-200",
  draft: "bg-slate-100 text-slate-600 border-slate-200",
};

interface Props {
  admissionId: string;
  patientId: string;
  patientName: string;
  /** Told when the position changes, so the discharge tab can re-read it. */
  onChange?: (position: AdmissionInsurance) => void;
}

export function AdmissionInsurancePanel({
  admissionId,
  patientId,
  patientName,
  onChange,
}: Props) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) =>
    !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  // The insurance desk raises pre-authorisations, which need the stay on a
  // policy first, so it may set the policy too (as the server allows).
  const canSetPolicy = has("tenant:ipd.admission:update") || has("tenant:insurance.pre-authorization:create");
  const canRaise = has("tenant:insurance.pre-authorization:create");

  const [position, setPosition] = useState<AdmissionInsurance | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [attachOpen, setAttachOpen] = useState(false);
  const [links, setLinks] = useState<PatientInsuranceLinkItem[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [chosenLink, setChosenLink] = useState<string>("");

  const [preAuthOpen, setPreAuthOpen] = useState(false);
  const [form, setForm] = useState<PreAuthForm>(emptyPreAuthForm);
  const [showErrors, setShowErrors] = useState(false);

  const apply = useCallback(
    (next: AdmissionInsurance) => {
      setPosition(next);
      onChange?.(next);
    },
    [onChange],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      apply(await ipdInsuranceService.getPosition(admissionId));
    } catch (error) {
      setLoadError(errorText(error, "Could not load the insurance position."));
    } finally {
      setLoading(false);
    }
  }, [admissionId, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAttach = useCallback(async () => {
    setChosenLink("");
    setAttachOpen(true);
    setLinksLoading(true);
    try {
      const response = await insuranceMastersService.listPatientInsuranceLinks(
        { status: "Active", page: 1, pageSize: 50 },
        { patientId },
      );
      setLinks(response.data ?? []);
    } catch (error) {
      toast.error(errorText(error, "Could not load this patient's policies."));
      setLinks([]);
    } finally {
      setLinksLoading(false);
    }
  }, [patientId]);

  const attach = useCallback(async () => {
    if (!chosenLink) return;
    setBusy(true);
    try {
      apply(await ipdInsuranceService.setPolicy(admissionId, chosenLink));
      setAttachOpen(false);
      toast.success("This stay is now on that policy.");
    } catch (error) {
      toast.error(errorText(error, "Could not attach the policy."));
    } finally {
      setBusy(false);
    }
  }, [admissionId, apply, chosenLink]);

  const detach = useCallback(async () => {
    const insurer = position?.policy?.insurerName ?? "the insurer";
    const confirmed = await confirmAction({
      title: `Take this stay off the ${insurer} policy?`,
      description:
        "Requests and claims already raised keep pointing at this admission. The bill goes back to being the patient's in full.",
      confirmLabel: "Detach",
      destructive: true,
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      apply(await ipdInsuranceService.setPolicy(admissionId));
      toast.success("The stay is no longer on a policy.");
    } catch (error) {
      toast.error(errorText(error, "Could not detach the policy."));
    } finally {
      setBusy(false);
    }
  }, [admissionId, apply, position?.policy?.insurerName]);

  const raise = useCallback(async () => {
    if (!canSubmitPreAuth(form)) {
      setShowErrors(true);
      return;
    }
    setBusy(true);
    try {
      apply(
        await ipdInsuranceService.raisePreAuthorization(
          admissionId,
          preAuthPayload(form),
        ),
      );
      setPreAuthOpen(false);
      setForm(emptyPreAuthForm());
      setShowErrors(false);
      toast.success("Pre-authorisation raised.");
    } catch (error) {
      toast.error(errorText(error, "Could not raise the pre-authorisation."));
    } finally {
      setBusy(false);
    }
  }, [admissionId, apply, form]);

  const errors = useMemo(() => (showErrors ? preAuthErrors(form) : {}), [form, showErrors]);
  const groups = useMemo(
    () => groupDocuments(position?.documents ?? []),
    [position?.documents],
  );

  if (loading) {
    return (
      <div className="flex items-center gap-2 p-6 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading the insurance position…
      </div>
    );
  }

  if (loadError || !position) {
    return (
      <div className="space-y-3 p-6">
        <p className="text-sm text-rose-600">{loadError}</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          <RefreshCw className="mr-2 h-4 w-4" />
          Try again
        </Button>
      </div>
    );
  }

  const { policy, liability, dischargeReadiness } = position;
  const memberRef = displayRef(policy?.memberId);
  const policyRef = displayRef(policy?.policyNumber);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      {/* ── The policy, or the fact that there isn't one ── */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
              <ShieldCheck className="h-4 w-4 text-sky-600" />
              {policy ? policy.insurerName : "Self-paying"}
            </h3>
            {policy ? (
              /*
               * Through joinRefs, so a reference that turns out to be an
               * internal id is dropped rather than shown to a family - the
               * member number and the policy number come from whatever the
               * insurer or the clerk put in.
               */
              <p className="text-xs text-slate-500">
                {joinRefs([
                  policy.claimTypeName,
                  memberRef ? `Member ${memberRef}` : null,
                  policyRef ? `Policy ${policyRef}` : null,
                  policy.tpaName ? `TPA ${policy.tpaName}` : null,
                ])}
              </p>
            ) : (
              <p className="text-xs text-slate-500">
                This stay is not on a policy, so the whole bill is{" "}
                {patientName ? `${patientName}'s` : "the patient's"}.
              </p>
            )}
            <p className="text-sm font-medium text-slate-700">
              {describeLiability(liability, policy !== null)}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {policy ? (
              <Badge
                variant="outline"
                className={TONE_CLASS[statusTone(policy.verificationStatus)]}
              >
                {statusLabel(policy.verificationStatus)}
              </Badge>
            ) : null}
            {canSetPolicy ? (
              policy ? (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void detach()}
                >
                  <Link2Off className="mr-2 h-4 w-4" />
                  Detach
                </Button>
              ) : (
                <Button size="sm" disabled={busy} onClick={() => void openAttach()}>
                  <Link2 className="mr-2 h-4 w-4" />
                  Attach a policy
                </Button>
              )
            ) : null}
          </div>
        </div>
      </section>

      {/* ── Who owes what ── */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-semibold text-slate-800">Who owes what</h3>
        <dl className="space-y-2">
          {liabilityLines(liability).map((line) => (
            <div
              key={line.label}
              className={`flex items-baseline justify-between gap-4 ${
                line.emphasis ? "border-t border-slate-200 pt-2" : ""
              }`}
            >
              <dt
                className={
                  line.emphasis
                    ? "text-sm font-semibold text-slate-800"
                    : "text-sm text-slate-600"
                }
              >
                {line.label}
                {line.hint ? (
                  <span className="block text-xs font-normal text-amber-600">
                    {line.hint}
                  </span>
                ) : null}
              </dt>
              <dd
                className={
                  line.emphasis
                    ? "text-base font-semibold tabular-nums text-slate-900"
                    : "text-sm tabular-nums text-slate-700"
                }
              >
                {formatMoney(line.amount)}
              </dd>
            </div>
          ))}
        </dl>
        {liability.insurerSettled > 0 ? (
          <p className="mt-3 text-xs text-slate-500">
            {formatMoney(liability.insurerSettled)} has been settled by the insurer.
          </p>
        ) : null}
      </section>

      {/* ── Is the insurer's side done? ── */}
      {policy ? (
        <section
          className={`rounded-xl border p-4 shadow-sm ${
            dischargeReadiness.ready
              ? "border-emerald-200 bg-emerald-50"
              : "border-amber-200 bg-amber-50"
          }`}
        >
          <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-800">
            {dischargeReadiness.ready ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-amber-600" />
            )}
            {dischargeReadiness.ready
              ? "Nothing outstanding with the insurer"
              : "Outstanding with the insurer"}
          </h3>
          {dischargeReadiness.blockers.length > 0 ? (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {dischargeReadiness.blockers.map((blocker) => (
                <li key={blocker}>{blocker}</li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {/* ── Requests and claims ── */}
      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-800">
              Requests and claims
            </h3>
            <p className="text-xs text-slate-500">
              Pre-authorisations: {coverageSummary(position.preAuthorizations)} ·
              Claims: {coverageSummary(position.claims)}
            </p>
          </div>
          {canRaise && policy ? (
            <Button size="sm" disabled={busy} onClick={() => setPreAuthOpen(true)}>
              <Plus className="mr-2 h-4 w-4" />
              Raise pre-authorisation
            </Button>
          ) : null}
        </div>

        {groups.length === 0 ? (
          <p className="py-6 text-center text-sm text-slate-500">
            {policy
              ? "Nothing has been raised with the insurer yet."
              : "A stay has to be on a policy before anything can be raised."}
          </p>
        ) : (
          <div className="space-y-5">
            {groups.map((group) => (
              <div key={group.kind}>
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  {group.label}
                </h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-left text-xs text-slate-500">
                        <th className="py-1 pr-3 font-medium">Reference</th>
                        <th className="py-1 pr-3 font-medium">Status</th>
                        <th className="py-1 pr-3 text-right font-medium">Requested</th>
                        <th className="py-1 pr-3 text-right font-medium">Approved</th>
                        <th className="py-1 pr-3 font-medium">Decided</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.documents.map((document) => (
                        <tr key={document.id} className="border-t border-slate-100">
                          <td className="py-2 pr-3 font-medium text-slate-800">
                            {document.reference}
                            {document.remarks ? (
                              <span className="block text-xs font-normal text-slate-500">
                                {document.remarks}
                              </span>
                            ) : null}
                          </td>
                          <td className="py-2 pr-3">
                            <Badge
                              variant="outline"
                              className={TONE_CLASS[statusTone(document.status)]}
                            >
                              {statusLabel(document.status)}
                            </Badge>
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums text-slate-700">
                            {formatMoney(document.requestedAmount)}
                          </td>
                          <td className="py-2 pr-3 text-right tabular-nums text-slate-700">
                            {document.approvedAmount === null
                              ? "—"
                              : formatMoney(document.approvedAmount)}
                          </td>
                          <td className="py-2 pr-3 text-xs text-slate-500">
                            {when(document.decisionAt ?? document.submittedAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Attaching a policy ── */}
      <Dialog open={attachOpen} onOpenChange={setAttachOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Attach a policy to this stay</DialogTitle>
            <DialogDescription>
              Only policies already recorded against this patient can be used. If
              the policy is not here, add it under Insurance first.
            </DialogDescription>
          </DialogHeader>
          {linksLoading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin" />
              Loading this patient's policies…
            </div>
          ) : links.length === 0 ? (
            <div className="py-4">
              <SetupRequiredNotice
                message="This patient has no active insurance policy on record. Link the patient to their policy first, then attach it here."
                link={IPD_SETUP_LINKS.insuranceLinks}
              />
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="ipd-insurance-policy">Policy</Label>
              <Select value={chosenLink} onValueChange={setChosenLink}>
                <SelectTrigger id="ipd-insurance-policy">
                  <SelectValue placeholder="Choose a policy" />
                </SelectTrigger>
                <SelectContent>
                  {links.map((link) => (
                    <SelectItem key={link.id} value={link.id}>
                      {`${link.insurerName ?? "Insurer"} · ${link.memberId} · ${
                        link.policyNumberSnapshot
                      }`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setAttachOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button onClick={() => void attach()} disabled={busy || !chosenLink}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Attach
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Raising a pre-authorisation ── */}
      <Dialog open={preAuthOpen} onOpenChange={setPreAuthOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Raise a pre-authorisation</DialogTitle>
            <DialogDescription>
              This goes to {policy?.insurerName ?? "the insurer"} as a request on
              this admission. The diagnosis defaults to the one on the chart.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="ipd-preauth-procedure">Procedure</Label>
              <Input
                id="ipd-preauth-procedure"
                value={form.procedure}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, procedure: event.target.value }))
                }
                placeholder="Laparoscopic appendectomy"
              />
              {errors.procedure ? (
                <p className="text-xs text-rose-600">{errors.procedure}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipd-preauth-amount">Estimate (₹)</Label>
              <Input
                id="ipd-preauth-amount"
                type="number"
                min={0}
                value={form.estimatedAmount}
                onChange={(event) =>
                  setForm((prev) => ({
                    ...prev,
                    estimatedAmount: event.target.value,
                  }))
                }
                placeholder="185000"
              />
              {errors.estimatedAmount ? (
                <p className="text-xs text-rose-600">{errors.estimatedAmount}</p>
              ) : null}
            </div>
            <div className="space-y-2">
              <Label htmlFor="ipd-preauth-diagnosis">
                Diagnosis <span className="text-slate-400">(optional)</span>
              </Label>
              <Textarea
                id="ipd-preauth-diagnosis"
                rows={3}
                value={form.diagnosis}
                onChange={(event) =>
                  setForm((prev) => ({ ...prev, diagnosis: event.target.value }))
                }
                placeholder="Leave blank to send the admission's own diagnosis"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setPreAuthOpen(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button onClick={() => void raise()} disabled={busy}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Raise request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
