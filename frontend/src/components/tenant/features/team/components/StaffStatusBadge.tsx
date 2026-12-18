import {
  Ban,
  CheckCircle,
  Clock,
  Mail,
  PencilLine,
  XCircle,
} from "lucide-react";
import { cn } from "@/components/ui/utils";
import type { StaffStatus } from "../staff-model";

const STATUS_STYLES: Record<
  StaffStatus,
  { className: string; Icon: typeof CheckCircle }
> = {
  Active: {
    className:
      "bg-green-100 dark:bg-green-900/20 text-green-800 dark:text-green-400",
    Icon: CheckCircle,
  },
  Inactive: {
    className: "bg-gray-100 dark:bg-zinc-800 text-gray-800 dark:text-zinc-400",
    Icon: Ban,
  },
  Invited: {
    className:
      "bg-amber-100 dark:bg-amber-900/20 text-amber-800 dark:text-amber-400",
    Icon: Mail,
  },
  "Awaiting approval": {
    className: "bg-sky-100 dark:bg-sky-900/20 text-sky-800 dark:text-sky-400",
    Icon: Clock,
  },
  "Correction requested": {
    className:
      "bg-orange-100 dark:bg-orange-900/20 text-orange-800 dark:text-orange-400",
    Icon: PencilLine,
  },
  Rejected: {
    className: "bg-red-100 dark:bg-red-900/20 text-red-800 dark:text-red-400",
    Icon: XCircle,
  },
};

/** The staff list's status pill; `compact` is the card view's smaller size. */
export function StaffStatusBadge({
  status,
  compact = false,
}: {
  status: StaffStatus;
  compact?: boolean;
}) {
  const { className, Icon } = STATUS_STYLES[status];
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full font-medium",
        compact ? "gap-1 px-2 py-0.5" : "gap-1.5 px-2.5 py-1 text-xs",
        className,
      )}
    >
      <Icon className="w-3 h-3" />
      {status}
    </span>
  );
}
