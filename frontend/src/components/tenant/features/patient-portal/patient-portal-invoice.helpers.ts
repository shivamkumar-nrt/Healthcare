import { formatCurrencyAmount } from "@/lib/currency-format";

export function getPatientPortalInvoiceTone(status: string): {
  amount: string;
  badge: string;
  header: string;
  iconBg: string;
  iconText: string;
} {
  switch (status) {
    case "Paid":
      return {
        amount: "text-emerald-600 dark:text-emerald-400",
        badge:
          "border-emerald-200 text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 dark:border-emerald-800",
        header:
          "bg-gradient-to-r from-emerald-50 to-emerald-100/50 dark:from-emerald-900/10 dark:to-emerald-900/5",
        iconBg: "bg-emerald-50 dark:bg-emerald-900/20",
        iconText: "text-emerald-600 dark:text-emerald-400",
      };
    case "Refund Pending":
      return {
        amount: "text-sky-600 dark:text-sky-400",
        badge:
          "border-sky-200 text-sky-700 bg-sky-50 dark:bg-sky-900/20 dark:border-sky-800 dark:text-sky-300",
        header:
          "bg-gradient-to-r from-sky-50 to-sky-100/50 dark:from-sky-900/10 dark:to-sky-900/5",
        iconBg: "bg-sky-50 dark:bg-sky-900/20",
        iconText: "text-sky-600 dark:text-sky-400",
      };
    case "Refunded":
      return {
        amount: "text-violet-600 dark:text-violet-400",
        badge:
          "border-violet-200 text-violet-700 bg-violet-50 dark:bg-violet-900/20 dark:border-violet-800 dark:text-violet-300",
        header:
          "bg-gradient-to-r from-violet-50 to-violet-100/50 dark:from-violet-900/10 dark:to-violet-900/5",
        iconBg: "bg-violet-50 dark:bg-violet-900/20",
        iconText: "text-violet-600 dark:text-violet-400",
      };
    case "Cancelled":
      return {
        amount: "text-gray-600 dark:text-zinc-300",
        badge:
          "border-gray-200 text-gray-600 bg-gray-50 dark:bg-zinc-800/80 dark:border-zinc-700 dark:text-zinc-300",
        header:
          "bg-gradient-to-r from-gray-50 to-gray-100/50 dark:from-zinc-900/30 dark:to-zinc-900/10",
        iconBg: "bg-gray-100 dark:bg-zinc-800/80",
        iconText: "text-gray-600 dark:text-zinc-300",
      };
    default:
      return {
        amount: "text-amber-600 dark:text-amber-400",
        badge:
          "border-amber-200 text-amber-600 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800",
        header:
          "bg-gradient-to-r from-amber-50 to-amber-100/50 dark:from-amber-900/10 dark:to-amber-900/5",
        iconBg: "bg-amber-50 dark:bg-amber-900/20",
        iconText: "text-amber-600 dark:text-amber-400",
      };
  }
}

export function isPatientPortalRefundState(status: string): boolean {
  return status === "Refund Pending" || status === "Refunded";
}

export function buildPatientPortalRefundSummary(input: {
  currency: string;
  refundStatus: string | null;
  refundAmount: number | null;
  refundProcessedDate: string | null;
  refundRequestedDate: string | null;
  status: string;
}): string | null {
  const amount =
    typeof input.refundAmount === "number" && input.refundAmount > 0
      ? formatCurrencyAmount(input.refundAmount, input.currency)
      : null;
  const requestedDate = formatPatientPortalDate(input.refundRequestedDate);
  const processedDate = formatPatientPortalDate(input.refundProcessedDate);

  if (input.status === "Refund Pending") {
    if (amount && requestedDate) {
      return `Refund requested for ${amount} on ${requestedDate}`;
    }
    if (amount) {
      return `Refund requested for ${amount}`;
    }
    if (requestedDate) {
      return `Refund requested on ${requestedDate}`;
    }
    return "Refund request submitted";
  }

  if (input.status === "Refunded") {
    if (amount && processedDate) {
      return `Refunded ${amount} on ${processedDate}`;
    }
    if (amount) {
      return `Refunded ${amount}`;
    }
    if (processedDate) {
      return `Refund completed on ${processedDate}`;
    }
    return "Refund completed";
  }

  if (input.refundStatus === "Rejected") {
    if (processedDate) {
      return `Refund Rejected on ${processedDate}`;
    }
    return "Refund Rejected";
  }

  return null;
}

function formatPatientPortalDate(value: string | null): string | null {
  if (!value) {
    return null;
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
