"use client";

/**
 * "Select visible …": the dialog behind the calendar grid's corner control.
 *
 * Lifted verbatim out of the OPD appointments calendar's "Select visible
 * doctors", which is the reference design, so the procedure calendar's "Select
 * visible staff" is the same dialog rather than a lookalike that drifts. Each
 * calendar keeps what is its own: who its columns are, what its default view
 * is, and where the choice is remembered. This only takes the list and hands
 * back the ids that were ticked.
 *
 * The form lives inside the dialog content, which unmounts when the dialog
 * closes, so every opening starts from the columns on screen with an empty
 * search — and a live refresh landing while it is open does not throw away the
 * ticks in progress.
 */

import * as React from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import type { LucideIcon } from "lucide-react";
import { Controller, useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { keepAvailableLaneIds } from "./calendar-visible-lanes.helpers";

/** One person (one column) the dialog offers. */
export interface CalendarVisibleLaneOption {
  id: string;
  name: string;
  /** The line under the name: department and specialisation, or a role. */
  detail: string;
  /** What the search box matches, which may be more than the two lines show. */
  searchText: string;
  /** The dot beside the name, the column's own colour. */
  color: string;
  /** Bookings in view for this person: the pill at the end of the row. */
  count: number;
}

interface CalendarVisibleLanesFormProps {
  searchPlaceholder: string;
  /** Plural, as in "3 of 5 doctors selected". */
  noun: string;
  /** The error under the list when Apply is pressed with nothing ticked. */
  minSelectionMessage: string;
  emptyIcon: LucideIcon;
  emptyTitle: string;
  emptyHint: string;
  options: CalendarVisibleLaneOption[];
  /** The columns on screen now: what the dialog opens with ticked. */
  visibleIds: string[];
  /** What "Default view" ticks. */
  defaultIds: string[];
  /**
   * "N currently visible" beside the tally, or null where the columns are not
   * people at all (the week, whose columns are days).
   */
  currentlyVisibleCount: number | null;
  onApply: (ids: string[]) => void;
  onCancel: () => void;
}

export interface CalendarVisibleLanesDialogProps
  extends Omit<CalendarVisibleLanesFormProps, "onCancel"> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
}

export function CalendarVisibleLanesDialog({
  open,
  onOpenChange,
  title,
  description,
  onApply,
  ...formProps
}: CalendarVisibleLanesDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <VisibleLanesForm
          {...formProps}
          onApply={(ids) => {
            onApply(ids);
            onOpenChange(false);
          }}
          onCancel={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

type VisibleLanesFormValues = { laneIds: string[] };

function VisibleLanesForm({
  options,
  visibleIds,
  defaultIds,
  currentlyVisibleCount,
  searchPlaceholder,
  noun,
  minSelectionMessage,
  emptyIcon: EmptyIcon,
  emptyTitle,
  emptyHint,
  onApply,
  onCancel,
}: CalendarVisibleLanesFormProps) {
  const schema = React.useMemo(
    () =>
      z.object({
        laneIds: z.array(z.string()).min(1, minSelectionMessage),
      }),
    [minSelectionMessage],
  );
  const form = useForm<VisibleLanesFormValues>({
    resolver: zodResolver(schema),
    defaultValues: { laneIds: visibleIds },
  });
  const [searchQuery, setSearchQuery] = React.useState("");

  const optionIds = React.useMemo(
    () => options.map((option) => option.id),
    [options],
  );

  const filteredOptions = React.useMemo(() => {
    const normalizedQuery = searchQuery.trim().toLowerCase();
    if (!normalizedQuery) {
      return options;
    }
    return options.filter((option) =>
      option.searchText.toLowerCase().includes(normalizedQuery),
    );
  }, [options, searchQuery]);

  const watchedIds = useWatch({ control: form.control, name: "laneIds" });
  const selectedIds = React.useMemo(() => watchedIds ?? [], [watchedIds]);
  const selectedIdSet = React.useMemo(() => new Set(selectedIds), [selectedIds]);

  const setSelectedIds = React.useCallback(
    (ids: string[]) => {
      form.setValue("laneIds", keepAvailableLaneIds(optionIds, ids), {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    },
    [form, optionIds],
  );

  const toggle = React.useCallback(
    (id: string, checked: boolean) => {
      const current = form.getValues("laneIds") ?? [];
      setSelectedIds(
        checked ? [...current, id] : current.filter((value) => value !== id),
      );
    },
    [form, setSelectedIds],
  );

  return (
    <Form {...form}>
      <form
        onSubmit={form.handleSubmit((values) =>
          onApply(keepAvailableLaneIds(optionIds, values.laneIds)),
        )}
        className="space-y-4"
      >
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder={searchPlaceholder}
            className="h-9 flex-1 border-gray-200 dark:border-zinc-800"
          />
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 border-gray-200 dark:border-zinc-800"
              onClick={() => setSelectedIds(optionIds)}
              disabled={options.length === 0}
            >
              Select all
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-9 border-gray-200 dark:border-zinc-800"
              onClick={() => setSelectedIds(defaultIds)}
              disabled={options.length === 0}
            >
              Default view
            </Button>
          </div>
        </div>

        <div className="flex items-center justify-between text-[0.6875rem] text-gray-500 dark:text-zinc-400">
          <span>
            {selectedIds.length} of {options.length} {noun} selected
          </span>
          {currentlyVisibleCount !== null ? (
            <span>{currentlyVisibleCount} currently visible</span>
          ) : null}
        </div>

        <Controller
          control={form.control}
          name="laneIds"
          render={({ fieldState }) => (
            <div className="space-y-2">
              <ScrollArea className="h-[320px] rounded-lg border border-gray-200 dark:border-zinc-800">
                <div className="divide-y divide-gray-100 dark:divide-zinc-800">
                  {filteredOptions.length === 0 ? (
                    <div className="px-4 py-10 text-center">
                      <EmptyIcon className="w-5 h-5 text-gray-300 dark:text-zinc-700 mx-auto mb-2" />
                      <p className="text-sm text-gray-600 dark:text-zinc-300">
                        {emptyTitle}
                      </p>
                      <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1">
                        {emptyHint}
                      </p>
                    </div>
                  ) : (
                    filteredOptions.map((option) => (
                      <label
                        key={option.id}
                        className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-gray-50 dark:hover:bg-zinc-900/60"
                      >
                        <Checkbox
                          checked={selectedIdSet.has(option.id)}
                          onCheckedChange={(checked) =>
                            toggle(option.id, Boolean(checked))
                          }
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-block w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: option.color }}
                            />
                            <p className="truncate text-sm text-gray-900 dark:text-white">
                              {option.name}
                            </p>
                          </div>
                          <p className="truncate text-xs text-gray-500 dark:text-zinc-400 mt-1">
                            {option.detail}
                          </p>
                        </div>
                        <span className="text-[0.6875rem] px-2 py-1 rounded-full bg-gray-100 text-gray-600 dark:bg-zinc-900 dark:text-zinc-300">
                          {option.count}
                        </span>
                      </label>
                    ))
                  )}
                </div>
              </ScrollArea>
              {fieldState.error ? (
                <p className="text-xs text-red-500">
                  {fieldState.error.message}
                </p>
              ) : null}
            </div>
          )}
        />

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="border-gray-200 dark:border-zinc-800"
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={options.length === 0}>
            Apply
          </Button>
        </DialogFooter>
      </form>
    </Form>
  );
}
