"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatTime12 } from "./slot-time.helpers";

/**
 * The width of a time field — the start-time select and the end-time box —
 * for a popup that does not declare its own. Matches the appointment popup's
 * `TIME_FIELD`: a rem minimum that follows the clinic's font size, with
 * `w-auto` so a wider font grows the field instead of clipping "AM".
 */
export const SLOT_TIME_FIELD = "w-auto min-w-[7.25rem] shrink-0";

/**
 * The start-time control of a booking popup's "Date & Time" row.
 *
 * Lifted out of the OPD appointment popup so the procedure calendar's popup
 * offers its start time the same way: a searchable list of free slots in
 * 12-hour labels, with the booking's current time always present so an
 * existing booking never shows an empty control. The caller decides which
 * slots are free — a practitioner's sessions, or a room's availability.
 */
export function SlotTimeSelect({
  value,
  slots,
  onValueChange,
  disabled,
  ariaLabel,
  className,
}: {
  /** `HH:mm`. */
  value: string;
  /** Free start times, `HH:mm`, in the order to list them. */
  slots: readonly string[];
  onValueChange: (value: string) => void;
  disabled?: boolean;
  ariaLabel: string;
  className?: string;
}) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger aria-label={ariaLabel} className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {/* The current time is always offered, even if the schedule no longer
            lists it, so an existing booking never shows an empty control. */}
        {value && !slots.includes(value) ? (
          <SelectItem value={value}>{formatTime12(value)}</SelectItem>
        ) : null}
        {slots.map((time) => (
          <SelectItem key={time} value={time}>
            {formatTime12(time)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * The read-only "to 12:45 PM  15m" beside the start time.
 *
 * The end of a booking follows from its length, so it matches the fields in
 * size but is dashed to show it is not typed into.
 */
export function SlotEndTime({
  endTime,
  durationMinutes,
  labelClassName,
  className,
}: {
  /** `HH:mm`, or empty while no start is chosen. */
  endTime: string;
  durationMinutes: number;
  labelClassName?: string;
  className?: string;
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className={`shrink-0 ${labelClassName ?? ""}`}>to</span>
      <div
        className={`${className ?? ""} justify-between gap-2 rounded-md border border-dashed border-gray-300 px-3 dark:border-zinc-700`}
        title="End time follows the slot length"
      >
        <span className="text-sm text-gray-700 tabular-nums dark:text-zinc-300">
          {endTime ? formatTime12(endTime) : "--:--"}
        </span>
        <span className="text-xs text-gray-400 dark:text-zinc-500">
          {durationMinutes}m
        </span>
      </div>
    </div>
  );
}
