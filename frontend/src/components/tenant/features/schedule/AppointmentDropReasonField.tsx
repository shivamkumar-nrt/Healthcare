"use client";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  getAppointmentDropReasonOptions,
  type AppointmentDropStatus,
} from "@/components/tenant/features/schedule/ScheduleCalendarStatus.helpers";

/** The API's limit on `cancellationReason`; enforced here so it cannot be sent. */
export const APPOINTMENT_DROP_REASON_MAX_LENGTH = 500;

interface AppointmentDropReasonFieldProps {
  /** Which list of reasons to offer — cancellation and no-show differ. */
  status: AppointmentDropStatus;
  option: string;
  other: string;
  onOptionChange: (value: string) => void;
  onOtherChange: (value: string) => void;
  /** Ties the visible label to the control for assistive technology. */
  idPrefix: string;
  disabled?: boolean;
}

/**
 * The reason picker shown before a booking is cancelled or marked no-show.
 *
 * The same preset reasons, and the same "Other" free text, as the Schedule
 * calendar's dialog — both come from `ScheduleCalendarStatus.helpers` — so a
 * reason recorded from the OPD queue reads the same as one recorded from the
 * calendar. Built from the existing `Select` and `Textarea` primitives with the
 * classes these dialogs already use, so it adds no new styling.
 */
export function AppointmentDropReasonField({
  status,
  option,
  other,
  onOptionChange,
  onOtherChange,
  idPrefix,
  disabled = false,
}: AppointmentDropReasonFieldProps) {
  const optionId = `${idPrefix}-reason`;
  const otherId = `${idPrefix}-reason-other`;

  return (
    <div className="space-y-2">
      <label
        htmlFor={optionId}
        className="text-xs text-gray-600 dark:text-zinc-400"
      >
        Reason <span className="text-red-500">*</span>
      </label>
      <Select value={option} onValueChange={onOptionChange} disabled={disabled}>
        <SelectTrigger id={optionId} aria-required="true">
          <SelectValue placeholder="Select reason" />
        </SelectTrigger>
        <SelectContent>
          {getAppointmentDropReasonOptions(status).map((value) => (
            <SelectItem key={value} value={value}>
              {value === "other" ? "Other" : value}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {option === "other" && (
        <Textarea
          id={otherId}
          aria-label="Describe the reason"
          aria-required="true"
          value={other}
          onChange={(event) => onOtherChange(event.target.value)}
          placeholder="Enter reason"
          rows={3}
          maxLength={APPOINTMENT_DROP_REASON_MAX_LENGTH}
          disabled={disabled}
          className="resize-none"
        />
      )}
    </div>
  );
}
