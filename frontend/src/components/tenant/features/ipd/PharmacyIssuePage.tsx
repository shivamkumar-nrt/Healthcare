"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { History, Loader2, Pill, RefreshCw, Search, ShieldAlert } from "lucide-react";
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
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import {
  ipdPharmacyService,
  type IssueQueueRow,
  type PharmacyOption,
  type WardIssue,
} from "@/services/ipd-pharmacy.service";
import { formatMoney } from "./billing.helpers";
import { SetupRequiredNotice } from "./SetupRequiredNotice";
import { forBranch, IPD_SETUP_LINKS } from "./setup-links";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

/**
 * The pharmacist's view of in-patient medicines: every active medicine order,
 * what has been issued against it, and a way to issue more. Stock comes off
 * the pharmacy's batches earliest-expiry first and the charge lands on the
 * patient's bill in the same step.
 */
export function PharmacyIssuePage() {
  const { isHeaderPinned, setIsHeaderPinned, navigateTo, activeBranch } = useTenantDashboardContext();
  const [rows, setRows] = useState<IssueQueueRow[] | null>(null);
  const [pharmacies, setPharmacies] = useState<PharmacyOption[]>([]);
  const [failed, setFailed] = useState(false);
  const [search, setSearch] = useState("");

  const [issueTarget, setIssueTarget] = useState<IssueQueueRow | null>(null);
  const [pharmacyId, setPharmacyId] = useState("");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const [historyTarget, setHistoryTarget] = useState<IssueQueueRow | null>(null);
  const [history, setHistory] = useState<WardIssue[] | null>(null);
  const [voidTarget, setVoidTarget] = useState<WardIssue | null>(null);
  const [voidReason, setVoidReason] = useState("");

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [queue, locations] = await Promise.all([ipdPharmacyService.queue(), ipdPharmacyService.locations()]);
      setRows(queue);
      setPharmacies(locations);
      setPharmacyId((current) => current || (locations.length === 1 ? locations[0].id : ""));
    } catch (error) {
      console.error("Failed to load the pharmacy queue", error);
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    void load();
    // Another pharmacist's issues and new orders show up without a manual refresh.
    const timer = window.setInterval(() => void load(), 60_000);
    return () => window.clearInterval(timer);
  }, [load, activeBranch?.id]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) => !term || [r.patientName, r.patientUhid, r.medicineName, r.ward, r.bedNumber].filter(Boolean).join(" ").toLowerCase().includes(term),
    );
  }, [rows, search]);

  const openIssue = (row: IssueQueueRow) => {
    setIssueTarget(row);
    setQty("");
    setNote("");
  };

  const submitIssue = async () => {
    if (!issueTarget) return;
    setBusy(true);
    try {
      const issue = await ipdPharmacyService.issue(issueTarget.orderId, {
        pharmacyId,
        qty: Number(qty),
        note: note.trim() || undefined,
      });
      toast.success(
        `Issued ${issue.qty} of ${issue.medicineName} (${issue.issueNumber}). ${formatMoney(issue.total)} added to the bill.`,
      );
      setIssueTarget(null);
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not issue the medicine."));
    } finally {
      setBusy(false);
    }
  };

  const openHistory = async (row: IssueQueueRow) => {
    setHistoryTarget(row);
    setHistory(null);
    try {
      setHistory((await ipdPharmacyService.forAdmission(row.admissionId)).filter((i) => i.orderId === row.orderId));
    } catch (error) {
      toast.error(errorText(error, "Could not load the issues."));
      setHistoryTarget(null);
    }
  };

  const submitVoid = async () => {
    if (!voidTarget || !historyTarget) return;
    const confirmed = await confirmAction({
      title: `Void issue ${voidTarget.issueNumber}?`,
      description: `The ${voidTarget.qty} units of ${voidTarget.medicineName} go back to stock and the charge to ${historyTarget.patientName} is reversed. This cannot be undone.`,
      confirmLabel: "Void issue",
    });
    if (!confirmed) return;
    setBusy(true);
    try {
      await ipdPharmacyService.voidIssue(voidTarget.id, voidReason.trim());
      toast.success("Issue voided. The stock is back and the charge reversed.");
      setVoidTarget(null);
      setVoidReason("");
      await load();
      await openHistory(historyTarget);
    } catch (error) {
      toast.error(errorText(error, "Could not void the issue."));
    } finally {
      setBusy(false);
    }
  };

  const qtyNumber = Number(qty);
  const qtyValid = Number.isInteger(qtyNumber) && qtyNumber >= 1 && qtyNumber <= 100000;

  return (
    <>
      <PageHeader
        title="Pharmacy Issue"
        breadcrumbs={[{ label: "IPD", onClick: () => navigateTo("/ipd/dashboard") }, { label: "Pharmacy Issue" }]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
        onReload={() => void load()}
        isReloading={rows === null && !failed}
        description="Active medicine orders for admitted patients. Issue stock against an order and it is charged to the bill."
      />

      <div className={`space-y-4 px-4 pb-6 ${isHeaderPinned ? "pt-4" : ""}`}>
        <div className="relative max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-gray-400" />
          <Input className="h-9 pl-8" placeholder="Search patient, medicine, bed" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>

        {pharmacies.length === 0 && rows !== null && (
          <SetupRequiredNotice
            message={`No active pharmacy ${forBranch(activeBranch?.name)}, so nothing can be issued. IPD issues from a pharmacy whose own branch is the one selected at the top.`}
            link={IPD_SETUP_LINKS.pharmacies}
          />
        )}

        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white dark:border-zinc-800 dark:bg-black">
          {failed && rows === null ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>Could not load the queue</p>
              <Button variant="outline" size="sm" className="mt-3" onClick={() => void load()}>
                <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Try again
              </Button>
            </div>
          ) : rows === null ? (
            <div className="flex items-center justify-center gap-2 py-14 text-sm text-gray-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading...
            </div>
          ) : filtered.length === 0 ? (
            <div className="py-14 text-center text-sm text-gray-500 dark:text-zinc-400">
              {rows.length === 0 ? "No active medicine orders for admitted patients." : "Nothing matches your search."}
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Patient</th>
                  <th className="px-3 py-2 text-left font-medium">Medicine</th>
                  <th className="px-3 py-2 text-left font-medium">Ordered as</th>
                  <th className="px-3 py-2 text-right font-medium">Issued</th>
                  <th className="px-3 py-2 text-right font-medium" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-zinc-900">
                {filtered.map((row) => (
                  <tr key={row.orderId} className="hover:bg-gray-50 dark:hover:bg-zinc-900/50">
                    <td className="px-3 py-2.5">
                      <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{row.patientName}</span>
                      <div className="text-xs text-gray-500 dark:text-zinc-400">
                        {row.ward} / {row.bedNumber}
                        {row.patientUhid ? ` · UHID ${row.patientUhid}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="flex items-center gap-1.5 text-gray-900 dark:text-white">
                        <Pill className="h-3.5 w-3.5 text-emerald-500" /> {row.medicineName}
                      </span>
                      <div className="mt-0.5 flex gap-1">
                        {row.isHighAlert && (
                          <Badge variant="outline" className="border-amber-200 px-1.5 py-0 text-[0.625rem] text-amber-700 dark:border-amber-900 dark:text-amber-400">
                            <ShieldAlert className="mr-0.5 h-3 w-3" /> High alert
                          </Badge>
                        )}
                        {row.isControlled && (
                          <Badge variant="outline" className="border-red-200 px-1.5 py-0 text-[0.625rem] text-red-600 dark:border-red-900 dark:text-red-400">
                            Controlled: counter only
                          </Badge>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-gray-700 dark:text-zinc-300">
                      {row.doseText} · {row.isPrn ? "PRN" : row.frequency}
                      {row.durationDays ? ` · ${row.durationDays} d` : ""}
                      <div className="text-xs text-gray-500 dark:text-zinc-400">
                        {row.dosesGiven} dose{row.dosesGiven === 1 ? "" : "s"} given · ordered {when(row.orderedAt)}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{row.issuedQty}</span>
                      {row.lastIssuedAt && <div className="text-xs text-gray-500 dark:text-zinc-400">{when(row.lastIssuedAt)}</div>}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => void openHistory(row)}>
                        <History className="mr-1 h-3.5 w-3.5" /> Issues
                      </Button>
                      <Button
                        size="sm"
                        disabled={row.isControlled || pharmacies.length === 0}
                        title={row.isControlled ? "Controlled medicines are dispensed at the counter" : undefined}
                        className="ml-1 h-8 text-xs text-white"
                        style={{ backgroundColor: "var(--brand-primary)" }}
                        onClick={() => openIssue(row)}
                      >
                        Issue
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <Dialog open={issueTarget !== null} onOpenChange={(o) => !o && !busy && setIssueTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Issue medicine</DialogTitle>
            <DialogDescription>
              {issueTarget ? `${issueTarget.medicineName} for ${issueTarget.patientName} (${issueTarget.ward} / ${issueTarget.bedNumber}). ${issueTarget.doseText}, ${issueTarget.isPrn ? "PRN" : issueTarget.frequency}.` : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="mb-1.5 block text-xs">From pharmacy</Label>
              <Select value={pharmacyId} onValueChange={setPharmacyId}>
                <SelectTrigger><SelectValue placeholder="Choose a pharmacy" /></SelectTrigger>
                <SelectContent>
                  {pharmacies.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} ({p.code})</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Quantity (units as stocked) <span className="text-red-500">*</span></Label>
              <Input inputMode="numeric" autoFocus value={qty} onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 6))} placeholder="e.g. 10" />
              <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                Stock comes off the batch that expires first. The price and GST of those batches go on the bill.
              </p>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Note (optional)</Label>
              <Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. For the ward trolley" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIssueTarget(null)} disabled={busy}>Cancel</Button>
            <Button onClick={() => void submitIssue()} disabled={busy || !pharmacyId || !qtyValid} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
              {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />} Issue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={historyTarget !== null && voidTarget === null} onOpenChange={(o) => !o && setHistoryTarget(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Issues for this order</DialogTitle>
            <DialogDescription>{historyTarget ? `${historyTarget.medicineName} for ${historyTarget.patientName}` : ""}</DialogDescription>
          </DialogHeader>
          {history === null ? (
            <p className="text-xs text-gray-500">Loading...</p>
          ) : history.length === 0 ? (
            <p className="text-xs text-gray-500">Nothing has been issued against this order yet.</p>
          ) : (
            <div className="divide-y divide-gray-200 rounded-md border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
              {history.map((issue) => (
                <div key={issue.id} className="px-3 py-2.5 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">{issue.issueNumber}</span>
                    <span>{issue.qty} units</span>
                    <span className="text-gray-500">{formatMoney(issue.total)}</span>
                    {issue.status === "Voided" ? (
                      <Badge variant="outline" className="border-red-200 px-1.5 py-0 text-[0.625rem] text-red-600 dark:border-red-900 dark:text-red-400">Voided</Badge>
                    ) : (
                      <Button size="sm" variant="ghost" className="ml-auto h-7 text-xs text-red-600 dark:text-red-400" onClick={() => { setVoidReason(""); setVoidTarget(issue); }}>
                        Void
                      </Button>
                    )}
                  </div>
                  <div className="text-xs text-gray-500 dark:text-zinc-400">
                    {issue.batches.map((b) => `${b.batchNo} × ${b.qty} @ ${formatMoney(b.unitPrice)}`).join(" · ")}
                  </div>
                  <div className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                    {issue.issuedByName} · {when(issue.issuedAt)}
                    {issue.note ? ` · ${issue.note}` : ""}
                    {issue.voidReason ? ` · voided: ${issue.voidReason}` : ""}
                  </div>
                </div>
              ))}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setHistoryTarget(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={voidTarget !== null} onOpenChange={(o) => !o && !busy && setVoidTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Void this issue</DialogTitle>
            <DialogDescription>
              {voidTarget?.issueNumber}: the {voidTarget?.qty} units go back on the batches they came from and the charge is reversed. Not possible once the charge is on an issued bill.
            </DialogDescription>
          </DialogHeader>
          <Textarea rows={2} autoFocus maxLength={300} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder="Reason, e.g. issued to the wrong patient" />
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoidTarget(null)} disabled={busy}>Back</Button>
            <Button onClick={() => void submitVoid()} disabled={busy || voidReason.trim().length < 5} className="text-white" style={{ backgroundColor: "#dc2626" }}>
              Void issue
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
