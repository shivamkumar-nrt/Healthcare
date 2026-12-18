import { COUNTER_SEARCH_DEBOUNCE_MS } from "./pharmacy-counter-search";

/**
 * What the software costs the counter, in seconds, for one bill (§14.4).
 *
 * The brief's acceptance criterion is that a four-item prescription is billed
 * in under a minute. That has two halves and only one of them is ours: how
 * fast the pharmacist moves, and how many interactions the software makes them
 * perform. This measures the second.
 *
 * It is a model, not a stopwatch, and it says so — a real UAT run with a real
 * pharmacist is still the acceptance. What a model buys is a *regression
 * guard*: the day somebody adds a confirmation dialog to the dispense path,
 * this fails, and it fails in CI rather than in a queue.
 *
 * The per-action costs below are ordinary observed keyboard and pointer
 * timings, deliberately on the pessimistic side. If the model is wrong it
 * should be wrong in the direction that fails the build.
 */

/** Seconds each kind of interaction costs a competent operator. */
export const INTERACTION_COST_SECONDS = {
  /** One keystroke in a field the operator is already focused on. */
  keystroke: 0.25,
  /** Moving hand to mouse, finding a target, clicking it. */
  pointerClick: 1.2,
  /** A keyboard shortcut — no hand movement, one chord. */
  shortcut: 0.4,
  /** A barcode scan. The gun does the typing. */
  scan: 1.0,
  /** Reading a line to confirm it is the right item. */
  visualCheck: 0.8,
  /** Waiting for the debounced search to return. */
  searchWait: COUNTER_SEARCH_DEBOUNCE_MS / 1000,
  /** Server round trip on checkout, on an ordinary clinic connection. */
  checkoutRoundTrip: 1.5,
} as const;

export type InteractionKind = keyof typeof INTERACTION_COST_SECONDS;

export interface InteractionStep {
  kind: InteractionKind;
  /** How many times this step happens. */
  count: number;
  /** What it is, so a failing budget names the step that grew. */
  label: string;
}

export const COUNTER_BILL_BUDGET_SECONDS = 60;

/**
 * The interactions a prescription-linked sale actually requires today.
 *
 * Written as data rather than prose so the test can point at the line that
 * broke the budget. Each entry mirrors a real step in `PharmacyPOS`:
 *
 *  - The prescription tab fills the cart in one action — that is the whole
 *    reason the EMR queue exists, and it is why this fits at all.
 *  - Batches are FEFO-resolved server-side, so no per-line batch pick.
 *  - Payment defaults from settings, so the common case is one confirm.
 */
export function prescriptionSaleSteps(itemCount: number): InteractionStep[] {
  return [
    { kind: "pointerClick", count: 1, label: "Open the prescription queue tab" },
    { kind: "visualCheck", count: 1, label: "Confirm it is the right patient" },
    {
      kind: "pointerClick",
      count: 1,
      label: "Fill the cart from the prescription",
    },
    {
      kind: "visualCheck",
      count: itemCount,
      label: "Check each line against the sheet",
    },
    { kind: "shortcut", count: 1, label: "Jump to the paid amount" },
    { kind: "keystroke", count: 4, label: "Type the amount tendered" },
    { kind: "shortcut", count: 1, label: "Complete the sale" },
    {
      kind: "checkoutRoundTrip",
      count: 1,
      label: "Server prices, allocates batches and issues the invoice",
    },
  ];
}

/**
 * The same bill with no prescription behind it — a walk-in asking for four
 * named items.
 *
 * The slower path, and the one worth guarding: each item has to be found.
 * Scanning is assumed where a barcode exists, because that is what a counter
 * with a gun on the desk actually does.
 */
export function walkInSaleSteps(itemCount: number): InteractionStep[] {
  return [
    { kind: "scan", count: itemCount, label: "Scan each pack" },
    {
      kind: "visualCheck",
      count: itemCount,
      label: "Check each line as it lands",
    },
    { kind: "shortcut", count: 1, label: "Jump to the paid amount" },
    { kind: "keystroke", count: 4, label: "Type the amount tendered" },
    { kind: "shortcut", count: 1, label: "Complete the sale" },
    {
      kind: "checkoutRoundTrip",
      count: 1,
      label: "Server prices, allocates batches and issues the invoice",
    },
  ];
}

/**
 * The slowest realistic path: nothing scans, everything is typed.
 *
 * Worth measuring because it is the one that breaks first — and because it is
 * what happens on the day the scanner's battery dies.
 */
export function typedSearchSaleSteps(itemCount: number): InteractionStep[] {
  return [
    {
      kind: "keystroke",
      count: itemCount * 4,
      label: "Type four characters per item",
    },
    { kind: "searchWait", count: itemCount, label: "Wait for each search" },
    { kind: "pointerClick", count: itemCount, label: "Pick each result" },
    {
      kind: "visualCheck",
      count: itemCount,
      label: "Check each line as it lands",
    },
    { kind: "shortcut", count: 1, label: "Jump to the paid amount" },
    { kind: "keystroke", count: 4, label: "Type the amount tendered" },
    { kind: "shortcut", count: 1, label: "Complete the sale" },
    {
      kind: "checkoutRoundTrip",
      count: 1,
      label: "Server prices, allocates batches and issues the invoice",
    },
  ];
}

export interface TimingEstimate {
  totalSeconds: number;
  withinBudget: boolean;
  budgetSeconds: number;
  /** Every step with its own cost, heaviest first. */
  breakdown: Array<{ label: string; seconds: number }>;
}

/** Add the model up, and say which step cost the most. */
export function estimateBillSeconds(
  steps: readonly InteractionStep[],
  budgetSeconds: number = COUNTER_BILL_BUDGET_SECONDS,
): TimingEstimate {
  const breakdown = steps
    .map((step) => ({
      label: step.label,
      seconds:
        Math.round(
          INTERACTION_COST_SECONDS[step.kind] * Math.max(0, step.count) * 100,
        ) / 100,
    }))
    .sort((a, b) => b.seconds - a.seconds);

  const totalSeconds =
    Math.round(breakdown.reduce((sum, row) => sum + row.seconds, 0) * 100) /
    100;

  return {
    totalSeconds,
    withinBudget: totalSeconds <= budgetSeconds,
    budgetSeconds,
    breakdown,
  };
}
