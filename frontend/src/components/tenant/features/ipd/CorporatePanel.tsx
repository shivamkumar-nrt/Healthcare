"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Loader2, Pencil, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import {
  CORPORATE_RELATIONS,
  ipdCorporateService,
  type AdmissionSponsorState,
  type Corporate,
  type CorporateRelation,
  type Receivables,
} from "@/services/ipd-corporate.service";
import { formatMoney } from "./billing.helpers";
import {
  corporateFormPayload,
  corporateFormProblem,
  corporateToForm,
  coverText,
  describeSponsor,
  emptyCorporateForm,
  emptySponsorForm,
  receivableAge,
  sponsorFormPayload,
  sponsorFormProblem,
  type CorporateForm,
  type SponsorForm,
} from "./corporate.helpers";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const todayIso = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const RELATION_LABELS: Record<CorporateRelation, string> = {
  Self: "The employee",
  Spouse: "Spouse",
  Child: "Child",
  Parent: "Parent",
  Other: "Other dependant",
};

/**
 * BR-10.5: the company paying for this stay. Linking one addresses every
 * later bill to the company (up to any cover limit); bills already issued
 * keep whoever they were addressed to.
 */
export function AdmissionCorporateSection({
  admissionId,
  canChangeSponsor,
  reloadKey,
  onChanged,
  onManage,
}: {
  admissionId: string;
  canChangeSponsor: boolean;
  /** Opens the company list, for someone allowed to edit it; absent otherwise. */
  onManage?: () => void;
  reloadKey: number;
  onChanged: () => Promise<void> | void;
}) {
  const [state, setState] = useState<AdmissionSponsorState | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<"link" | "remove" | null>(null);
  const [companies, setCompanies] = useState<Corporate[] | null>(null);
  const [form, setForm] = useState<SponsorForm>(emptySponsorForm());
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setState(await ipdCorporateService.forAdmission(admissionId));
    } catch (error) {
      console.error("Failed to load the sponsor", error);
      setFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const openLink = async () => {
    setForm(emptySponsorForm());
    setDialog("link");
    try {
      setCompanies(await ipdCorporateService.list());
    } catch (error) {
      setCompanies([]);
      toast.error(errorText(error, "Could not load the companies."));
    }
  };

  const change = async (work: () => Promise<AdmissionSponsorState>, done: string, failure: string) => {
    setBusy(true);
    try {
      setState(await work());
      setDialog(null);
      toast.success(done);
      await onChanged();
    } catch (error) {
      toast.error(errorText(error, failure));
    } finally {
      setBusy(false);
    }
  };

  if (failed && !state) {
    return (
      <p className="text-xs text-gray-500 dark:text-zinc-400">
        Could not load who pays for this stay.{" "}
        <button type="button" className="underline" onClick={() => void load()}>Try again</button>
      </p>
    );
  }
  if (!state) return null;

  const active = state.active;
  const problem = sponsorFormProblem(form);
  const patch = (next: Partial<SponsorForm>) => setForm((f) => ({ ...f, ...next }));
  const removed = state.history.filter((h) => h.status === "Removed");

  return (
    <section>
      <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
        WHO PAYS
      </h4>
      <div className="rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
        {active ? (
          <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
            <Building2 className="mt-0.5 h-4 w-4 text-sky-600 dark:text-sky-400" />
            <div className="min-w-0 flex-1">
              <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                {active.corporateName}
                {active.corporateGstin && <span className="ml-2 text-xs text-gray-400">GSTIN {active.corporateGstin}</span>}
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400">
                {describeSponsor(active)}
                {active.authorisationRef ? ` · Authorisation ${active.authorisationRef}` : ""} · {active.creditDays} days credit
              </p>
              <p className="text-xs text-gray-600 dark:text-zinc-400">{coverText(state)}</p>
              {state.companyDue > 0 && (
                <p className="text-xs text-sky-700 dark:text-sky-400" style={{ fontWeight: 600 }}>
                  {formatMoney(state.companyDue)} owed by the company on credit.
                </p>
              )}
              <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                Added by {active.linkedByName} · {when(active.linkedAt)}
              </p>
            </div>
            {canChangeSponsor && state.canChange && (
              <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 dark:text-red-400" onClick={() => { setReason(""); setDialog("remove"); }}>
                <X className="mr-1 h-3 w-3" /> Stop billing the company
              </Button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 text-xs text-gray-500 dark:text-zinc-400">
              The patient pays.{state.companyDue > 0 ? ` ${formatMoney(state.companyDue)} is still owed by a former sponsor.` : ""}
            </p>
            {canChangeSponsor && state.canChange && (
              <Button size="sm" variant="outline" onClick={() => void openLink()}>
                <Building2 className="mr-1 h-3.5 w-3.5" /> Bill a company
              </Button>
            )}
          </div>
        )}
        {!state.canChange && state.lockedReason && canChangeSponsor && (
          <p className="mt-2 text-[0.6875rem] text-gray-400 dark:text-zinc-500">{state.lockedReason}</p>
        )}
        {removed.length > 0 && (
          <div className="mt-3 space-y-0.5 border-t border-gray-100 pt-2 text-[0.6875rem] text-gray-400 dark:border-zinc-800 dark:text-zinc-500">
            {removed.map((h) => (
              <p key={h.id}>
                {h.corporateName} stopped by {h.removedByName ?? "someone"}
                {h.removedAt ? ` · ${when(h.removedAt)}` : ""}
                {h.removeReason ? ` · ${h.removeReason}` : ""}
              </p>
            ))}
          </div>
        )}
      </div>

      <Dialog open={dialog === "link"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Bill a company</DialogTitle>
            <DialogDescription>
              Bills issued from now on are addressed to the company. With a cover limit, the company pays up to it and the patient pays the
              rest. Bills already issued are not changed.
            </DialogDescription>
          </DialogHeader>
          {companies === null ? (
            <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading companies...</p>
          ) : companies.length === 0 ? (
            <div className="space-y-2 text-xs text-gray-500">
              <p>{"No companies are set up yet. "}{onManage ? "" : "Ask someone who manages billing rates to add one under Billing."}</p>
              {onManage ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDialog(null);
                    onManage();
                  }}
                >
                  Set up companies
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Label className="mb-1.5 block text-xs">Company <span className="text-red-500">*</span></Label>
                <Select value={form.corporateId} onValueChange={(v) => patch({ corporateId: v })}>
                  <SelectTrigger><SelectValue placeholder="Choose a company" /></SelectTrigger>
                  <SelectContent>
                    {companies.map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name} ({c.code})</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Employee id <span className="text-red-500">*</span></Label>
                <Input maxLength={50} value={form.employeeId} onChange={(e) => patch({ employeeId: e.target.value })} placeholder="EMP-10442" />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">The patient is</Label>
                <Select value={form.relation} onValueChange={(v) => patch({ relation: v as CorporateRelation })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CORPORATE_RELATIONS.map((r) => <SelectItem key={r} value={r}>{RELATION_LABELS[r]}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              {form.relation !== "Self" && (
                <div className="col-span-2">
                  <Label className="mb-1.5 block text-xs">Employee’s name <span className="text-red-500">*</span></Label>
                  <Input maxLength={150} value={form.employeeName} onChange={(e) => patch({ employeeName: e.target.value })} />
                </div>
              )}
              <div>
                <Label className="mb-1.5 block text-xs">Authorisation letter</Label>
                <Input maxLength={100} value={form.authorisationRef} onChange={(e) => patch({ authorisationRef: e.target.value })} placeholder="Reference" />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Cover limit (₹)</Label>
                <Input inputMode="decimal" value={form.coverLimit} onChange={(e) => patch({ coverLimit: e.target.value })} placeholder="No limit" />
              </div>
              {problem && form.corporateId && <p className="col-span-2 text-xs text-red-600 dark:text-red-400">{problem}</p>}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || !!problem}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() => void change(() => ipdCorporateService.link(admissionId, sponsorFormPayload(form)), "The company will be billed.", "Could not add the company.")}
            >
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Bill this company
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "remove"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Stop billing {active?.corporateName ?? "the company"}?</DialogTitle>
            <DialogDescription>
              Bills issued from now on are the patient’s. Bills already addressed to the company stay with it. The change is kept on record.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label className="mb-1.5 block text-xs">Reason <span className="text-red-500">*</span></Label>
            <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Company declined the claim" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Keep billing the company</Button>
            <Button
              variant="destructive"
              disabled={busy || reason.trim().length < 5}
              onClick={() => void change(() => ipdCorporateService.unlink(admissionId, reason.trim()), "The patient pays from now on.", "Could not stop billing the company.")}
            >
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Stop billing the company
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** The company list and what companies still owe. */
export function CorporatesDialog({ canManage, onClose }: { canManage: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<"companies" | "receivables">("companies");
  const [rows, setRows] = useState<Corporate[] | null>(null);
  const [owed, setOwed] = useState<Receivables | null>(null);
  const [form, setForm] = useState<CorporateForm | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCompanies = useCallback(async () => {
    setRows(await ipdCorporateService.list(true));
  }, []);

  useEffect(() => {
    loadCompanies().catch((error) => {
      setRows([]);
      toast.error(errorText(error, "Could not load the companies."));
    });
  }, [loadCompanies]);

  useEffect(() => {
    if (tab !== "receivables" || owed) return;
    ipdCorporateService
      .receivables()
      .then(setOwed)
      .catch((error) => {
        setOwed({ rows: [], totalDue: 0, overdueDue: 0 });
        toast.error(errorText(error, "Could not load what companies owe."));
      });
  }, [tab, owed]);

  const patch = (next: Partial<CorporateForm>) => setForm((f) => (f ? { ...f, ...next } : f));
  const problem = form ? corporateFormProblem(form) : null;

  const save = async () => {
    if (!form || problem) return;
    setBusy(true);
    try {
      await ipdCorporateService.upsert(corporateFormPayload(form));
      toast.success(form.id ? "Company updated. Stays already billed to it keep their details." : "Company added.");
      setForm(null);
      await loadCompanies();
    } catch (error) {
      toast.error(errorText(error, "Could not save the company."));
    } finally {
      setBusy(false);
    }
  };

  const retire = async (company: Corporate) => {
    const confirmed = await confirmAction({
      title: `Retire ${company.name}?`,
      description: "No new stays can be billed to it. Stays and bills already with it are kept. You can bring it back by editing it.",
      confirmLabel: "Retire company",
    });
    if (!confirmed) return;
    await ipdCorporateService
      .retire(company.id)
      .then(loadCompanies)
      .catch((error) => toast.error(errorText(error, "Could not retire it.")));
  };

  const today = todayIso();

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{form ? (form.id ? "Edit company" : "New company") : "Companies"}</DialogTitle>
          <DialogDescription>
            Companies that pay for their employees’ stays, and what they still owe on issued bills.
          </DialogDescription>
        </DialogHeader>

        {!form && (
          <div className="flex gap-1 border-b border-gray-200 dark:border-zinc-800">
            {(["companies", "receivables"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`-mb-px border-b-2 px-3 py-1.5 text-sm ${tab === t ? "border-[var(--brand-primary)] text-gray-900 dark:text-white" : "border-transparent text-gray-500"}`}
              >
                {t === "companies" ? "Companies" : "Owed by companies"}
              </button>
            ))}
          </div>
        )}

        {form ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Code <span className="text-red-500">*</span></Label>
              <Input maxLength={30} value={form.code} onChange={(e) => patch({ code: e.target.value })} placeholder="TATA-STEEL" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Company name <span className="text-red-500">*</span></Label>
              <Input maxLength={150} value={form.name} onChange={(e) => patch({ name: e.target.value })} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">GSTIN</Label>
              <Input maxLength={15} value={form.gstin} onChange={(e) => patch({ gstin: e.target.value.toUpperCase() })} placeholder="27AAACT2727Q1ZW" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Credit days <span className="text-red-500">*</span></Label>
              <Input inputMode="numeric" value={form.creditDays} onChange={(e) => patch({ creditDays: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label className="mb-1.5 block text-xs">Billing address</Label>
              <Textarea rows={2} maxLength={500} value={form.billingAddress} onChange={(e) => patch({ billingAddress: e.target.value })} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Contact person</Label>
              <Input maxLength={100} value={form.contactName} onChange={(e) => patch({ contactName: e.target.value })} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Contact phone</Label>
              <Input maxLength={20} value={form.contactPhone} onChange={(e) => patch({ contactPhone: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label className="mb-1.5 block text-xs">Contact email</Label>
              <Input type="email" maxLength={150} value={form.contactEmail} onChange={(e) => patch({ contactEmail: e.target.value })} />
            </div>
            {form.id && (
              <label className="col-span-2 flex items-center gap-2 text-sm text-gray-700 dark:text-zinc-300">
                <Checkbox checked={form.isActive} onCheckedChange={(v) => patch({ isActive: v === true })} />
                Can be billed for new stays
              </label>
            )}
            {problem && <p className="col-span-2 text-xs text-red-600 dark:text-red-400">{problem}</p>}
          </div>
        ) : tab === "companies" ? (
          rows === null ? (
            <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...</p>
          ) : rows.length === 0 ? (
            <p className="rounded-lg border border-dashed border-gray-300 px-6 py-6 text-center text-xs text-gray-500 dark:border-zinc-700">
              No companies yet.
            </p>
          ) : (
            <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
              {rows.map((c) => (
                <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{c.name}</span>
                  <span className="text-xs text-gray-400">{c.code}</span>
                  {!c.isActive && <Badge variant="outline" className="px-1.5 py-0 text-[0.625rem]">Retired</Badge>}
                  {c.outstanding > 0 && (
                    <span className="ml-auto text-xs text-sky-700 dark:text-sky-400" style={{ fontWeight: 600 }}>
                      Owes {formatMoney(c.outstanding)}
                    </span>
                  )}
                  {canManage && (
                    <span className={`flex gap-1 ${c.outstanding > 0 ? "" : "ml-auto"}`}>
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setForm(corporateToForm(c))}>
                        <Pencil className="mr-1 h-3 w-3" /> Edit
                      </Button>
                      {c.isActive && (
                        <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 dark:text-red-400" onClick={() => void retire(c)}>
                          Retire
                        </Button>
                      )}
                    </span>
                  )}
                  <span className="w-full text-xs text-gray-500 dark:text-zinc-400">
                    {c.gstin ? `GSTIN ${c.gstin} · ` : ""}
                    {c.creditDays} days credit · {c.timesUsed} {c.timesUsed === 1 ? "stay" : "stays"}
                    {c.contactName ? ` · ${c.contactName}` : ""}
                    {c.contactPhone ? ` · ${c.contactPhone}` : ""}
                  </span>
                </div>
              ))}
            </div>
          )
        ) : owed === null ? (
          <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...</p>
        ) : owed.rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-300 px-6 py-6 text-center text-xs text-gray-500 dark:border-zinc-700">
            No company owes anything.
          </p>
        ) : (
          <div className="space-y-2">
            <p className="text-sm text-gray-700 dark:text-zinc-300">
              <span style={{ fontWeight: 600 }}>{formatMoney(owed.totalDue)}</span> owed in all
              {owed.overdueDue > 0 && (
                <span className="text-red-600 dark:text-red-400">, {formatMoney(owed.overdueDue)} of it overdue</span>
              )}
              .
            </p>
            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-left text-[0.6875rem] uppercase text-gray-500 dark:bg-zinc-900">
                  <tr>
                    <th className="px-3 py-2">Company</th>
                    <th className="px-3 py-2">Bill</th>
                    <th className="px-3 py-2">Patient</th>
                    <th className="px-3 py-2 text-right">Owed</th>
                    <th className="px-3 py-2">When</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {owed.rows.map((r) => (
                    <tr key={r.billId}>
                      <td className="px-3 py-2">{r.corporateName}</td>
                      <td className="px-3 py-2">
                        {r.billNumber}
                        <span className="block text-[0.6875rem] text-gray-400">{r.admissionNumber}{r.employeeId ? ` · ${r.employeeId}` : ""}</span>
                      </td>
                      <td className="px-3 py-2">{r.patientName}</td>
                      <td className="px-3 py-2 text-right" style={{ fontWeight: 600 }}>{formatMoney(r.due)}</td>
                      <td className={`px-3 py-2 text-xs ${r.daysOverdue > 0 ? "text-red-600 dark:text-red-400" : "text-gray-500"}`}>
                        {receivableAge(r, today)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <DialogFooter>
          {form ? (
            <>
              <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Back</Button>
              <Button disabled={busy || !!problem} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => void save()}>
                {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Save company
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>Close</Button>
              {canManage && tab === "companies" && (
                <Button className="text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => setForm(emptyCorporateForm())}>
                  <Plus className="mr-1 h-3.5 w-3.5" /> New company
                </Button>
              )}
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
