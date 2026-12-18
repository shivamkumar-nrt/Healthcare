"use client";
import { useEffect, useRef } from "react";
import { emptyScanState, feedScanner } from "./pharmacy-counter-keys";

/**
 * Wire a hardware scanner to any screen that has a list of things to find
 * (§14.3, §3).
 *
 * The POS already had scanner support and the two screens that most need it
 * did not: goods receipt, where a delivery of forty cartons is checked in by
 * hand, and stock take, where somebody walks a shelf typing batch numbers into
 * a phone. Both are the exact situation a scanner exists for, and both were
 * keyboard-only.
 *
 * The detection is the existing `feedScanner` burst model rather than a second
 * one: a scanner types faster than a person can, so a run of characters
 * arriving inside 35ms of each other and ending in Enter is a scan. Reusing it
 * means these screens behave identically to the counter — a pharmacist who has
 * learned one has learned all three.
 *
 * Listens at the document, not at an input, because the whole point is that
 * the operator does not have to click into a field first. They have a carton
 * in one hand and a gun in the other.
 */
export function useBarcodeScanner(
  onScan: (code: string) => void,
  options: { enabled?: boolean } = {},
): void {
  const enabled = options.enabled ?? true;
  // Kept in a ref so the listener stays registered across renders. Naming the
  // callback as a dependency would re-attach a document listener on every
  // keystroke, which on a scan is fifteen re-attachments in a fifth of a
  // second.
  const handlerRef = useRef(onScan);
  // Updated in an effect rather than during render: a ref written while
  // rendering is a value React has no way to know changed.
  useEffect(() => {
    handlerRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    if (!enabled || typeof document === "undefined") {
      return;
    }

    let state = emptyScanState();

    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      // A scan into a text field the operator is deliberately typing in is
      // their typing, not a scan. Except a search box — that is precisely
      // where a scan is meant to land.
      const isFreeText =
        (tag === "input" &&
          (target as HTMLInputElement).type !== "search" &&
          !target?.dataset?.scannable) ||
        tag === "textarea";
      if (isFreeText) {
        state = emptyScanState();
        return;
      }

      const result = feedScanner(state, event, Date.now());
      state = result.state;

      if (result.scanned) {
        // Stop the Enter that ends a scan from submitting whatever form the
        // operator happens to be standing in.
        event.preventDefault();
        handlerRef.current(result.scanned);
      }
    };

    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [enabled]);
}
