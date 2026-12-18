"use client";

import { Controller, UseFormReturn } from "react-hook-form";
import { Copy, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/components/ui/utils";
import type { AssignableBranch } from "@/services/users.service";
import type { StaffWizardValues } from "../staff-onboarding.schema";
import { SESSION_FREQUENCY_OPTIONS } from "../staff-onboarding.constants";
import {
  SCHEDULE_PRESETS,
  SCHEDULE_TIME_OPTIONS,
  copyDayToWorkingDays,
  countDaySlots,
  formatShortTime,
  formatTime12,
  newLunchBreak,
  newSitting,
  normaliseTime,
  toMinutes,
  validateWeek,
  SITTING_TYPE_OPTIONS,
  procedureMinutes,
  type SittingType,
} from "../staff-schedule.helpers";
import { Field, SmallSwitch, compactSelectTrigger } from "./fields";

type Week = StaffWizardValues["onboarding"]["weeklySchedule"];
type Day = Week[number];

interface Props {
  form: UseFormReturn<StaffWizardValues>;
  branches: AssignableBranch[];
  /** Start-to-start minutes: appointment length plus the gap. */
  slotMinutes: number;
  /**
   * A therapist's sittings are all for procedures, so the per-sitting
   * Consultation / Procedure / Both choice is not offered.
   */
  procedureOnly?: boolean;
}

const DEFAULT_SITTINGS: [string, string][] = [
  ["10:00", "14:00"],
  ["16:00", "19:00"],
];

/** A time picker in quarter hours, 12-hour labels, no seconds. */
function TimeSelect({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (next: string) => void;
  label: string;
}) {
  const normalised = normaliseTime(value);
  const options = SCHEDULE_TIME_OPTIONS.some(
    (item) => item.value === normalised,
  )
    ? SCHEDULE_TIME_OPTIONS
    : normalised
      ? [
          { value: normalised, label: formatTime12(normalised) },
          ...SCHEDULE_TIME_OPTIONS,
        ]
      : SCHEDULE_TIME_OPTIONS;
  return (
    <Select value={normalised || undefined} onValueChange={onChange}>
      <SelectTrigger
        aria-label={label}
        className="h-8 w-full min-w-0 justify-center rounded-md border-border bg-background px-1 text-[12px] tabular-nums [&>svg]:hidden"
      >
        {/* The short form fits the table; the list shows the full time. */}
        <span>{normalised ? formatShortTime(normalised) : "--:--"}</span>
      </SelectTrigger>
      <SelectContent hideSearch className="max-h-64">
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** A from–to pair, or a link to add one. */
function RangeCell({
  label,
  range,
  onChange,
  onRemove,
  onAdd,
  addLabel,
  footer,
}: {
  label: string;
  range: { startTime: string; endTime: string } | undefined;
  onChange: (patch: { startTime?: string; endTime?: string }) => void;
  onRemove: () => void;
  onAdd: () => void;
  addLabel: string;
  /** Shown under the times, e.g. what the sitting is open for. */
  footer?: React.ReactNode;
}) {
  if (!range) {
    return (
      <button
        type="button"
        onClick={onAdd}
        className="inline-flex h-8 items-center gap-1 rounded-md px-1.5 text-[12px] text-primary hover:bg-primary/5"
      >
        <Plus className="size-3.5" />
        {addLabel}
      </button>
    );
  }
  return (
    <div className="min-w-0">
      <div className="flex min-w-0 items-center gap-1">
        <TimeSelect
          label={`${label} from`}
          value={range.startTime}
          onChange={(startTime) => onChange({ startTime })}
        />
        <span className="text-[11px] text-muted-foreground">to</span>
        <TimeSelect
          label={`${label} to`}
          value={range.endTime}
          onChange={(endTime) => onChange({ endTime })}
        />
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${label.toLowerCase()}`}
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {footer}
    </div>
  );
}

/** Consultation / Procedure / Both, as three small toggles. */
function SittingTypeSwitch({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (next: SittingType) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="mt-1 inline-flex rounded-md border border-border bg-muted/40 p-0.5"
    >
      {SITTING_TYPE_OPTIONS.map((option) => {
        const active = (value || "OPD") === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={cn(
              "rounded px-1.5 py-0.5 text-[10.5px] font-medium transition-colors",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {option.value === "OPD"
              ? "Consult"
              : option.value === "Procedure"
                ? "Proc"
                : "Both"}
          </button>
        );
      })}
    </div>
  );
}

const COLUMNS =
  "md:grid md:grid-cols-[116px_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_104px_58px] md:items-center md:gap-2.5";

/**
 * The doctor's week as one line per day: on or off, morning and evening
 * sittings, an optional break, how often it repeats, and the slots it makes.
 * Saving writes this as the doctor's consultation schedule.
 */
export function WeeklyTimingsTable({
  form,
  branches,
  slotMinutes,
  procedureOnly = false,
}: Props) {
  const { control, watch, setValue } = form;
  const week = watch("onboarding.weeklySchedule");
  const memberBranchIds = watch("branchIds") ?? [];
  const primaryBranchId = watch("primaryBranchId");
  /*
   * The schedule can only be kept at a branch the member works at (the API
   * refuses any other), and with no branch chosen it is saved at their
   * primary one. The picker used to list every clinic branch and, when unset,
   * show the clinic's first — so the screen could name a branch the timings
   * were never written to, and reception found no slots there.
   */
  const memberBranches = branches.filter((branch) =>
    memberBranchIds.includes(branch.id),
  );
  const scheduleBranches =
    memberBranches.length > 0 ? memberBranches : branches;
  const defaultScheduleBranchId =
    primaryBranchId || memberBranchIds[0] || scheduleBranches[0]?.id;
  const problems = validateWeek(week, slotMinutes);

  const setWeek = (next: Week) =>
    setValue("onboarding.weeklySchedule", next, { shouldDirty: true });
  const patchDay = (index: number, patch: Partial<Day>) =>
    setWeek(week.map((day, i) => (i === index ? { ...day, ...patch } : day)));

  const setSitting = (
    index: number,
    sittingIndex: number,
    patch: { startTime?: string; endTime?: string; type?: string },
  ) =>
    patchDay(index, {
      sessions: week[index].sessions.map((row, i) =>
        i === sittingIndex ? { ...row, ...patch } : row,
      ),
    });

  const toggleDay = (index: number, isWorking: boolean) => {
    const day = week[index];
    patchDay(index, {
      isWorking,
      sessions:
        isWorking && day.sessions.length === 0
          ? DEFAULT_SITTINGS.map(([from, to]) => newSitting(from, to))
          : day.sessions,
    });
  };

  const firstWorking = week.findIndex((day) => day.isWorking);
  const totalSlots = week.reduce(
    (sum, day) => sum + countDaySlots(day, slotMinutes),
    0,
  );
  const totalMinutes = week.reduce((sum, day) => {
    if (!day.isWorking) return sum;
    return (
      sum +
      day.sessions.reduce((inner, row) => {
        const start = toMinutes(row.startTime);
        const end = toMinutes(row.endTime);
        return start !== null && end !== null && end > start
          ? inner + end - start
          : inner;
      }, 0)
    );
  }, 0);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Branch" className="w-full sm:w-[220px]">
          <Controller
            control={control}
            name="onboarding.scheduleBranchId"
            render={({ field }) => (
              <Select
                value={field.value || defaultScheduleBranchId}
                onValueChange={field.onChange}
              >
                <SelectTrigger className={compactSelectTrigger}>
                  <SelectValue placeholder="Select branch" />
                </SelectTrigger>
                <SelectContent>
                  {scheduleBranches.map((branch) => (
                    <SelectItem key={branch.id} value={branch.id}>
                      {branch.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
        </Field>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11.5px] text-muted-foreground">
            Quick fill:
          </span>
          {SCHEDULE_PRESETS.map((preset) => (
            <Button
              key={preset.id}
              type="button"
              variant="outline"
              size="sm"
              className="h-7 rounded-full px-3 text-[11.5px]"
              onClick={() => setWeek(preset.build())}
            >
              {preset.label}
            </Button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-[9px] border border-border">
        <div
          className={cn(
            "hidden border-b border-border bg-muted/40 px-3 py-2 text-[10.5px] font-medium uppercase tracking-[0.08em] text-muted-foreground",
            COLUMNS,
          )}
        >
          <span>Day</span>
          <span>Morning</span>
          <span>Evening</span>
          <span>Break</span>
          <span>Repeats</span>
          <span className="text-right">
            {procedureOnly ? "Hours" : "Slots"}
          </span>
        </div>

        {week.map((day, index) => {
          const dayProblems = problems.filter((item) => item.day === day.day);
          const slots = countDaySlots(day, slotMinutes);
          const procHours = Math.round((procedureMinutes(day) / 60) * 10) / 10;
          return (
            <div
              key={day.day}
              className={cn(
                "border-t border-border px-3 py-2.5 first:border-t-0",
                !day.isWorking && "bg-muted/25",
                dayProblems.length > 0 && "bg-destructive/[0.04]",
              )}
            >
              <div className={cn("flex flex-col gap-2", COLUMNS)}>
                <div className="flex items-center gap-2.5">
                  <SmallSwitch
                    checked={day.isWorking}
                    onCheckedChange={(next) => toggleDay(index, next)}
                    label={`${day.day} working`}
                  />
                  <span
                    className={cn(
                      "text-[13px] font-medium",
                      !day.isWorking && "text-muted-foreground",
                    )}
                  >
                    {day.day}
                  </span>
                </div>

                {day.isWorking ? (
                  <>
                    <div>
                      <span className="mb-1 block text-[10.5px] text-muted-foreground md:hidden">
                        Morning
                      </span>
                      <RangeCell
                        label="Morning sitting"
                        range={day.sessions[0]}
                        footer={
                          procedureOnly ? null : (
                            <SittingTypeSwitch
                              label={`${day.day} morning is for`}
                              value={day.sessions[0]?.type ?? "OPD"}
                              onChange={(type) =>
                                setSitting(index, 0, { type })
                              }
                            />
                          )
                        }
                        onChange={(patch) => setSitting(index, 0, patch)}
                        onRemove={() =>
                          patchDay(index, { sessions: day.sessions.slice(1) })
                        }
                        onAdd={() =>
                          patchDay(index, {
                            sessions: [
                              newSitting(...DEFAULT_SITTINGS[0]),
                              ...day.sessions,
                            ],
                          })
                        }
                        addLabel="Add morning"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-[10.5px] text-muted-foreground md:hidden">
                        Evening
                      </span>
                      <RangeCell
                        label="Evening sitting"
                        range={day.sessions[1]}
                        footer={
                          procedureOnly ? null : (
                            <SittingTypeSwitch
                              label={`${day.day} evening is for`}
                              value={day.sessions[1]?.type ?? "OPD"}
                              onChange={(type) =>
                                setSitting(index, 1, { type })
                              }
                            />
                          )
                        }
                        onChange={(patch) => setSitting(index, 1, patch)}
                        onRemove={() =>
                          patchDay(index, {
                            sessions: day.sessions.slice(0, 1),
                          })
                        }
                        onAdd={() =>
                          patchDay(index, {
                            sessions: [
                              ...day.sessions.slice(0, 1),
                              newSitting(...DEFAULT_SITTINGS[1]),
                            ],
                          })
                        }
                        addLabel="Add evening"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-[10.5px] text-muted-foreground md:hidden">
                        Break
                      </span>
                      <RangeCell
                        label="Break"
                        range={day.breaks[0]}
                        onChange={(patch) =>
                          patchDay(index, {
                            breaks: day.breaks.map((row, i) =>
                              i === 0 ? { ...row, ...patch } : row,
                            ),
                          })
                        }
                        onRemove={() =>
                          patchDay(index, { breaks: day.breaks.slice(1) })
                        }
                        onAdd={() =>
                          patchDay(index, { breaks: [newLunchBreak()] })
                        }
                        addLabel="Add lunch break"
                      />
                    </div>
                    <div>
                      <span className="mb-1 block text-[10.5px] text-muted-foreground md:hidden">
                        Repeats
                      </span>
                      <Select
                        value={day.frequency || "every_week"}
                        onValueChange={(frequency) =>
                          patchDay(index, { frequency })
                        }
                      >
                        <SelectTrigger
                          aria-label={`${day.day} repeats`}
                          className="h-8 w-full rounded-md border-border bg-background px-2 text-[12px]"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent hideSearch>
                          {SESSION_FREQUENCY_OPTIONS.map((option) => (
                            <SelectItem key={option.value} value={option.value}>
                              {option.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <span
                      className={cn(
                        "text-[12.5px] tabular-nums md:text-right",
                        dayProblems.length > 0
                          ? "text-destructive"
                          : "text-foreground",
                      )}
                    >
                      {procedureOnly ? (
                        `${procHours} h`
                      ) : (
                        <>
                          {slots} slots
                          {procHours > 0 ? (
                            <span className="block text-[10.5px] text-muted-foreground">
                              + {procHours} h proc
                            </span>
                          ) : null}
                        </>
                      )}
                    </span>
                  </>
                ) : (
                  <span className="text-[12.5px] text-muted-foreground md:col-span-5">
                    Day off — not bookable
                  </span>
                )}
              </div>
              {dayProblems.length > 0 ? (
                <p className="mt-1.5 text-[11.5px] text-destructive md:pl-[126px]">
                  {dayProblems.map((item) => item.message).join(" ")}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-8 text-[12px]"
          disabled={firstWorking === -1}
          onClick={() => setWeek(copyDayToWorkingDays(week, firstWorking))}
        >
          <Copy className="mr-1.5 size-3.5" />
          Copy {firstWorking === -1 ? "first day" : week[firstWorking].day} to
          all working days
        </Button>
        <p className="text-[12px] text-muted-foreground">
          Week total:{" "}
          {procedureOnly ? null : (
            <>
              <strong className="text-foreground">{totalSlots} slots</strong>{" "}
              ·{" "}
            </>
          )}
          {Math.round((totalMinutes / 60) * 10) / 10} h
          {procedureOnly
            ? " for procedures"
            : ` · a slot every ${slotMinutes} min`}
        </p>
      </div>
      <p className="text-[11px] leading-[1.5] text-muted-foreground">
        {procedureOnly
          ? "Saving makes these timings this therapist's procedure schedule at this branch: procedures can be booked only when the room is open and the therapist is working, not during a break or on leave."
          : "Saving makes these timings the schedule at this branch. Consultation sittings give reception and online booking their consultation slots; procedure sittings are when procedures can be booked; Both opens the sitting for either. No slots are offered during a break, and a day set to repeat on certain weeks is bookable only in those weeks."}
      </p>
    </div>
  );
}
