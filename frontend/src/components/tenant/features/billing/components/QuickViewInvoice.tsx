/* eslint-disable @typescript-eslint/ban-ts-comment, @typescript-eslint/no-explicit-any */
// @ts-nocheck
import {
  Calendar,
  User as UserIcon,
  Stethoscope,
  MapPin,
  CreditCard,
  Hash,
  FileText,
  Clock,
  IndianRupee,
  X,
  AlertCircle,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  buildInvoiceRefundSummary,
  type BillingInvoiceUi,
  formatInvoiceDate,
  getGenderInitial,
  getPatientInitials,
} from "@/components/tenant/features/billing/billing-invoice.utils";
import {
  resolveStatusTone,
  statusToneGround,
  statusToneText,
  type StatusTone,
} from "@/lib/status-tone";
import { stripInternalRefs } from "@/lib/display-ref";
import { invoiceTaxRows } from "../invoice-tax.helpers";
type Invoice = BillingInvoiceUi;

interface QuickViewInvoiceProps {
  invoice: Invoice | null;
  open: boolean;
  onClose: () => void;
  onViewFull?: (id: string) => void;
  onRecordPayment?: (invoice: Invoice) => void;
}

/**
 * The invoice states, as tones. Refunded takes the brand colour rather than a
 * tone: money going back to a patient is not a failure and not a success, and
 * it has to stay tellable apart from Cancelled beside it.
 */
const statusTones: Record<string, StatusTone> = {
  Paid: "success",
  Pending: "warning",
  Overdue: "danger",
  Partial: "info",
  Cancelled: "neutral",
  Refunded: "brand",
  "Refund Pending": "info",
};

export function QuickViewInvoice({
  invoice,
  open,
  onClose,
  onViewFull,
  onRecordPayment,
}: QuickViewInvoiceProps) {
  if (!invoice) return null;

  const inv = invoice;
  const initials = getPatientInitials(inv.patientName);
  const tone = resolveStatusTone(inv.status, statusTones);
  const sc = { bg: statusToneGround(tone), text: statusToneText(tone) };
  const refundSummary = buildInvoiceRefundSummary({
    status: inv.status,
    refundStatus: inv.refundStatus,
    refundAmount: inv.refundAmount,
    refundRequestedDate: inv.refundRequestedDate,
    refundProcessedDate: inv.refundProcessedDate,
  });

  const formatDate = (d: string | null) =>
    formatInvoiceDate(d, {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  const formatCurrency = (n: number) =>
    "\u20B9" + n.toLocaleString("en-IN");
  const dueDateTime = inv.dueDate ? new Date(inv.dueDate).getTime() : NaN;
  const overdueDays = Number.isFinite(dueDateTime)
    ? Math.max(
        0,
        Math.ceil((new Date().getTime() - dueDateTime) / (1000 * 60 * 60 * 24)),
      )
    : 0;

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden [&>button:last-child]:hidden">
        {/* Header */}
        <SheetHeader variant="brand" className="pr-5">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <Avatar className="h-10 w-10">
                <AvatarFallback
                  className={`text-xs ${SHEET_BRAND_HEADER_TILE_CLASS}`}
                  style={{ fontWeight: 600 }}
                >
                  {initials}
                </AvatarFallback>
              </Avatar>
              <div>
                <SheetTitle>
                  {inv.patientName}
                </SheetTitle>
                <SheetDescription>
                  {inv.patientNumber} &middot; {inv.patientAge ?? "--"}
                  {inv.patientAge === null ? "" : "y"} /{" "}
                  {getGenderInitial(inv.patientGender)}
                </SheetDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={`text-[0.625rem] px-1.5 py-0 ${sc.text} ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
              >
                {inv.status}
              </Badge>
              <button
                onClick={onClose}
                className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </SheetHeader>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {/* Invoice ID & Amount */}
          <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <div>
                <div className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-zinc-400">
                  <Hash className="w-3 h-3" />
                  Invoice Number
                </div>
                <p
                  className="text-sm text-gray-900 dark:text-white mt-0.5"
                  style={{ fontWeight: 600 }}
                >
                  {inv.invoiceNumber}
                </p>
                {refundSummary ? (
                  <p className="mt-1 text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                    {refundSummary}
                  </p>
                ) : null}
              </div>
              <div className="text-right">
                <div className="text-xs text-gray-500 dark:text-zinc-400">
                  Total Amount
                </div>
                <p
                  className="text-lg text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {formatCurrency(inv.total)}
                </p>
              </div>
            </div>

            {/* Payment progress for partial */}
            {inv.status === "Partial" && (
              <div className="mt-3">
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-gray-500 dark:text-zinc-400">
                    Paid: {formatCurrency(inv.amountPaid)}
                  </span>
                  <span className="text-amber-600 dark:text-amber-400" style={{ fontWeight: 500 }}>
                    Due: {formatCurrency(inv.amountDue)}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-gray-200 dark:bg-zinc-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[var(--brand-primary)] rounded-full"
                    style={{
                      width: `${(inv.amountPaid / inv.total) * 100}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {inv.status === "Overdue" && (
              <div className="mt-3 flex items-center gap-1.5 text-xs text-red-500 dark:text-red-400">
                <AlertCircle className="w-3.5 h-3.5" />
                <span style={{ fontWeight: 500 }}>
                  Overdue by {overdueDays} days
                </span>
              </div>
            )}
          </div>

          {/* Details Grid */}
          <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
            <h4
              className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-3"
              style={{ fontWeight: 600 }}
            >
              Invoice Details
            </h4>
            <div className="grid grid-cols-2 gap-3">
              <DetailRow
                icon={Calendar}
                label="Invoice Date"
                value={formatDate(inv.date)}
              />
              <DetailRow
                icon={Clock}
                label="Due Date"
                value={formatDate(inv.dueDate)}
              />
              <DetailRow
                icon={Stethoscope}
                label="Doctor"
                value={inv.doctorName}
              />
              <DetailRow
                icon={UserIcon}
                label="Department"
                value={inv.department}
              />
              <DetailRow
                icon={MapPin}
                label="Branch"
                value={inv.branch}
              />
              {inv.consultationDisplayId && (
                <DetailRow
                  icon={FileText}
                  label="Consultation"
                  value={inv.consultationDisplayId}
                />
              )}
              {inv.paymentMethod && (
                <DetailRow
                  icon={CreditCard}
                  label="Payment"
                  value={`${inv.paymentMethod}${inv.transactionId ? ` (${inv.transactionId})` : ""}`}
                />
              )}
              {inv.paymentDate && (
                <DetailRow
                  icon={Calendar}
                  label="Paid On"
                  value={formatDate(inv.paymentDate)}
                />
              )}
            </div>
          </div>

          {/* Line Items */}
          <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
            <h4
              className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-3"
              style={{ fontWeight: 600 }}
            >
              Items ({inv.items.length})
            </h4>
            <div className="space-y-2">
              {inv.items.map((item, idx) => (
                <div
                  key={idx}
                  className="flex items-start justify-between text-sm"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-gray-700 dark:text-zinc-300 truncate">
                      {item.description}
                    </p>
                    <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                      {item.qty} x {formatCurrency(item.rate)}
                    </p>
                  </div>
                  <span
                    className="text-gray-900 dark:text-white ml-3 shrink-0"
                    style={{ fontWeight: 500 }}
                  >
                    {formatCurrency(item.amount)}
                  </span>
                </div>
              ))}
            </div>

            {/* Totals */}
            <div className="mt-3 pt-3 border-t border-gray-200 dark:border-zinc-800 space-y-1.5">
              <div className="flex justify-between text-xs text-gray-500 dark:text-zinc-400">
                <span>Subtotal</span>
                <span>{formatCurrency(inv.subtotal)}</span>
              </div>
              {inv.discount > 0 && (
                <div className="flex justify-between text-xs text-green-600 dark:text-green-400">
                  <span>Discount</span>
                  <span>- {formatCurrency(inv.discount)}</span>
                </div>
              )}
              {invoiceTaxRows(inv).map((row) => (
                <div key={row.label} className="flex justify-between text-xs text-gray-500 dark:text-zinc-400">
                  <span>{row.label}</span>
                  <span>+ {formatCurrency(row.amount)}</span>
                </div>
              ))}
              <div className="flex justify-between text-sm pt-1.5 border-t border-gray-200 dark:border-zinc-800">
                <span
                  className="text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  Total
                </span>
                <span
                  className="text-gray-900 dark:text-white"
                  style={{ fontWeight: 700 }}
                >
                  {formatCurrency(inv.total)}
                </span>
              </div>
            </div>
          </div>

          {/* Notes */}
          {stripInternalRefs(inv.notes) && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <h4
                className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
                style={{ fontWeight: 600 }}
              >
                Notes
              </h4>
              <p className="text-sm text-gray-600 dark:text-zinc-400">
                {stripInternalRefs(inv.notes)}
              </p>
            </div>
          )}

          {/* Meta */}
          <div className="p-4">
            <div className="flex items-center justify-between text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              <span>Created by {inv.createdBy}</span>
              <span>{formatDate(inv.createdAt)}</span>
            </div>
          </div>
        </div>

        {/* Footer — matching QuickViewPatient pattern */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          {(inv.status === "Pending" ||
            inv.status === "Partial" ||
            inv.status === "Overdue") &&
            onRecordPayment ? (
            <div className="flex flex-col gap-2">
              <Button
                className="w-full text-white"
                style={{ backgroundColor: "var(--brand-primary)" }}
                onClick={() => onRecordPayment(inv)}
              >
                <IndianRupee className="w-4 h-4 mr-1.5" />
                Record Payment
              </Button>
              <Button
                variant="outline"
                className="w-full border-gray-200 dark:border-zinc-700"
                onClick={() => onViewFull?.(inv.id)}
              >
                View Full Invoice
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              className="w-full border-gray-200 dark:border-zinc-700"
              onClick={() => onViewFull?.(inv.id)}
            >
              View Full Invoice
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: any;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{label}</p>
        <p
          className="text-sm text-gray-700 dark:text-zinc-300 truncate"
          style={{ fontWeight: 500 }}
        >
          {value}
        </p>
      </div>
    </div>
  );
}

