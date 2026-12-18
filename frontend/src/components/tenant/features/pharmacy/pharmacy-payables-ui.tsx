"use client";

import { useMemo, useState } from "react";
import { Wallet, X } from "lucide-react";
import {
  PHARMACY_SUPPLIER_PAYMENT_METHODS,
  type PharmacyDueSchedule,
  type SupplierOption,
  type PharmacyPayablesAgeing,
  type PharmacyRateVariance,
  type PharmacySupplierBill,
  type PharmacySupplierPaymentMethod,
  type PharmacySupplierStatement,
} from "@/services/pharmacy.service";

export const formatInr = (value: number) =>
  "₹" +
  value.toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const formatDate = (iso: string | null) => {
  if (!iso) return "—";
  const parsed = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
};

const billStatusColor: Record<string, string> = {
  Unpaid: "#f59e0b",
  "Partially Paid": "#f97316",
  Paid: "#10b981",
  Cancelled: "#6b7280",
};

const thClass =
  "px-3 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400 whitespace-nowrap";
const thNum = `${thClass} text-right`;
const tdClass =
  "px-3 py-2 text-xs text-gray-900 dark:text-zinc-100 whitespace-nowrap";
const tdNum = `${tdClass} text-right tabular-nums`;
const trClass = "border-t border-gray-100 dark:border-zinc-800";
const totalRowClass =
  "border-t-2 border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900";

function Shell({
  count,
  emptyNote,
  children,
}: {
  count: number;
  emptyNote: string;
  children: React.ReactNode;
}) {
  if (count === 0) {
    return (
      <p className="text-xs text-gray-400 dark:text-zinc-500 px-3 py-6 rounded-lg border border-gray-200 dark:border-zinc-800 text-center">
        {emptyNote}
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
      {children}
    </div>
  );
}

export function AgeingTable({ ageing }: { ageing: PharmacyPayablesAgeing }) {
  return (
    <Shell
      count={ageing.suppliers.length}
      emptyNote="Nothing is owed to any supplier."
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Supplier</th>
            {ageing.totals.map((row) => (
              <th key={row.bucket} className={thNum}>
                {row.label}
              </th>
            ))}
            <th className={thNum}>Outstanding</th>
          </tr>
        </thead>
        <tbody>
          {ageing.suppliers.map((supplier) => (
            <tr key={supplier.supplierId} className={trClass}>
              <td className={tdClass}>
                {supplier.supplierName}
                {supplier.oldestOverdueDays > 0 ? (
                  <span className="block text-[0.625rem] text-red-500">
                    oldest {supplier.oldestOverdueDays} days overdue
                  </span>
                ) : null}
              </td>
              {supplier.buckets.map((bucket) => (
                <td
                  key={bucket.bucket}
                  className={tdNum}
                  style={{
                    color:
                      bucket.outstanding > 0 && bucket.bucket === "over90"
                        ? "#ef4444"
                        : undefined,
                  }}
                >
                  {bucket.outstanding > 0 ? formatInr(bucket.outstanding) : "—"}
                </td>
              ))}
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(supplier.outstanding)}
              </td>
            </tr>
          ))}
          <tr className={totalRowClass}>
            <td className={tdClass} style={{ fontWeight: 600 }}>
              Total
            </td>
            {ageing.totals.map((row) => (
              <td key={row.bucket} className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(row.outstanding)}
              </td>
            ))}
            <td className={tdNum} style={{ fontWeight: 600 }}>
              {formatInr(ageing.outstanding)}
            </td>
          </tr>
        </tbody>
      </table>
    </Shell>
  );
}

export function SupplierBillsTable({
  bills,
}: {
  bills: PharmacySupplierBill[];
}) {
  return (
    <Shell count={bills.length} emptyNote="No supplier bills recorded yet.">
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Ref</th>
            <th className={thClass}>Supplier</th>
            <th className={thClass}>Bill no</th>
            <th className={thClass}>Date</th>
            <th className={thClass}>Due</th>
            <th className={thNum}>Total</th>
            <th className={thNum}>Paid</th>
            <th className={thNum}>Outstanding</th>
            <th className={thClass}>Status</th>
          </tr>
        </thead>
        <tbody>
          {bills.map((bill) => (
            <tr key={bill.id} className={trClass}>
              <td className={tdClass}>{bill.code}</td>
              <td className={tdClass}>{bill.supplierName ?? "—"}</td>
              <td className={tdClass}>{bill.supplierBillNo}</td>
              <td className={tdClass}>{formatDate(bill.billDate)}</td>
              <td className={tdClass}>{formatDate(bill.dueDate)}</td>
              <td className={tdNum}>{formatInr(bill.totalAmount)}</td>
              <td className={tdNum}>{formatInr(bill.paidAmount)}</td>
              <td className={tdNum} style={{ fontWeight: 600 }}>
                {formatInr(bill.outstandingAmount)}
              </td>
              <td className={tdClass}>
                <span
                  style={{
                    fontWeight: 500,
                    color: billStatusColor[bill.status] ?? "#6b7280",
                  }}
                >
                  {bill.status}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}

export function SupplierStatementTable({
  statement,
}: {
  statement: PharmacySupplierStatement;
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Figure label="Opening" value={formatInr(statement.openingBalance)} />
        <Figure label="Billed" value={formatInr(statement.totalCredit)} />
        <Figure label="Paid" value={formatInr(statement.totalDebit)} />
        <Figure
          label="Closing"
          value={formatInr(statement.closingBalance)}
          color={statement.closingBalance > 0 ? "#f59e0b" : "#10b981"}
        />
      </div>

      <Shell
        count={statement.rows.length}
        emptyNote="No activity in this period — the opening balance carries straight through."
      >
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className={thClass}>Date</th>
              <th className={thClass}>Type</th>
              <th className={thClass}>Reference</th>
              <th className={thNum}>Billed</th>
              <th className={thNum}>Paid</th>
              <th className={thNum}>Balance</th>
            </tr>
          </thead>
          <tbody>
            {statement.rows.map((row, index) => (
              <tr key={`${row.reference}-${index}`} className={trClass}>
                <td className={tdClass}>{formatDate(row.date)}</td>
                <td className={tdClass}>{row.kind}</td>
                <td className={tdClass}>
                  {row.reference}
                  {row.narration ? (
                    <span className="block text-[0.625rem] text-gray-400 dark:text-zinc-500">
                      {row.narration}
                    </span>
                  ) : null}
                </td>
                <td className={tdNum}>
                  {row.credit > 0 ? formatInr(row.credit) : "—"}
                </td>
                <td className={tdNum}>
                  {row.debit > 0 ? formatInr(row.debit) : "—"}
                </td>
                <td className={tdNum} style={{ fontWeight: 500 }}>
                  {formatInr(row.balance)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Shell>
    </div>
  );
}

export function RateVarianceTable({
  variance,
}: {
  variance: PharmacyRateVariance;
}) {
  return (
    <Shell
      count={variance.rows.length}
      emptyNote="No item has been bought from more than one supplier at different rates — there is nothing to compare."
    >
      <table className="w-full">
        <thead className="bg-gray-50 dark:bg-zinc-900">
          <tr>
            <th className={thClass}>Item</th>
            <th className={thClass}>Cheapest</th>
            <th className={thNum}>Best rate</th>
            <th className={thClass}>Dearest</th>
            <th className={thNum}>Worst rate</th>
            <th className={thNum}>Spread</th>
            <th className={thNum}>Spread %</th>
          </tr>
        </thead>
        <tbody>
          {variance.rows.map((row) => (
            <tr key={row.medicineId} className={trClass}>
              <td className={tdClass}>{row.medicineName}</td>
              <td className={tdClass}>{row.bestSupplierName}</td>
              <td className={tdNum}>{formatInr(row.bestRate)}</td>
              <td className={tdClass}>{row.worstSupplierName}</td>
              <td className={tdNum}>{formatInr(row.worstRate)}</td>
              <td className={tdNum}>{formatInr(row.spread)}</td>
              <td
                className={tdNum}
                style={{
                  fontWeight: 600,
                  color: row.spreadPercent >= 25 ? "#ef4444" : undefined,
                }}
              >
                {row.spreadPercent}%
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Shell>
  );
}

/**
 * Entering a supplier bill (§3).
 *
 * The whole payables chain hung off a document nothing could create. The list,
 * the ageing, the statement, the payment plan and the payment dialog were all
 * built and reachable — and every one of them was permanently empty, because
 * `createSupplierBill` existed on the service and on the server and no screen
 * had ever called it. A clinic could see what it owed, plan what to pay and
 * record a payment, against bills it had no way to enter.
 *
 * The totals are computed here and shown as they are typed rather than asked
 * for: a bill total is arithmetic, and a form that accepts a typed total will
 * eventually be given one that does not match its own parts.
 */
export function RecordBillDialog({
  suppliers,
  defaultSupplierId,
  defaultDate,
  prefillInvoiceNo = "",
  onCancel,
  onSubmit,
  submitting,
}: {
  suppliers: SupplierOption[];
  defaultSupplierId: string;
  defaultDate: string;
  /**
   * The invoice number captured when the goods were taken in, if any.
   *
   * Only the parts a delivery can honestly supply are carried over. The money
   * is left blank on purpose: what was received and what was billed are
   * different figures, and filling the value in for somebody is how a receipt
   * total quietly becomes a bill nobody checked against the paper.
   */
  prefillInvoiceNo?: string;
  onCancel: () => void;
  onSubmit: (payload: {
    supplierId: string;
    supplierBillNo: string;
    billDate: string;
    dueDate?: string;
    subtotal: number;
    discountAmount?: number;
    cgstAmount?: number;
    sgstAmount?: number;
    igstAmount?: number;
    freightAmount?: number;
    otherCharges?: number;
    roundOffAmount?: number;
    notes?: string;
  }) => void;
  submitting: boolean;
}) {
  const [supplierId, setSupplierId] = useState(defaultSupplierId);
  const [billNo, setBillNo] = useState(prefillInvoiceNo);
  const [billDate, setBillDate] = useState(defaultDate);
  const [dueDate, setDueDate] = useState("");
  const [subtotal, setSubtotal] = useState("");
  const [discount, setDiscount] = useState("");
  const [cgst, setCgst] = useState("");
  const [sgst, setSgst] = useState("");
  const [igst, setIgst] = useState("");
  const [freight, setFreight] = useState("");
  const [other, setOther] = useState("");
  const [notes, setNotes] = useState("");

  const num = (value: string) => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const goods = num(subtotal) - num(discount);
  const tax = num(cgst) + num(sgst) + num(igst);
  const total =
    Math.round((goods + tax + num(freight) + num(other)) * 100) / 100;

  /*
   * Intra-state and inter-state tax are mutually exclusive on one bill.
   *
   * A bill carrying CGST and IGST together is not a rounding problem, it is a
   * bill somebody keyed into the wrong boxes — and it would flow straight into
   * the GST return.
   */
  const taxSplitWrong = num(igst) > 0 && num(cgst) + num(sgst) > 0;
  const dateOrderWrong = Boolean(dueDate) && dueDate < billDate;

  const canSubmit =
    supplierId.length > 0 &&
    billNo.trim().length > 0 &&
    billDate.length > 0 &&
    num(subtotal) > 0 &&
    goods >= 0 &&
    !taxSplitWrong &&
    !dateOrderWrong &&
    !submitting;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Record a supplier bill
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            {/* Said plainly, because the two are easy to confuse and only one
                of them creates the debt. */}
            The distributor&rsquo;s invoice, as it is written. Receiving the
            goods is a separate act on the GRN screen.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel"
          className="text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 mt-3">
        <Field label="Supplier">
          <select
            value={supplierId}
            onChange={(event) => setSupplierId(event.target.value)}
            className={inputClass}
          >
            <option value="">Choose&hellip;</option>
            {suppliers.map((supplier) => (
              <option key={supplier.id} value={supplier.id}>
                {supplier.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Bill number">
          <input
            type="text"
            value={billNo}
            onChange={(event) => setBillNo(event.target.value)}
            placeholder="ACM/26-27/1188"
            className={inputClass}
          />
        </Field>
        <Field label="Bill date">
          <input
            type="date"
            value={billDate}
            onChange={(event) => setBillDate(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Due date">
          <input
            type="date"
            value={dueDate}
            onChange={(event) => setDueDate(event.target.value)}
            className={inputClass}
          />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 mt-3">
        <Field label="Goods value">
          <input
            type="number"
            min={0}
            step="0.01"
            value={subtotal}
            onChange={(event) => setSubtotal(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Discount">
          <input
            type="number"
            min={0}
            step="0.01"
            value={discount}
            onChange={(event) => setDiscount(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Freight">
          <input
            type="number"
            min={0}
            step="0.01"
            value={freight}
            onChange={(event) => setFreight(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Other charges">
          <input
            type="number"
            min={0}
            step="0.01"
            value={other}
            onChange={(event) => setOther(event.target.value)}
            className={inputClass}
          />
        </Field>
      </div>

      <div className="grid gap-3 sm:grid-cols-3 mt-3">
        <Field label="CGST">
          <input
            type="number"
            min={0}
            step="0.01"
            value={cgst}
            onChange={(event) => setCgst(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="SGST">
          <input
            type="number"
            min={0}
            step="0.01"
            value={sgst}
            onChange={(event) => setSgst(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="IGST">
          <input
            type="number"
            min={0}
            step="0.01"
            value={igst}
            onChange={(event) => setIgst(event.target.value)}
            className={inputClass}
          />
        </Field>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {taxSplitWrong ? (
            <span className="text-red-600 dark:text-red-400">
              A bill carries IGST or CGST+SGST, never both.
            </span>
          ) : dateOrderWrong ? (
            <span className="text-red-600 dark:text-red-400">
              A bill cannot fall due before it was raised.
            </span>
          ) : goods < 0 ? (
            <span className="text-red-600 dark:text-red-400">
              The discount is larger than the goods.
            </span>
          ) : (
            <>
              Goods {formatInr(goods)} + tax {formatInr(tax)} ={" "}
              <span style={{ fontWeight: 600 }}>{formatInr(total)}</span>
            </>
          )}
        </p>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Notes (optional)"
            className="h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none w-44"
          />
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                supplierId,
                supplierBillNo: billNo.trim(),
                billDate,
                dueDate: dueDate || undefined,
                subtotal: num(subtotal),
                discountAmount: num(discount) || undefined,
                cgstAmount: num(cgst) || undefined,
                sgstAmount: num(sgst) || undefined,
                igstAmount: num(igst) || undefined,
                freightAmount: num(freight) || undefined,
                otherCharges: num(other) || undefined,
                notes: notes.trim() || undefined,
              })
            }
            className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
          >
            {submitting ? "Saving…" : "Save bill"}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Record a payment to a supplier.
 *
 * Automatic allocation is the default because oldest-due-first is what a
 * supplier ledger expects and typing it out invites the mistake it exists to
 * prevent. Choosing bills by hand stays available for the case the default
 * cannot know about — a supplier who insists a particular invoice is settled.
 */
export function RecordPaymentDialog({
  supplierName,
  openBills,
  openCredits,
  defaultDate,
  onCancel,
  onSubmit,
  submitting,
}: {
  supplierName: string;
  openBills: PharmacySupplierBill[];
  /**
   * Debit notes raised against this supplier and not yet credited back.
   *
   * Offered here because settling a return and paying a bill were two
   * disconnected acts — which is how a clinic ends up having returned expired
   * stock worth ten thousand, paid the bill in full, and holding two records
   * that each look right against a ledger that is out by ten thousand.
   */
  openCredits: Array<{
    id: string;
    noteNumber: string;
    noteDate: string;
    outstandingAmount: number;
  }>;
  defaultDate: string;
  onCancel: () => void;
  onSubmit: (payload: {
    paymentDate: string;
    method: PharmacySupplierPaymentMethod;
    referenceNo?: string;
    amount: number;
    allocations?: Array<{ billId: string; amount: number }>;
    debitNotes?: Array<{ purchaseReturnId: string; amount: number }>;
    notes?: string;
  }) => void;
  submitting: boolean;
}) {
  const [paymentDate, setPaymentDate] = useState(defaultDate);
  const [method, setMethod] =
    useState<PharmacySupplierPaymentMethod>("NEFT");
  const [referenceNo, setReferenceNo] = useState("");
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [manual, setManual] = useState(false);
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [creditPicked, setCreditPicked] = useState<Record<string, string>>({});

  const totalOutstanding = useMemo(
    () => openBills.reduce((sum, bill) => sum + bill.outstandingAmount, 0),
    [openBills],
  );

  const parsedAmount = Number(amount);

  const debitNotes = useMemo(
    () =>
      Object.entries(creditPicked)
        .map(([purchaseReturnId, raw]) => ({
          purchaseReturnId,
          amount: Number(raw),
        }))
        .filter((line) => Number.isFinite(line.amount) && line.amount > 0),
    [creditPicked],
  );
  const creditApplied = debitNotes.reduce((sum, line) => sum + line.amount, 0);

  /*
   * What the bills can be cleared by: money plus credit.
   *
   * Kept apart from the amount, which is what leaves the bank. A payment that
   * reports cash which never moved is a bank reconciliation nobody can finish.
   */
  const settleable = parsedAmount > 0 ? parsedAmount + creditApplied : creditApplied;
  // A payment of nothing in cash is fine if a debit note is settling the bill.
  const amountValid =
    (Number.isFinite(parsedAmount) && parsedAmount > 0) || creditApplied > 0;

  const allocations = useMemo(
    () =>
      Object.entries(picked)
        .map(([billId, raw]) => ({ billId, amount: Number(raw) }))
        .filter((line) => Number.isFinite(line.amount) && line.amount > 0),
    [picked],
  );
  const allocatedTotal = allocations.reduce((sum, line) => sum + line.amount, 0);
  const overAllocated = manual && allocatedTotal > settleable;

  // The server refuses this too; catching it here means the person is told
  // while the form is still in front of them.
  const overCredited = openCredits.some((note) => {
    const applied = Number(creditPicked[note.id] ?? 0);
    return Number.isFinite(applied) && applied > note.outstandingAmount;
  });

  const canSubmit =
    amountValid && !overAllocated && !overCredited && !submitting;

  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p
            className="text-sm text-gray-900 dark:text-white"
            style={{ fontWeight: 600 }}
          >
            Pay {supplierName}
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-0.5">
            {formatInr(totalOutstanding)} outstanding across {openBills.length}{" "}
            open bill{openBills.length === 1 ? "" : "s"}.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cancel"
          className="text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300 transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid gap-3 sm:grid-cols-4 mt-3">
        <Field label="Date">
          <input
            type="date"
            value={paymentDate}
            onChange={(event) => setPaymentDate(event.target.value)}
            className={inputClass}
          />
        </Field>
        <Field label="Method">
          <select
            value={method}
            onChange={(event) =>
              setMethod(event.target.value as PharmacySupplierPaymentMethod)
            }
            className={inputClass}
          >
            {PHARMACY_SUPPLIER_PAYMENT_METHODS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Reference">
          <input
            type="text"
            value={referenceNo}
            onChange={(event) => setReferenceNo(event.target.value)}
            placeholder="Cheque no / UTR"
            className={inputClass}
          />
        </Field>
        <Field label="Amount">
          <input
            type="number"
            min={0}
            step="0.01"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            className={inputClass}
          />
        </Field>
      </div>

      <label className="flex items-center gap-2 mt-3">
        <input
          type="checkbox"
          checked={manual}
          onChange={(event) => setManual(event.target.checked)}
          className="h-3.5 w-3.5"
        />
        <span className="text-xs text-gray-600 dark:text-zinc-300">
          Choose which bills this settles
        </span>
        <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
          (otherwise the oldest due are cleared first)
        </span>
      </label>

      {manual ? (
        <div className="mt-2 overflow-x-auto rounded-md border border-gray-200 dark:border-zinc-800 max-h-56">
          <table className="w-full">
            <thead className="bg-gray-50 dark:bg-zinc-900">
              <tr>
                <th className={thClass}>Bill</th>
                <th className={thClass}>Due</th>
                <th className={thNum}>Outstanding</th>
                <th className={thNum}>Apply</th>
              </tr>
            </thead>
            <tbody>
              {openBills.map((bill) => (
                <tr key={bill.id} className={trClass}>
                  <td className={tdClass}>{bill.supplierBillNo}</td>
                  <td className={tdClass}>{formatDate(bill.dueDate)}</td>
                  <td className={tdNum}>
                    {formatInr(bill.outstandingAmount)}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <input
                      type="number"
                      min={0}
                      max={bill.outstandingAmount}
                      step="0.01"
                      value={picked[bill.id] ?? ""}
                      onChange={(event) =>
                        setPicked((current) => ({
                          ...current,
                          [bill.id]: event.target.value,
                        }))
                      }
                      className="w-24 h-7 px-2 text-xs text-right border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none tabular-nums"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {openCredits.length > 0 ? (
        <div className="mt-3 rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden">
          <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900 border-b border-gray-200 dark:border-zinc-800">
            <p className="text-xs text-gray-700 dark:text-zinc-300">
              Set off debit notes
            </p>
            <p className="text-[0.625rem] text-gray-500 dark:text-zinc-400">
              {/* The reason the box is here rather than on another screen. */}
              {formatInr(
                openCredits.reduce(
                  (sum, note) => sum + note.outstandingAmount,
                  0,
                ),
              )}{" "}
              is owed back by this supplier. Anything applied here reduces the
              cheque and settles the note at the same time.
            </p>
          </div>
          <div className="max-h-40 overflow-y-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-zinc-900">
                <tr>
                  <th className={thClass}>Note</th>
                  <th className={thClass}>Date</th>
                  <th className={thNum}>Outstanding</th>
                  <th className={thNum}>Apply</th>
                </tr>
              </thead>
              <tbody>
                {openCredits.map((note) => (
                  <tr key={note.id} className={trClass}>
                    <td className={tdClass}>{note.noteNumber}</td>
                    <td className={tdClass}>{formatDate(note.noteDate)}</td>
                    <td className={tdNum}>
                      {formatInr(note.outstandingAmount)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      <input
                        type="number"
                        min={0}
                        max={note.outstandingAmount}
                        step="0.01"
                        value={creditPicked[note.id] ?? ""}
                        onChange={(event) =>
                          setCreditPicked((current) => ({
                            ...current,
                            [note.id]: event.target.value,
                          }))
                        }
                        className="w-24 h-7 px-2 text-xs text-right border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none tabular-nums"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3 mt-3">
        <p className="text-xs text-gray-500 dark:text-zinc-400">
          {overCredited ? (
            <span className="text-red-600 dark:text-red-400">
              A debit note cannot be applied for more than is outstanding on it.
            </span>
          ) : !amountValid ? (
            <span className="text-red-600 dark:text-red-400">
              Enter an amount greater than zero.
            </span>
          ) : overAllocated ? (
            <span className="text-red-600 dark:text-red-400">
              Allocations ({formatInr(allocatedTotal)}) exceed the{" "}
              {formatInr(settleable)} this payment settles.
            </span>
          ) : manual && allocatedTotal < settleable ? (
            <>{formatInr(settleable - allocatedTotal)} will stay on account.</>
          ) : creditApplied > 0 ? (
            <>
              {/* Spelled out, because the cheque and the settlement are now
                  two different numbers on the same form. */}
              {formatInr(parsedAmount > 0 ? parsedAmount : 0)} paid plus{" "}
              {formatInr(creditApplied)} in debit notes settles{" "}
              {formatInr(settleable)}. Oldest due bills first.
            </>
          ) : (
            <>Oldest due bills will be cleared first.</>
          )}
        </p>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Notes (optional)"
            className="h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none w-44"
          />
          <button
            type="button"
            onClick={onCancel}
            className="h-8 px-3 text-xs rounded-md border border-gray-200 dark:border-zinc-700 text-gray-600 dark:text-zinc-300 hover:bg-gray-50 dark:hover:bg-zinc-800 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() =>
              onSubmit({
                paymentDate,
                method,
                referenceNo: referenceNo.trim() || undefined,
                // Zero is a real answer once a debit note is settling the
                // bill: nothing left the bank, and saying otherwise would put
                // cash in the ledger that never moved.
                amount: Number.isFinite(parsedAmount) && parsedAmount > 0
                  ? parsedAmount
                  : 0,
                allocations: manual && allocations.length ? allocations : undefined,
                debitNotes: debitNotes.length ? debitNotes : undefined,
                notes: notes.trim() || undefined,
              })
            }
            className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white hover:opacity-90 disabled:opacity-50 disabled:cursor-not-allowed transition-opacity"
          >
            {submitting ? "Recording…" : "Record payment"}
          </button>
        </div>
      </div>
    </div>
  );
}

const inputClass =
  "mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]";

function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block">
      <span className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
        {label}
      </span>
      {children}
    </label>
  );
}

function Figure({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <div className="text-center px-3 py-2.5 rounded-lg bg-gray-50 dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800">
      <div
        className="text-sm text-gray-900 dark:text-white tabular-nums"
        style={{ fontWeight: 600, color }}
      >
        {value}
      </div>
      <div
        className="text-[0.625rem] text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
        style={{ fontWeight: 500 }}
      >
        {label}
      </div>
    </div>
  );
}

/**
 * What has to be paid, and when (§3).
 *
 * Kept apart from the ageing table on purpose. Ageing measures how late
 * something already is — the right report for a supplier chasing the clinic,
 * and the wrong one for the clinic deciding what to release on Friday, where a
 * bill due in four days is not overdue and is the most urgent thing on the
 * list.
 *
 * Credit is netted here and nowhere else. On the ageing, debit notes are shown
 * separately because a return the supplier has not credited is money claimed
 * rather than money agreed. Planning is the one place that flips: deciding how
 * much cash to arrange, a claim you intend to set off is exactly what reduces
 * the cheque.
 */
export function DueScheduleTable({
  plan,
  horizonDays,
  onHorizonChange,
}: {
  plan: PharmacyDueSchedule;
  horizonDays: number;
  onHorizonChange: (days: number) => void;
}) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-xs text-gray-500 dark:text-zinc-400">
          Plan the next
        </span>
        <select
          value={String(horizonDays)}
          onChange={(event) => onHorizonChange(Number(event.target.value))}
          className="h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none"
        >
          <option value="7">7 days</option>
          <option value="15">15 days</option>
          <option value="30">30 days</option>
          <option value="60">60 days</option>
        </select>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {plan.buckets
          .filter((bucket) => bucket.key !== "later")
          .map((bucket) => (
            <div
              key={bucket.key}
              className="px-3 py-2.5 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900"
            >
              <div className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400">
                {bucket.label}
              </div>
              <div
                className="text-sm text-gray-900 dark:text-white tabular-nums"
                style={{
                  fontWeight: 600,
                  color:
                    bucket.key === "overdue" && bucket.amount > 0
                      ? "#ef4444"
                      : bucket.key === "undated" && bucket.amount > 0
                        ? "#f59e0b"
                        : undefined,
                }}
              >
                {formatInr(bucket.amount)}
              </div>
              <div className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                {bucket.billCount} bill{bucket.billCount === 1 ? "" : "s"}
              </div>
            </div>
          ))}
      </div>

      <div className="px-4 py-2.5 rounded-lg border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
        <p className="text-xs text-gray-600 dark:text-zinc-300">{plan.note}</p>
      </div>

      <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-zinc-800">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-zinc-900">
            <tr>
              <th className={thClass}>Supplier</th>
              <th className={thClass}>First due</th>
              <th className={thNum}>Overdue</th>
              <th className={thNum}>Due in {horizonDays}d</th>
              <th className={thNum}>Debit notes</th>
              <th className={thNum}>Cash needed</th>
            </tr>
          </thead>
          <tbody>
            {plan.suppliers.length === 0 ? (
              <tr>
                <td className={tdClass} colSpan={6}>
                  Nothing falls due in the next {horizonDays} days.
                </td>
              </tr>
            ) : (
              plan.suppliers.map((row) => (
                <tr key={row.supplierId} className={trClass}>
                  <td className={tdClass}>{row.supplierName}</td>
                  <td className={tdClass}>{formatDate(row.earliestDueDate)}</td>
                  <td
                    className={tdNum}
                    style={{ color: row.overdue > 0 ? "#ef4444" : undefined }}
                  >
                    {formatInr(row.overdue)}
                  </td>
                  <td className={tdNum}>{formatInr(row.dueWithinHorizon)}</td>
                  <td
                    className={tdNum}
                    style={{
                      color: row.availableCredit > 0 ? "#10b981" : undefined,
                    }}
                  >
                    {row.availableCredit > 0
                      ? `−${formatInr(row.availableCredit)}`
                      : "—"}
                  </td>
                  <td className={tdNum} style={{ fontWeight: 600 }}>
                    {formatInr(row.cashRequired)}
                  </td>
                </tr>
              ))
            )}
            {plan.suppliers.length > 0 ? (
              <tr className="border-t border-gray-200 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900">
                <td className={tdClass} colSpan={2} style={{ fontWeight: 600 }}>
                  Total
                </td>
                <td className={tdNum} style={{ fontWeight: 600 }}>
                  {formatInr(plan.totals.overdue)}
                </td>
                <td className={tdNum} style={{ fontWeight: 600 }}>
                  {formatInr(plan.totals.dueWithinHorizon)}
                </td>
                <td className={tdNum} style={{ fontWeight: 600 }}>
                  {plan.totals.availableCredit > 0
                    ? `−${formatInr(plan.totals.availableCredit)}`
                    : "—"}
                </td>
                <td className={tdNum} style={{ fontWeight: 600 }}>
                  {formatInr(plan.totals.cashRequired)}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function PayableEmptyState({ label }: { label: string }) {
  return (
    <div className="text-center py-12">
      <Wallet className="w-10 h-10 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
      <p className="text-sm text-gray-500 dark:text-zinc-400">
        Could not load the {label}
      </p>
      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
        Try a different filter
      </p>
    </div>
  );
}
