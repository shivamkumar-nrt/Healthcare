import {
  CheckCircle,
  CircleDollarSign,
  Clock,
  FilePen,
  HelpCircle,
  Send,
  TrendingUp,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import {
  CLAIM_STATUS_LABELS,
  isClaimStatus,
  type ClaimStatus,
} from "../insurance-claims.helpers";

/** Colours and icons per status, as the original claim screens drew them. */
export const CLAIM_STATUS_STYLES: Record<
  ClaimStatus,
  { bg: string; text: string; icon: LucideIcon }
> = {
  draft: {
    bg: "bg-gray-500/10 border-gray-200 dark:border-zinc-700",
    text: "text-gray-600 dark:text-zinc-300",
    icon: FilePen,
  },
  submitted: {
    bg: "bg-blue-500/10 border-blue-200 dark:border-blue-800",
    text: "text-blue-600 dark:text-blue-400",
    icon: Send,
  },
  under_review: {
    bg: "bg-amber-500/10 border-amber-200 dark:border-amber-800",
    text: "text-amber-600 dark:text-amber-400",
    icon: Clock,
  },
  query_raised: {
    bg: "bg-orange-500/10 border-orange-200 dark:border-orange-800",
    text: "text-orange-600 dark:text-orange-400",
    icon: HelpCircle,
  },
  approved: {
    bg: "bg-green-500/10 border-green-200 dark:border-green-800",
    text: "text-green-600 dark:text-green-400",
    icon: CheckCircle,
  },
  partially_approved: {
    bg: "bg-teal-500/10 border-teal-200 dark:border-teal-800",
    text: "text-teal-600 dark:text-teal-400",
    icon: TrendingUp,
  },
  rejected: {
    bg: "bg-red-500/10 border-red-200 dark:border-red-800",
    text: "text-red-500 dark:text-red-400",
    icon: XCircle,
  },
  settled: {
    bg: "bg-emerald-500/10 border-emerald-200 dark:border-emerald-800",
    text: "text-emerald-600 dark:text-emerald-400",
    icon: CircleDollarSign,
  },
};

export function claimStatusStyle(status: string) {
  return isClaimStatus(status) ? CLAIM_STATUS_STYLES[status] : CLAIM_STATUS_STYLES.submitted;
}

export function ClaimStatusBadge({
  status,
  className = "text-[0.625rem] px-1.5 py-0",
  iconClassName = "w-3 h-3 mr-1",
}: {
  status: string;
  className?: string;
  iconClassName?: string;
}) {
  const style = claimStatusStyle(status);
  const Icon = style.icon;
  return (
    <Badge variant="outline" className={`${className} ${style.bg} ${style.text}`}>
      <Icon className={iconClassName} />
      {isClaimStatus(status) ? CLAIM_STATUS_LABELS[status] : status}
    </Badge>
  );
}
