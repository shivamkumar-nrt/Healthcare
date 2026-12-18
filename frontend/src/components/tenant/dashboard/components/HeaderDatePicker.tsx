"use client";

import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/components/ui/utils";

export function formatHeaderDateKey(date: Date) {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function formatHeaderDateLabel(date: Date) {
  return date.toLocaleDateString("en-IN", {
    weekday: "short",
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
}

/**
 * How much room the control is given.
 *
 * `compact` is the original, and stays exactly as it was: it sits in a page
 * header beside a title on the consultation screens, where it is one control
 * among many and should not shout.
 *
 * `prominent` is for the calendars, where choosing the day *is* the screen's
 * main control rather than a filter on it. Everything grows a step — taller
 * buttons, larger text, a bordered box around each part — and the date itself
 * becomes a filled chip, so the eye lands on which day is open before anything
 * else in the row.
 */
export type HeaderDatePickerSize = "compact" | "prominent";

interface HeaderDatePickerProps {
  date: Date;
  onChange: (date: Date) => void;
  navigationStepDays?: number;
  size?: HeaderDatePickerSize;
  /**
   * Jumps forward in whole weeks, offered from a menu beside the date.
   *
   * Follow-ups are booked at fixed intervals — two weeks, six weeks — and
   * stepping there an arrow at a time, or hunting for the date in a month grid,
   * is the slow way round. Omitted, no menu is drawn.
   */
  quickJumpWeeks?: number[];
}

export function HeaderDatePicker({
  date,
  onChange,
  navigationStepDays = 1,
  size = "compact",
  quickJumpWeeks,
}: HeaderDatePickerProps) {
  const isProminent = size === "prominent";

  const navigateDate = (delta: number) => {
    const next = new Date(date);
    next.setDate(next.getDate() + delta * navigationStepDays);
    onChange(next);
  };

  const jumpWeeks = (weeks: number) => {
    const next = new Date(date);
    next.setDate(next.getDate() + weeks * 7);
    onChange(next);
  };

  const stepIcon = isProminent ? "w-4 h-4" : "w-3.5 h-3.5";
  const stepUnit =
    navigationStepDays === 7
      ? "week"
      : navigationStepDays === 1
        ? "day"
        : `${navigationStepDays} days`;

  return (
    <div
      className={cn(
        "flex shrink-0 items-center",
        isProminent ? "gap-1.5" : "gap-1 md:gap-2",
      )}
    >
      <Button
        variant={isProminent ? "outline" : "ghost"}
        size="sm"
        className={
          isProminent
            ? "h-8 px-3 text-[0.8125rem] text-gray-700 dark:text-zinc-200"
            : "h-6 px-1.5 md:px-2 text-[0.6875rem] text-gray-600 dark:text-zinc-400"
        }
        onClick={() => onChange(new Date())}
      >
        Today
      </Button>
      <div className={cn("flex items-center", isProminent ? "gap-1.5" : "gap-0")}>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={isProminent ? "outline" : "ghost"}
              size="icon"
              aria-label={`Previous ${stepUnit}`}
              className={
                isProminent
                  ? "h-8 w-8 text-gray-600 dark:text-zinc-300"
                  : "h-6 w-6 text-gray-500 dark:text-zinc-400"
              }
              onClick={() => navigateDate(-1)}
            >
              <ChevronLeft className={stepIcon} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Previous {stepUnit}</TooltipContent>
        </Tooltip>
        <Popover>
          <PopoverTrigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className={
                isProminent
                  ? // Filled rather than plain, so the day on screen is the
                    // first thing read in the row. Brand tint rather than the
                    // reference's yellow: amber already means "clinic closed"
                    // on this grid, and a permanently amber date would read as
                    // a warning about the day rather than a label for it.
                    "h-8 min-w-[150px] md:min-w-[176px] px-3 text-center text-[0.8125rem] rounded-md border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/10 text-gray-900 hover:bg-[var(--brand-primary)]/15 dark:text-white"
                  : "h-6 min-w-[120px] md:min-w-[140px] px-2 text-[0.6875rem] text-gray-900 dark:text-white text-center"
              }
              style={{ fontWeight: isProminent ? 600 : 500 }}
            >
              {isProminent ? (
                <CalendarDays className="mr-1 h-3.5 w-3.5 opacity-70" />
              ) : null}
              {formatHeaderDateLabel(date)}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-auto p-0">
            <Calendar
              mode="single"
              selected={date}
              onSelect={(nextDate) => {
                if (nextDate) {
                  onChange(nextDate);
                }
              }}
              initialFocus
            />
          </PopoverContent>
        </Popover>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant={isProminent ? "outline" : "ghost"}
              size="icon"
              aria-label={`Next ${stepUnit}`}
              className={
                isProminent
                  ? "h-8 w-8 text-gray-600 dark:text-zinc-300"
                  : "h-6 w-6 text-gray-500 dark:text-zinc-400"
              }
              onClick={() => navigateDate(1)}
            >
              <ChevronRight className={stepIcon} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">Next {stepUnit}</TooltipContent>
        </Tooltip>
        {quickJumpWeeks && quickJumpWeeks.length > 0 ? (
          <DropdownMenu>
            <Tooltip>
              <TooltipTrigger asChild>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant={isProminent ? "outline" : "ghost"}
                    size="icon"
                    aria-label="Jump forward by weeks"
                    className={
                      isProminent
                        ? "h-8 w-8 text-gray-600 dark:text-zinc-300"
                        : "h-6 w-6 text-gray-500 dark:text-zinc-400"
                    }
                  >
                    <ChevronDown className={stepIcon} />
                  </Button>
                </DropdownMenuTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">Jump forward by weeks</TooltipContent>
            </Tooltip>
            <DropdownMenuContent align="start" className="min-w-[8rem]">
              {quickJumpWeeks.map((weeks) => (
                <DropdownMenuItem
                  key={weeks}
                  onSelect={() => jumpWeeks(weeks)}
                  className="text-[0.8125rem]"
                >
                  +{weeks} week{weeks === 1 ? "" : "s"}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
    </div>
  );
}
