"use client";

import {
  useCallback,
  useEffect,
  useState,
  type KeyboardEvent,
} from "react";

/**
 * Keyboard support for search fields that show a list of matches under them.
 *
 * Each of these fields was mouse-only when it was reported: ↓/↑ did not move
 * through the results, Enter did not choose one, and Escape did not close the
 * list. Used by the Procedure Record plan step's catalogue and package pickers,
 * the Appointment Booking patient search, and the Add service sheet.
 *
 * This follows the ARIA combobox pattern: focus stays in the text field and the
 * highlighted option is announced through `aria-activedescendant`, so typing
 * and choosing never fight over focus.
 */

export type PickerKeyAction =
  | { type: "open" }
  | { type: "move"; index: number }
  | { type: "pick"; index: number }
  | { type: "close"; preventDefault: boolean }
  | { type: "none" };

/**
 * What a key does, given the list's state. Pure, so it can be tested without a
 * browser.
 *
 * Enter with nothing highlighted is deliberately left alone: both fields accept
 * free text ("It will be advised as typed"), so Enter must not quietly swap
 * what the desk typed for the first match.
 */
export function resolvePickerKey(
  key: string,
  state: { open: boolean; activeIndex: number; optionCount: number },
): PickerKeyAction {
  const { open, activeIndex, optionCount } = state;
  const hasOptions = optionCount > 0;

  switch (key) {
    case "ArrowDown":
      if (!open) return { type: "open" };
      if (!hasOptions) return { type: "none" };
      return {
        type: "move",
        index: activeIndex < 0 || activeIndex >= optionCount - 1 ? 0 : activeIndex + 1,
      };
    case "ArrowUp":
      if (!open || !hasOptions) return { type: "none" };
      return {
        type: "move",
        index: activeIndex <= 0 ? optionCount - 1 : activeIndex - 1,
      };
    case "Enter":
      if (open && activeIndex >= 0 && activeIndex < optionCount) {
        return { type: "pick", index: activeIndex };
      }
      return { type: "none" };
    case "Escape":
      return open ? { type: "close", preventDefault: true } : { type: "none" };
    case "Tab":
      // Closing without preventing default lets focus move on as usual.
      return open ? { type: "close", preventDefault: false } : { type: "none" };
    default:
      return { type: "none" };
  }
}

interface UsePickerKeyboardOptions<T> {
  open: boolean;
  /** Not needed by an `inline` list, which is never opened or closed. */
  setOpen?: (open: boolean) => void;
  /** The options currently shown; identity changes reset the highlight. */
  options: readonly T[];
  /** False while a search is in flight and the list shows "Searching…". */
  selectable: boolean;
  onPick: (option: T) => void;
  listboxId: string;
  /**
   * The list is part of the page rather than a dropdown under the field — the
   * Add service sheet shows its matches all the time. There is nothing to close,
   * so Escape and Tab are left entirely to the host: Escape closes the sheet, as
   * it did before, and Tab moves on.
   */
  inline?: boolean;
}

export function usePickerKeyboard<T>({
  open,
  setOpen,
  options,
  selectable,
  onPick,
  listboxId,
  inline = false,
}: UsePickerKeyboardOptions<T>) {
  // The highlight is remembered together with the list it belongs to, so a new
  // search result — or closing the list — drops it without a reset effect.
  const [highlight, setHighlight] = useState<{ index: number; options: readonly T[] }>({
    index: -1,
    options,
  });
  const optionCount = selectable ? options.length : 0;
  const activeIndex =
    open && highlight.options === options && highlight.index < optionCount
      ? highlight.index
      : -1;

  const setActiveIndex = useCallback(
    (index: number) => setHighlight({ index, options }),
    [options],
  );

  const optionId = useCallback(
    (index: number) => `${listboxId}-option-${index}`,
    [listboxId],
  );

  /*
   * While the list is open, Escape belongs to the list — before any dialog.
   *
   * Radix dialogs listen for Escape on `document` in the capture phase, ahead of
   * the field's own handler. Some hosts refuse Escape (the Procedure Record
   * dialogs), but the Appointment Booking wizard is opened from OPD and from the
   * appointment calendar in dialogs that honour it — there, an Escape meant to
   * dismiss the patient list closed the whole booking form and lost everything
   * entered. `window` capture runs before `document` capture, so the list gets
   * it first. Only while the list is open, and only from this field (matched by
   * the `aria-controls` it carries), so Escape still closes the dialog otherwise.
   */
  useEffect(() => {
    if (!open || inline || !setOpen) return;
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target as Element | null;
      if (target?.getAttribute?.("aria-controls") !== listboxId) return;
      event.stopPropagation();
      event.preventDefault();
      setOpen(false);
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [open, inline, setOpen, listboxId]);

  // Arrowing past the visible edge of the list scrolls it along.
  useEffect(() => {
    if (activeIndex < 0) return;
    document
      .getElementById(optionId(activeIndex))
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, optionId]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const action = resolvePickerKey(event.key, { open, activeIndex, optionCount });
    switch (action.type) {
      case "open":
        if (inline) return;
        event.preventDefault();
        setOpen?.(true);
        return;
      case "move":
        event.preventDefault();
        setActiveIndex(action.index);
        return;
      case "pick": {
        event.preventDefault();
        const option = options[action.index];
        if (option !== undefined) onPick(option);
        return;
      }
      case "close":
        if (inline) return;
        if (action.preventDefault) event.preventDefault();
        setOpen?.(false);
        return;
      default:
        return;
    }
  };

  return {
    activeIndex,
    setActiveIndex,
    optionId,
    onKeyDown,
    /** Spread onto the text field. */
    comboboxProps: {
      role: "combobox" as const,
      "aria-autocomplete": "list" as const,
      "aria-expanded": open,
      "aria-controls": listboxId,
      "aria-activedescendant": activeIndex >= 0 ? optionId(activeIndex) : undefined,
    },
  };
}
