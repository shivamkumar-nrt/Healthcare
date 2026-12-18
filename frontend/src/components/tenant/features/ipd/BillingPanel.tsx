"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Banknote, Boxes, Building2, Loader2, Plus, Printer, ReceiptText, RefreshCw, Settings2, Undo2, X } from "lucide-react";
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
import { useAuth } from "@/contexts/AuthContext";
import { hasPermissionSlug } from "@/components/tenant/features/consultations/consultations-list.helpers";
import {
  ipdBillingService,
  MANUAL_CHARGE_TYPES,
  PAYMENT_METHODS,
  type BillDetail,
  type BillPayer,
  type BillSummary,
  type BillingSummary,
  type ChargeLine,
  type Tariff,
} from "@/services/ipd-billing.service";
import {
  buildBillHtml,
  canReverse,
  CHARGE_TYPE_LABELS,
  describeBalance,
  formatMoney,
  groupCharges,
  issueBillState,
} from "./billing.helpers";
import { AdmissionPackageSection, PackagesDialog } from "./PackagePanel";
import { AdmissionCorporateSection, CorporatesDialog } from "./CorporatePanel";
import { payerChoices } from "./corporate.helpers";

const errorText = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });

const today = () => {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

type Dialogs =
  | { kind: "charge" }
  | { kind: "deposit" }
  | { kind: "refund" }
  | { kind: "issue" }
  | { kind: "tariffs" }
  | { kind: "packages" }
  | { kind: "companies" }
  | { kind: "pay"; bill: BillSummary }
  | { kind: "cancel"; bill: BillSummary }
  | { kind: "reverse"; line: ChargeLine }
  | { kind: "view"; bill: BillDetail };

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-4 py-3 dark:border-zinc-800 dark:bg-black">
      <div className="text-xs text-gray-500 dark:text-zinc-400">{label}</div>
      <div className={`text-xl ${tone ?? "text-gray-900 dark:text-white"}`} style={{ fontWeight: 700 }}>
        {value}
      </div>
    </div>
  );
}

/**
 * The money side of an admission: the running bill by type, deposits, the bills
 * issued and what has been paid. Everything is written to a ledger that is only
 * ever added to: a wrong charge is reversed, a wrong bill is cancelled.
 */
export function BillingPanel({ admissionId, isDischarged }: { admissionId: string; isDischarged: boolean }) {
  const { permissionSlugs, permissionsLoading } = useAuth();
  const has = (slug: string) => !permissionsLoading && hasPermissionSlug(permissionSlugs, slug);
  const canCharge = has("tenant:ipd.billing:charge");
  const canDeposit = has("tenant:ipd.billing:deposit");
  const canBill = has("tenant:ipd.billing:bill");
  const canDiscount = has("tenant:ipd.billing:discount");
  const canTariff = has("tenant:ipd.billing:tariff");

  const [summary, setSummary] = useState<BillingSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [dialog, setDialog] = useState<Dialogs | null>(null);
  const [busy, setBusy] = useState(false);
  // Bumped on every bill reload so the package comparison reloads with it.
  const [reloadKey, setReloadKey] = useState(0);

  // shared form state
  const [form, setForm] = useState({
    chargeType: "Lab" as (typeof MANUAL_CHARGE_TYPES)[number],
    description: "",
    qty: "1",
    rate: "",
    gst: "0",
    serviceDate: today(),
    amount: "",
    method: "Cash",
    reference: "",
    note: "",
    reason: "",
    billType: "Interim" as "Interim" | "Final",
    discount: "",
    discountReason: "",
    payer: "Patient" as BillPayer,
  });
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setSummary(await ipdBillingService.summary(admissionId));
      setReloadKey((k) => k + 1);
    } catch (error) {
      console.error("Failed to load billing", error);
      setFailed(true);
    }
  }, [admissionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const groups = useMemo(() => groupCharges(summary?.charges ?? []), [summary]);

  const open = (next: Dialogs, patch: Partial<typeof form> = {}) => {
    setForm((f) => ({
      ...f,
      description: "",
      qty: "1",
      rate: "",
      gst: "0",
      serviceDate: today(),
      amount: "",
      method: "Cash",
      reference: "",
      note: "",
      reason: "",
      discount: "",
      discountReason: "",
      ...patch,
    }));
    setDialog(next);
  };

  const run = async (work: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await work();
      setDialog(null);
      await load();
    } catch (error) {
      toast.error(errorText(error, failure));
    } finally {
      setBusy(false);
    }
  };

  const num = (text: string) => Number(text.replace(/,/g, ""));

  if (failed && !summary) {
    return (
      <Button variant="outline" size="sm" onClick={() => void load()}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Could not load billing. Try again
      </Button>
    );
  }
  if (!summary) {
    return (
      <p className="flex items-center gap-2 text-xs text-gray-500 dark:text-zinc-400">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading the bill...
      </p>
    );
  }

  const balance = describeBalance(summary);
  const liveFinal = summary.bills.some((b) => b.billType === "Final" && b.status === "Issued");
  const issue = issueBillState(summary, isDischarged);

  const viewBill = async (bill: BillSummary) => {
    try {
      setDialog({ kind: "view", bill: await ipdBillingService.getBill(bill.id) });
    } catch (error) {
      toast.error(errorText(error, "Could not open the bill."));
    }
  };

  const print = (bill: BillDetail) => {
    const win = window.open("", "_blank", "width=900,height=700");
    if (!win) {
      toast.error("Allow pop-ups to print the bill.");
      return;
    }
    win.document.write(buildBillHtml(bill));
    win.document.close();
    win.focus();
    win.print();
  };

  const moneyValid = num(form.amount) > 0;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Charges so far" value={formatMoney(summary.chargesTotal)} />
        <Stat label="Deposit held" value={formatMoney(summary.depositBalance)} />
        <Stat label="Due on issued bills" value={formatMoney(summary.billsDue)} tone={summary.billsDue > 0 ? "text-red-600 dark:text-red-400" : undefined} />
        <Stat
          label="Balance"
          value={balance.text}
          tone={balance.tone === "owed" ? "text-red-600 dark:text-red-400" : balance.tone === "credit" ? "text-emerald-600 dark:text-emerald-400" : undefined}
        />
      </div>

      {summary.warnings.map((warning) => (
        <p key={warning} className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {warning}
        </p>
      ))}

      <div className="flex flex-wrap gap-2">
        {canCharge && !liveFinal && (
          <Button size="sm" variant="outline" onClick={() => open({ kind: "charge" })}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Add charge
          </Button>
        )}
        {canDeposit && (
          <Button size="sm" variant="outline" onClick={() => open({ kind: "deposit" })}>
            <Banknote className="mr-1 h-3.5 w-3.5" /> Take deposit
          </Button>
        )}
        {canDeposit && summary.depositBalance > 0 && (
          <Button size="sm" variant="outline" onClick={() => open({ kind: "refund" })}>
            <Undo2 className="mr-1 h-3.5 w-3.5" /> Refund deposit
          </Button>
        )}
        {canBill && !liveFinal && (
          <Button
            size="sm"
            disabled={!issue.enabled}
            title={issue.enabled ? undefined : "Nothing new to bill"}
            onClick={() => open({ kind: "issue" }, { billType: issue.billType })}
            className="text-white"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            <ReceiptText className="mr-1 h-3.5 w-3.5" /> Issue {isDischarged ? "final" : "interim"} bill
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          <RefreshCw className="mr-1 h-3.5 w-3.5" /> Refresh
        </Button>
        <span className="ml-auto flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "companies" })}>
            <Building2 className="mr-1 h-3.5 w-3.5" /> Companies
          </Button>
          {canTariff && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "packages" })}>
                <Boxes className="mr-1 h-3.5 w-3.5" /> Packages
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setDialog({ kind: "tariffs" })}>
                <Settings2 className="mr-1 h-3.5 w-3.5" /> Rates
              </Button>
            </>
          )}
        </span>
      </div>

      <AdmissionPackageSection
        admissionId={admissionId}
        canChangePackage={canCharge}
        reloadKey={reloadKey}
        onChanged={load}
        onManage={canTariff ? () => setDialog({ kind: "packages" }) : undefined}
      />

      <AdmissionCorporateSection
        admissionId={admissionId}
        canChangeSponsor={canCharge}
        reloadKey={reloadKey}
        onChanged={load}
        onManage={canTariff ? () => setDialog({ kind: "companies" }) : undefined}
      />

      {/* Charges */}
      <section>
        <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
          CHARGES
        </h4>
        {groups.length === 0 ? (
          <p className="rounded-lg border border-dashed border-gray-300 px-6 py-6 text-center text-xs text-gray-500 dark:border-zinc-700 dark:text-zinc-400">
            No charges yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
            <table className="w-full text-sm">
              <tbody>
                {groups.map((group) => (
                  <GroupRows key={group.type} group={group} canReverse={canCharge && !liveFinal} onReverse={(line) => open({ kind: "reverse", line })} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Deposits */}
      <section>
        <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
          DEPOSITS AND REFUNDS
        </h4>
        {summary.deposits.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">No deposits taken.</p>
        ) : (
          <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
            {summary.deposits.map((d) => (
              <div key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm">
                <Badge variant="outline" className={`px-1.5 py-0 text-[0.625rem] ${d.kind === "Deposit" ? "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400" : "border-amber-200 text-amber-700 dark:border-amber-900 dark:text-amber-400"}`}>
                  {d.kind}
                </Badge>
                <span style={{ fontWeight: 600 }} className="text-gray-900 dark:text-white">
                  {d.kind === "Refund" ? "-" : ""}
                  {formatMoney(d.amount)}
                </span>
                <span className="text-gray-600 dark:text-zinc-400">{d.method}{d.reference ? ` · ${d.reference}` : ""}</span>
                <span className="text-xs text-gray-400">Receipt {d.receiptNumber}</span>
                <span className="ml-auto text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                  {d.receivedByName} · {when(d.receivedAt)}
                </span>
                {d.note && <span className="w-full text-xs text-gray-500">{d.note}</span>}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Bills */}
      <section>
        <h4 className="mb-2 text-xs text-gray-500 dark:text-zinc-400" style={{ fontWeight: 600 }}>
          BILLS
        </h4>
        {summary.bills.length === 0 ? (
          <p className="text-xs text-gray-500 dark:text-zinc-400">No bills issued yet.</p>
        ) : (
          <div className="divide-y divide-gray-200 rounded-lg border border-gray-200 dark:divide-zinc-800 dark:border-zinc-800">
            {summary.bills.map((bill) => (
              <div key={bill.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-3 text-sm">
                <button type="button" className="text-gray-900 hover:underline dark:text-white" style={{ fontWeight: 600 }} onClick={() => void viewBill(bill)}>
                  {bill.billNumber}
                </button>
                <Badge variant="outline" className="px-1.5 py-0 text-[0.625rem]">{bill.billType}</Badge>
                {bill.status === "Cancelled" ? (
                  <Badge variant="outline" className="border-red-200 px-1.5 py-0 text-[0.625rem] text-red-600 dark:border-red-900 dark:text-red-400">Cancelled</Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className={`px-1.5 py-0 text-[0.625rem] ${bill.paymentStatus === "Paid" ? "border-emerald-200 text-emerald-700 dark:border-emerald-900 dark:text-emerald-400" : "border-amber-200 text-amber-700 dark:border-amber-900 dark:text-amber-400"}`}
                  >
                    {bill.paymentStatus}
                  </Badge>
                )}
                {bill.payerType === "Corporate" && (
                  <Badge variant="outline" className="border-sky-200 px-1.5 py-0 text-[0.625rem] text-sky-700 dark:border-sky-900 dark:text-sky-400">
                    {"Bill to " + (bill.billToName ?? "company")}
                  </Badge>
                )}
                <span className="text-xs text-gray-500">{bill.periodFrom} to {bill.periodTo}</span>
                <span className="text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{formatMoney(bill.netAmount)}</span>
                {bill.status === "Issued" && bill.due > 0 && <span className="text-xs text-red-600 dark:text-red-400">Due {formatMoney(bill.due)}</span>}
                {bill.discountAmount > 0 && <span className="text-xs text-gray-500">Discount {formatMoney(bill.discountAmount)}</span>}
                <span className="ml-auto flex gap-1.5">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => void viewBill(bill)}>
                    <Printer className="mr-1 h-3 w-3" /> View
                  </Button>
                  {canDeposit && bill.status === "Issued" && bill.due > 0 && (
                    <Button size="sm" className="h-7 text-xs text-white" style={{ backgroundColor: "var(--brand-primary)" }} onClick={() => {
                      const first = payerChoices(bill)[0];
                      open({ kind: "pay", bill }, { payer: first?.payer ?? "Patient", amount: String(first?.due ?? bill.due) });
                    }}>
                      Take payment
                    </Button>
                  )}
                  {canBill && bill.status === "Issued" && bill.paid === 0 && (
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-red-600 dark:text-red-400" onClick={() => open({ kind: "cancel", bill })}>
                      Cancel
                    </Button>
                  )}
                </span>
                {bill.payerType === "Corporate" && bill.status === "Issued" && (
                  <span className="w-full text-xs text-gray-500">
                    Company {formatMoney(bill.corporateShare)} (owes {formatMoney(bill.corporateDue)}
                    {bill.corporateDueDate ? ", due " + bill.corporateDueDate : ""}) · Patient {formatMoney(bill.patientShare)} (owes {formatMoney(bill.patientDue)})
                  </span>
                )}
                {bill.discountReason && <span className="w-full text-xs text-gray-500">Discount reason: {bill.discountReason}{bill.discountApprovedByName ? ` · approved by ${bill.discountApprovedByName}` : ""}</span>}
                {bill.cancelReason && <span className="w-full text-xs text-red-600 dark:text-red-400">Cancelled: {bill.cancelReason}</span>}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ── Dialogs ── */}
      <Dialog open={dialog?.kind === "charge"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add a charge</DialogTitle>
            <DialogDescription>For anything not charged automatically: lab, procedures, medicines and supplies, consumables.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label className="mb-1.5 block text-xs">Type</Label>
              <Select value={form.chargeType} onValueChange={(v) => set({ chargeType: v as (typeof MANUAL_CHARGE_TYPES)[number] })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MANUAL_CHARGE_TYPES.map((t) => <SelectItem key={t} value={t}>{CHARGE_TYPE_LABELS[t]}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Service date</Label>
              <Input type="date" max={today()} value={form.serviceDate} onChange={(e) => set({ serviceDate: e.target.value })} />
            </div>
            <div className="col-span-2">
              <Label className="mb-1.5 block text-xs">Description <span className="text-red-500">*</span></Label>
              <Input maxLength={255} value={form.description} onChange={(e) => set({ description: e.target.value })} placeholder="e.g. CBC and LFT" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Quantity</Label>
              <Input inputMode="decimal" value={form.qty} onChange={(e) => set({ qty: e.target.value })} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">Rate (₹) <span className="text-red-500">*</span></Label>
              <Input inputMode="decimal" value={form.rate} onChange={(e) => set({ rate: e.target.value })} placeholder="450" />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">GST %</Label>
              <Input inputMode="decimal" value={form.gst} onChange={(e) => set({ gst: e.target.value })} />
            </div>
            <div className="flex items-end text-sm text-gray-700 dark:text-zinc-300">
              Total: <span className="ml-1.5" style={{ fontWeight: 700 }}>{formatMoney(Math.round(num(form.qty) * num(form.rate) * (1 + num(form.gst) / 100) * 100) / 100 || 0)}</span>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || form.description.trim().length < 3 || !(num(form.rate) > 0) || !(num(form.qty) > 0)}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() =>
                void run(async () => {
                  await ipdBillingService.addCharge(admissionId, {
                    chargeType: form.chargeType,
                    description: form.description.trim(),
                    qty: num(form.qty),
                    rate: num(form.rate),
                    gstPercent: num(form.gst) || 0,
                    serviceDate: form.serviceDate,
                  });
                  toast.success("Charge added.");
                }, "Could not add the charge.")
              }
            >
              Add charge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog?.kind === "deposit" || dialog?.kind === "refund"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{dialog?.kind === "refund" ? "Refund deposit" : "Take a deposit"}</DialogTitle>
            <DialogDescription>
              {dialog?.kind === "refund" ? `Up to ${formatMoney(summary.depositBalance)} is held.` : "A numbered receipt is created."}
            </DialogDescription>
          </DialogHeader>
          <MoneyFields form={form} set={set} showNote={dialog?.kind === "refund"} noteRequired />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || !moneyValid || (dialog?.kind === "refund" && form.note.trim().length < 5)}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() =>
                void run(async () => {
                  const payload = { amount: num(form.amount), method: form.method, reference: form.reference.trim() || undefined, note: form.note.trim() || undefined };
                  if (dialog?.kind === "refund") await ipdBillingService.refundDeposit(admissionId, { ...payload, note: form.note.trim() });
                  else await ipdBillingService.takeDeposit(admissionId, payload);
                  toast.success(dialog?.kind === "refund" ? "Refund recorded." : "Deposit recorded.");
                }, "Could not record it.")
              }
            >
              {dialog?.kind === "refund" ? "Refund" : "Take deposit"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog?.kind === "pay"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Take a payment</DialogTitle>
            <DialogDescription>
              {dialog?.kind === "pay" ? dialog.bill.billNumber + ": " + formatMoney(dialog.bill.due) + " is due." : ""}
            </DialogDescription>
          </DialogHeader>
          {dialog?.kind === "pay" && payerChoices(dialog.bill).length > 1 && (
            <div>
              <Label className="mb-1.5 block text-xs">Who is paying</Label>
              <Select
                value={form.payer}
                onValueChange={(v) => {
                  const choice = payerChoices(dialog.bill).find((c) => c.payer === v);
                  set({ payer: v as BillPayer, amount: choice ? String(choice.due) : form.amount, method: v === "Corporate" && form.method === "Deposit" ? "Bank transfer" : form.method });
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {payerChoices(dialog.bill).map((c) => (
                    <SelectItem key={c.payer} value={c.payer}>{c.label + " owes " + formatMoney(c.due)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <MoneyFields form={form} set={set} allowDeposit={form.payer === "Patient"} depositHeld={summary.depositBalance} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || !moneyValid}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() =>
                void run(async () => {
                  if (dialog?.kind !== "pay") return;
                  await ipdBillingService.payBill(dialog.bill.id, { amount: num(form.amount), method: form.method, reference: form.reference.trim() || undefined, payer: form.payer });
                  toast.success("Payment recorded.");
                }, "Could not record the payment.")
              }
            >
              Take payment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog?.kind === "issue"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Issue {form.billType === "Final" ? "the final" : "an interim"} bill</DialogTitle>
            <DialogDescription>
              {issue.closingOnly
                ? "Every charge for this stay is already on an earlier bill. This ₹0 final bill closes the account, and no more charges can be added after it."
                : `It covers ${formatMoney(summary.unbilledTotal)} not yet billed. Once issued, those charges are locked.`}
              {form.billType === "Interim" && !isDischarged ? " The final bill is issued after discharge." : ""}
            </DialogDescription>
          </DialogHeader>
          {canDiscount && !issue.closingOnly && (
            <div className="space-y-3 rounded-md border border-gray-200 p-3 dark:border-zinc-800">
              <p className="text-xs text-gray-600 dark:text-zinc-400">Discount (optional, needs a reason)</p>
              <div className="grid grid-cols-3 gap-3">
                <Input inputMode="decimal" placeholder="Amount ₹" value={form.discount} onChange={(e) => set({ discount: e.target.value })} />
                <Input className="col-span-2" maxLength={300} placeholder="Reason, e.g. staff relative" value={form.discountReason} onChange={(e) => set({ discountReason: e.target.value })} />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Cancel</Button>
            <Button
              disabled={busy || (num(form.discount) > 0 && form.discountReason.trim().length < 5)}
              className="text-white"
              style={{ backgroundColor: "var(--brand-primary)" }}
              onClick={() =>
                void run(async () => {
                  const discount = canDiscount && num(form.discount) > 0 ? { discountAmount: num(form.discount), discountReason: form.discountReason.trim() } : undefined;
                  const bill = await ipdBillingService.issueBill(admissionId, form.billType, discount);
                  toast.success(`Bill ${bill.billNumber} issued.`);
                }, "Could not issue the bill.")
              }
            >
              Issue bill
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog?.kind === "cancel" || dialog?.kind === "reverse"} onOpenChange={(o) => !o && !busy && setDialog(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{dialog?.kind === "cancel" ? "Cancel this bill" : "Reverse this charge"}</DialogTitle>
            <DialogDescription>
              {dialog?.kind === "cancel"
                ? `${dialog.bill.billNumber} is cancelled and its charges can be billed again.`
                : dialog?.kind === "reverse"
                  ? `${dialog.line.description}. A negative line is added; the original stays on the record.`
                  : ""}
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label className="mb-1.5 block text-xs">Reason <span className="text-red-500">*</span></Label>
            <Textarea rows={2} maxLength={300} autoFocus value={form.reason} onChange={(e) => set({ reason: e.target.value })} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog(null)} disabled={busy}>Back</Button>
            <Button
              disabled={busy || form.reason.trim().length < 5}
              className="text-white"
              style={{ backgroundColor: "#dc2626" }}
              onClick={() =>
                void run(async () => {
                  if (dialog?.kind === "cancel") await ipdBillingService.cancelBill(dialog.bill.id, form.reason.trim());
                  else if (dialog?.kind === "reverse") await ipdBillingService.reverseCharge(dialog.line.id, form.reason.trim());
                  toast.success(dialog?.kind === "cancel" ? "Bill cancelled." : "Charge reversed.");
                }, "Could not save.")
              }
            >
              {dialog?.kind === "cancel" ? "Cancel bill" : "Reverse charge"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={dialog?.kind === "view"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          {dialog?.kind === "view" && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {dialog.bill.billType} bill {dialog.bill.billNumber}
                  {dialog.bill.status === "Cancelled" ? " (cancelled)" : ""}
                </DialogTitle>
                <DialogDescription>
                  {dialog.bill.patientName} · {dialog.bill.periodFrom} to {dialog.bill.periodTo} · issued by {dialog.bill.issuedByName}
                </DialogDescription>
              </DialogHeader>
              <div className="overflow-x-auto rounded-md border border-gray-200 dark:border-zinc-800">
                <table className="w-full text-sm">
                  <tbody>
                    {groupCharges(dialog.bill.lines).map((group) => (
                      <GroupRows key={group.type} group={group} canReverse={false} onReverse={() => undefined} />
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="ml-auto w-full max-w-xs space-y-1 text-sm">
                <div className="flex justify-between"><span>Subtotal</span><span>{formatMoney(dialog.bill.subtotal)}</span></div>
                <div className="flex justify-between"><span>GST</span><span>{formatMoney(dialog.bill.taxTotal)}</span></div>
                {dialog.bill.discountAmount > 0 && <div className="flex justify-between"><span>Discount</span><span>-{formatMoney(dialog.bill.discountAmount)}</span></div>}
                <div className="flex justify-between text-base" style={{ fontWeight: 700 }}><span>Net payable</span><span>{formatMoney(dialog.bill.netAmount)}</span></div>
                <div className="flex justify-between"><span>Paid</span><span>{formatMoney(dialog.bill.paid)}</span></div>
                <div className="flex justify-between text-base" style={{ fontWeight: 700 }}><span>Due</span><span>{formatMoney(dialog.bill.due)}</span></div>
              </div>
              {dialog.bill.payments.length > 0 && (
                <div className="text-xs text-gray-600 dark:text-zinc-400">
                  {dialog.bill.payments.map((p) => (
                    <div key={p.id}>{when(p.receivedAt)} · {p.method}{p.reference ? ` ${p.reference}` : ""} · {formatMoney(p.amount)} · receipt {p.receiptNumber}</div>
                  ))}
                </div>
              )}
              <DialogFooter>
                <Button variant="outline" onClick={() => setDialog(null)}>Close</Button>
                <Button onClick={() => print(dialog.bill)} className="text-white" style={{ backgroundColor: "var(--brand-primary)" }}>
                  <Printer className="mr-1.5 h-3.5 w-3.5" /> Print
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {dialog?.kind === "tariffs" && <TariffDialog onClose={() => { setDialog(null); void load(); }} />}
      {dialog?.kind === "packages" && <PackagesDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === "companies" && <CorporatesDialog canManage={canTariff} onClose={() => setDialog(null)} />}
    </div>
  );
}

function GroupRows({
  group,
  canReverse: reversible,
  onReverse,
}: {
  group: ReturnType<typeof groupCharges>[number];
  canReverse: boolean;
  onReverse: (line: ChargeLine) => void;
}) {
  return (
    <>
      <tr className="bg-gray-50 dark:bg-zinc-900">
        <td colSpan={4} className="px-4 py-2 text-xs text-gray-700 dark:text-zinc-300" style={{ fontWeight: 600 }}>
          {group.label}
        </td>
        <td className="px-4 py-2 text-right text-xs text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>
          {formatMoney(group.total)}
        </td>
      </tr>
      {group.lines.map((line) => (
        <tr key={line.id} className={`border-t border-gray-100 dark:border-zinc-800/60 ${line.isReversal || line.isReversed ? "text-gray-400 dark:text-zinc-500" : ""}`}>
          <td className="whitespace-nowrap px-4 py-2 text-xs">{line.serviceDate}</td>
          <td className="px-2 py-2">
            <span className={line.isReversed ? "line-through" : ""}>{line.description}</span>
            {line.note && <span className="block text-[0.6875rem] text-gray-400">{line.note}</span>}
          </td>
          <td className="hidden whitespace-nowrap px-2 py-2 text-xs sm:table-cell">
            {line.qty} × {formatMoney(line.rate)}
            {line.gstPercent > 0 ? ` + ${line.gstPercent}% GST` : ""}
          </td>
          <td className="whitespace-nowrap px-2 py-2 text-xs">
            {line.billNumber ? <span className="text-gray-500">{line.billNumber}</span> : <span className="text-amber-600 dark:text-amber-400">Not billed</span>}
          </td>
          <td className="whitespace-nowrap px-4 py-2 text-right">
            {formatMoney(line.total)}
            {reversible && canReverse(line) && (
              <button type="button" title="Reverse" className="ml-2 align-middle text-gray-400 hover:text-red-600" onClick={() => onReverse(line)}>
                <X className="inline h-3.5 w-3.5" />
              </button>
            )}
          </td>
        </tr>
      ))}
    </>
  );
}

function MoneyFields({
  form,
  set,
  showNote,
  noteRequired,
  allowDeposit,
  depositHeld,
}: {
  form: { amount: string; method: string; reference: string; note: string };
  set: (patch: { amount?: string; method?: string; reference?: string; note?: string }) => void;
  showNote?: boolean;
  noteRequired?: boolean;
  allowDeposit?: boolean;
  depositHeld?: number;
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <div>
          <Label className="mb-1.5 block text-xs">Amount (₹) <span className="text-red-500">*</span></Label>
          <Input inputMode="decimal" value={form.amount} onChange={(e) => set({ amount: e.target.value })} placeholder="5000" />
        </div>
        <div>
          <Label className="mb-1.5 block text-xs">Method</Label>
          <Select value={form.method} onValueChange={(v) => set({ method: v })}>
            <SelectTrigger><SelectValue /></SelectTrigger>
            <SelectContent>
              {PAYMENT_METHODS.map((m) => <SelectItem key={m} value={m}>{m}</SelectItem>)}
              {allowDeposit && <SelectItem value="Deposit" disabled={!depositHeld}>From deposit ({formatMoney(depositHeld ?? 0)})</SelectItem>}
            </SelectContent>
          </Select>
        </div>
      </div>
      {form.method !== "Cash" && form.method !== "Deposit" && (
        <div>
          <Label className="mb-1.5 block text-xs">Reference</Label>
          <Input maxLength={80} value={form.reference} onChange={(e) => set({ reference: e.target.value })} placeholder="Transaction or cheque number" />
        </div>
      )}
      {showNote && (
        <div>
          <Label className="mb-1.5 block text-xs">Reason {noteRequired && <span className="text-red-500">*</span>}</Label>
          <Textarea rows={2} maxLength={300} value={form.note} onChange={(e) => set({ note: e.target.value })} placeholder="Why it is being refunded" />
        </div>
      )}
    </div>
  );
}

function TariffDialog({ onClose }: { onClose: () => void }) {
  const [tariffs, setTariffs] = useState<Tariff[] | null>(null);
  const [visit, setVisit] = useState({ rate: "", gst: "0" });
  const [nursing, setNursing] = useState({ rate: "", gst: "0" });
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const rows = await ipdBillingService.tariffs();
    setTariffs(rows);
    const v = rows.find((t) => t.chargeType === "DoctorVisit" && !t.doctorId);
    const n = rows.find((t) => t.chargeType === "Nursing");
    setVisit({ rate: v ? String(v.ratePerDay) : "", gst: v ? String(v.gstPercent) : "0" });
    setNursing({ rate: n ? String(n.ratePerDay) : "", gst: n ? String(n.gstPercent) : "0" });
  }, []);

  useEffect(() => {
    load().catch((error) => toast.error(errorText(error, "Could not load the rates.")));
  }, [load]);

  const save = async (chargeType: "DoctorVisit" | "Nursing", value: { rate: string; gst: string }) => {
    setBusy(true);
    try {
      await ipdBillingService.setTariff({ chargeType, ratePerDay: Number(value.rate), gstPercent: Number(value.gst) || 0 });
      toast.success("Rate saved.");
      await load();
    } catch (error) {
      toast.error(errorText(error, "Could not save the rate."));
    } finally {
      setBusy(false);
    }
  };

  const removeDoctorRate = async (tariff: Tariff) => {
    const confirmed = await confirmAction({
      title: `Remove the visit rate for ${tariff.doctorName ?? "this doctor"}?`,
      description: "Days not yet billed use the standard doctor visit rate instead. This cannot be undone.",
      confirmLabel: "Remove rate",
    });
    if (!confirmed) return;
    await ipdBillingService
      .removeTariff(tariff.id)
      .then(load)
      .catch((e) => toast.error(errorText(e, "Could not remove it.")));
  };

  const row = (label: string, hint: string, value: { rate: string; gst: string }, setValue: (v: { rate: string; gst: string }) => void, type: "DoctorVisit" | "Nursing") => (
    <div className="rounded-md border border-gray-200 p-3 dark:border-zinc-800">
      <p className="text-sm text-gray-900 dark:text-white" style={{ fontWeight: 600 }}>{label}</p>
      <p className="mb-2 text-xs text-gray-500 dark:text-zinc-400">{hint}</p>
      <div className="grid grid-cols-5 items-end gap-2">
        <div className="col-span-2">
          <Label className="mb-1 block text-[0.6875rem]">Rate per day (₹)</Label>
          <Input inputMode="decimal" value={value.rate} onChange={(e) => setValue({ ...value, rate: e.target.value })} />
        </div>
        <div>
          <Label className="mb-1 block text-[0.6875rem]">GST %</Label>
          <Input inputMode="decimal" value={value.gst} onChange={(e) => setValue({ ...value, gst: e.target.value })} />
        </div>
        <Button className="col-span-2 text-white" style={{ backgroundColor: "var(--brand-primary)" }} disabled={busy || !(Number(value.rate) >= 0) || value.rate === ""} onClick={() => void save(type, value)}>
          Save
        </Button>
      </div>
    </div>
  );

  const doctorRates = (tariffs ?? []).filter((t) => t.doctorId);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>In-patient rates</DialogTitle>
          <DialogDescription>Bed rates come from the ward. These are charged once per day. Changing a rate corrects days not yet billed.</DialogDescription>
        </DialogHeader>
        {tariffs === null ? (
          <p className="text-xs text-gray-500">Loading...</p>
        ) : (
          <div className="space-y-3">
            {row("Doctor visit", "Charged once per doctor per day, however many times they visit.", visit, setVisit, "DoctorVisit")}
            {row("Nursing care", "Charged once per day of stay. Leave unset for no nursing charge.", nursing, setNursing, "Nursing")}
            {doctorRates.length > 0 && (
              <div className="text-xs text-gray-600 dark:text-zinc-400">
                <p style={{ fontWeight: 600 }}>Doctor-specific rates</p>
                {doctorRates.map((t) => (
                  <div key={t.id} className="flex items-center justify-between py-1">
                    <span>{t.doctorName}: {formatMoney(t.ratePerDay)} per day</span>
                    <button type="button" className="text-red-600 hover:underline" onClick={() => void removeDoctorRate(t)}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
