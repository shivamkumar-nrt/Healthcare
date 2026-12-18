"use client";

import { useCallback, useEffect, useState } from "react";
import { Loader2, PackageCheck, Pencil, Plus, X } from "lucide-react";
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
  ipdPackagesService,
  PACKAGE_COVERABLE_TYPES,
  type AdmissionPackageState,
  type IpdPackage,
} from "@/services/ipd-packages.service";
import { CHARGE_TYPE_LABELS, formatMoney } from "./billing.helpers";
import {
  describeCover,
  describeWindow,
  deviationRows,
  emptyPackageForm,
  packageFormPayload,
  packageFormProblem,
  packageToForm,
  pickablePackages,
  type PackageForm,
} from "./packages.helpers";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * The package on one admission (BR-10.2): which one, what it covers, how the
 * stay is tracking against its price, and apply/remove. The package and its
 * cover lines are posted by the server; this only asks for the change and
 * then reloads the bill.
 */
export function AdmissionPackageSection({
  admissionId,
  canChangePackage,
  reloadKey,
  onChanged,
  onManage,
}: {
  admissionId: string;
  canChangePackage: boolean;
  /** Opens the package list, for someone allowed to edit it; absent otherwise. */
  onManage?: () => void;
  /** Bumped when the bill reloads, so the comparison stays current. */
  reloadKey: number;
  onChanged: () => Promise<void> | void;
}) {
  const [state, setState] = useState<AdmissionPackageState | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<"apply" | "remove" | null>(null);
  const [packages, setPackages] = useState<IpdPackage[] | null>(null);
  const [choice, setChoice] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setState(await ipdPackagesService.forAdmission(admissionId));
    } catch (error) {
      console.error("Failed to load the package", error);
      setFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  const openApply = async () => {
    setChoice("");
    setDialog("apply");
    try {
      setPackages(pickablePackages(await ipdPackagesService.list()));
    } catch (error) {
      setPackages([]);
      toast.error(errorText(error, "Could not load the packages."));
    }
  };

  const change = async (work: () => Promise<AdmissionPackageState>, done: string, failure: string) => {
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
        Could not load the package.{" "}
        <button type="button" className="underline" onClick={() => void load()}>Try again</button>
      </p>
    );
  }
  if (!state) return null;

  const active = state.active;
  const chosen = packages?.find((p) => p.id === choice) ?? null;
  const removed = state.history.filter((h) => h.status === "Removed");

  return (
    <section>
      <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
        PACKAGE
      </h4>
      <div className="rounded-lg border border-gray-200 p-4 dark:border-zinc-800">
        {active ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
              <PackageCheck className="mt-0.5 h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>
                  {active.name} <span className="text-xs text-gray-400">{active.code}</span>
                </p>
                <p className="text-xs text-gray-600 dark:text-zinc-400">
                  {formatMoney(active.price)}
                  {active.gstPercent > 0 ? ` + ${active.gstPercent}% GST` : ""} · {describeCover(active)} · {describeWindow(active)}
                </p>
                <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                  Applied by {active.appliedByName} · {when(active.appliedAt)}
                </p>
              </div>
              {canChangePackage && state.canChange && (
                <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 dark:text-red-400" onClick={() => { setReason(""); setDialog("remove"); }}>
                  <X className="mr-1 h-3 w-3" /> Remove package
                </Button>
              )}
            </div>
            {state.deviation && (
              <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2">
                {deviationRows(state.deviation).map((row) => (
                  <div key={row.label} className="flex justify-between gap-3 border-b border-gray-100 py-1 dark:border-zinc-800">
                    <dt className="text-gray-500 dark:text-zinc-400">{row.label}</dt>
                    <dd
                      style={{ fontWeight: 600 }}
                      className={row.tone === "warn" ? "text-amber-700 dark:text-amber-400" : row.tone === "good" ? "text-emerald-700 dark:text-emerald-400" : "text-gray-900 dark:text-white"}
                    >
                      {row.value}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <p className="flex-1 text-xs text-gray-500 dark:text-zinc-400">
              No package. Every service is charged at its own rate.
            </p>
            {canChangePackage && state.canChange && (
              <Button size="sm" variant="outline" onClick={() => void openApply()}>
                <Plus className="mr-1 h-3.5 w-3.5" /> Apply a package
              </Button>
            )}
          </div>
        )}
        {!state.canChange && state.lockedReason && canChangePackage && (
          <p className="mt-2 text-[0.6875rem] text-gray-400 dark:text-zinc-500">{state.lockedReason}</p>
        )}
        {removed.length > 0 && (
          <div className="mt-3 space-y-0.5 border-t border-gray-100 pt-2 text-[0.6875rem] text-gray-400 dark:border-zinc-800 dark:text-zinc-500">
            {removed.map((h) => (
              <p key={h.id}>
                {h.name} removed by {h.removedByName ?? "someone"}
                {h.removedAt ? ` · ${when(h.removedAt)}` : ""}
                {h.removeReason ? ` · ${h.removeReason}` : ""}
              </p>
            ))}
          </div>
        )}
      </div>

      <Dialog open={dialog === "apply"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Apply a package</DialogTitle>
            <DialogDescription>
              The package price is charged once. Charges it covers stay on the bill at their own rates and are cancelled by a matching
              &quot;covered by the package&quot; line, so the patient pays the package plus anything it does not cover.
            </DialogDescription>
          </DialogHeader>
          {packages === null ? (
            <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading packages...</p>
          ) : packages.length === 0 ? (
            <div className="space-y-2 text-xs text-gray-500">
              <p>{"No packages are set up yet. "}{onManage ? "" : "Ask someone who manages billing rates to add one under Billing."}</p>
              {onManage ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDialog(null);
                    onManage();
                  }}
                >
                  Set up packages
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="space-y-3">
              <Select value={choice} onValueChange={setChoice}>
                <SelectTrigger><SelectValue placeholder="Choose a package" /></SelectTrigger>
                <SelectContent>
                  {packages.map((p) => (
                    <SelectItem key={p.id} value={p.id}>{p.name} ({p.code}) · {formatMoney(p.total)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {chosen && (
                <div className="rounded-md bg-gray-50 p-3 text-xs text-gray-700 dark:bg-zinc-900 dark:text-zinc-300">
                  <p>Covers {describeCover(chosen)}.</p>
                  <p>Price {formatMoney(chosen.price)}{chosen.gstPercent > 0 ? ` + ${chosen.gstPercent}% GST = ${formatMoney(chosen.total)}` : ""}.</p>
                  {chosen.description && <p className="mt-1 text-gray-500">{chosen.description}</p>}
                </div>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || !chosen}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() => void change(() => ipdPackagesService.apply(admissionId, choice), "Package applied.", "Could not apply the package.")}
            >
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Apply package
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog === "remove"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Remove {active?.name ?? "the package"}?</DialogTitle>
            <DialogDescription>
              The package charge and its cover lines are reversed, and every service goes back to its own rate. The removal is kept on record.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label className="mb-1.5 block text-xs">Reason <span className="text-red-500">*</span></Label>
            <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Patient moved to a different procedure" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Keep the package</Button>
            <Button
              variant="destructive"
              disabled={busy || reason.trim().length < 5}
              onClick={() => void change(() => ipdPackagesService.remove(admissionId, reason.trim()), "Package removed.", "Could not remove the package.")}
            >
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Remove package
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** The package master: price, days and what each package covers. */
export function PackagesDialog({ onClose }: { onClose: () => void }) {
  const [rows, setRows] = useState<IpdPackage[] | null>(null);
  const [form, setForm] = useState<PackageForm | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setRows(await ipdPackagesService.list(true));
  }, []);

  useEffect(() => {
    load().catch((error) => {
      setRows([]);
      toast.error(errorText(error, "Could not load the packages."));
    });
  }, [load]);

  const patch = (next: Partial<PackageForm>) => setForm((f) => (f ? { ...f, ...next } : f));
  const problem = form ? packageFormProblem(form) : null;

  const save = async () => {
    if (!form || problem) return;
    setBusy(true);
    try {
      await ipdPackagesService.upsert(packageFormPayload(form));
      toast.success(form.id ? "Package updated. Admissions already on it keep their terms." : "Package added.");
      setForm(null);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not save the package."));
    } finally {
      setBusy(false);
    }
  };

  const retire = async (pkg: IpdPackage) => {
    const confirmed = await confirmAction({
      title: `Retire ${pkg.name}?`,
      description: "It can no longer be applied. Admissions already on it keep it. You can bring it back by editing it.",
      confirmLabel: "Retire package",
    });
    if (!confirmed) return;
    await ipdPackagesService
      .retire(pkg.id)
      .then(load)
      .catch((error) => toast.error(errorText(error, "Could not retire it.")));
  };

  const toggleType = (type: string, on: boolean) =>
    setForm((f) => (f ? { ...f, types: on ? [...new Set([...f.types, type])] : f.types.filter((t) => t !== type) } : f));

  return (
    <Dialog open onOpenChange={(o) => !o && !busy && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{form ? (form.id ? "Edit package" : "New package") : "In-patient packages"}</DialogTitle>
          <DialogDescription>
            A fixed price for a stay. Changes apply to admissions that take the package from now on; those already on it keep their terms.
          </DialogDescription>
        </DialogHeader>

        {form ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Code <span className="text-red-500">*</span></Label>
              <Input maxLength={30} value={form.code} onChange={(e) => patch({ code: e.target.value })} placeholder="LSCS" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Name <span className="text-red-500">*</span></Label>
              <Input maxLength={150} value={form.name} onChange={(e) => patch({ name: e.target.value })} placeholder="Caesarean section" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Price (₹) <span className="text-red-500">*</span></Label>
              <Input inputMode="decimal" value={form.price} onChange={(e) => patch({ price: e.target.value })} />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label className="mb-1.5 block text-xs">GST %</Label>
                <Input inputMode="decimal" value={form.gst} onChange={(e) => patch({ gst: e.target.value })} />
              </div>
              <div>
                <Label className="mb-1.5 block text-xs">Days</Label>
                <Input inputMode="numeric" value={form.days} onChange={(e) => patch({ days: e.target.value })} placeholder="Whole stay" />
              </div>
            </div>
            <div className="col-span-2">
              <Label className="mb-1.5 block text-xs">Covers <span className="text-red-500">*</span></Label>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {PACKAGE_COVERABLE_TYPES.map((type) => (
                  <label key={type} className="flex items-center gap-2 text-sm text-gray-700 dark:text-zinc-300">
                    <Checkbox checked={form.types.includes(type)} onCheckedChange={(v) => toggleType(type, v === true)} />
                    {CHARGE_TYPE_LABELS[type] ?? type}
                  </label>
                ))}
              </div>
              <p className="mt-1 text-[0.6875rem] text-gray-400">
                Covered charges inside the package days are absorbed. Anything else, and every day after the package days, is billed as usual.
              </p>
            </div>
            <div className="col-span-2">
              <Label className="mb-1.5 block text-xs">Description</Label>
              <Textarea rows={2} maxLength={1000} value={form.description} onChange={(e) => patch({ description: e.target.value })} placeholder="What the patient is told it includes" />
            </div>
            {form.id && (
              <label className="col-span-2 flex items-center gap-2 text-sm text-gray-700 dark:text-zinc-300">
                <Checkbox checked={form.isActive} onCheckedChange={(v) => patch({ isActive: v === true })} />
                Can be applied to new admissions
              </label>
            )}
            {problem && <p className="col-span-2 text-xs text-red-600 dark:text-red-400">{problem}</p>}
          </div>
        ) : rows === null ? (
          <p className="flex items-center gap-2 text-xs text-gray-500"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading...</p>
        ) : rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-300 px-6 py-6 text-center text-xs text-gray-500 dark:border-zinc-700">
            No packages yet.
          </p>
        ) : (
          <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
            {rows.map((pkg) => (
              <div key={pkg.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{pkg.name}</span>
                <span className="text-xs text-gray-400">{pkg.code}</span>
                {!pkg.isActive && <Badge variant="outline" className="px-1.5 py-0 text-[0.625rem]">Retired</Badge>}
                {pkg.branchName && <Badge variant="outline" className="px-1.5 py-0 text-[0.625rem]">{pkg.branchName}</Badge>}
                <span className="ml-auto" style={{ fontWeight: 600 }}>{formatMoney(pkg.total)}</span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setForm(packageToForm(pkg))}>
                    <Pencil className="mr-1 h-3 w-3" /> Edit
                  </Button>
                  {pkg.isActive && (
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 dark:text-red-400" onClick={() => void retire(pkg)}>
                      Retire
                    </Button>
                  )}
                </span>
                <span className="w-full text-xs text-gray-500 dark:text-zinc-400">
                  {describeCover(pkg)} · used {pkg.timesUsed} {pkg.timesUsed === 1 ? "time" : "times"}
                </span>
              </div>
            ))}
          </div>
        )}

        <DialogFooter>
          {form ? (
            <>
              <Button variant="outline" onClick={() => setForm(null)} disabled={busy}>Back</Button>
              <Button disabled={busy || !!problem} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => void save()}>
                {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Save package
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose}>Close</Button>
              <Button className="text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => setForm(emptyPackageForm())}>
                <Plus className="mr-1 h-3.5 w-3.5" /> New package
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
