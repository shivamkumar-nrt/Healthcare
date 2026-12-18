import { resolveServiceColor } from "@/components/tenant/features/services/service-catalogue.helpers";

/**
 * Pure rules behind the procedure calendar's booking popup, kept apart from the
 * component so they can be tested without a dialog, a tenant and a booking.
 */

/** The price facts a scheduled case carries for the popup's chips. */
export type SittingPriceSource = {
  procedureId?: string | null;
  procedureName: string;
  /** The catalogue price — what the appointment popup's chip shows. */
  procedureBaseCost?: number | null;
  procedureCalendarColor?: string | null;
  /** The sitting's own fee; used only when the catalogue price is missing. */
  totalCost?: number | null;
  /**
   * A sitting taken from a package the patient already bought: the procedure
   * is not charged again, so it is listed at nothing rather than at the
   * catalogue price the package replaced.
   */
  includedInPackage?: boolean;
  additionalServices?: ReadonlyArray<{
    name: string;
    procedureCatalogId?: string | null;
    quantity?: number | null;
    unitPrice?: number | null;
    amount?: number | null;
  }> | null;
};

export type SittingPriceLine = {
  key: string;
  name: string;
  quantity: number;
  amount: number;
  color: string;
  /** Screen-reader word, since colour alone does not say what a chip is. */
  kind: "Procedure" | "Other service";
};

/**
 * The sitting as the appointment popup lists it: the procedure at its
 * catalogue price, then each billed extra, then a total of them all.
 */
export function buildSittingPriceLines(source: SittingPriceSource): {
  lines: SittingPriceLine[];
  total: number;
} {
  const basePrice = source.includedInPackage
    ? 0
    : Number(source.procedureBaseCost ?? 0) ||
      Number(source.totalCost ?? 0) ||
      0;
  const lines: SittingPriceLine[] = [
    {
      key: "procedure",
      name: source.includedInPackage
        ? `${source.procedureName} (in package)`
        : source.procedureName,

      quantity: 1,
      amount: basePrice,
      color: resolveServiceColor(
        source.procedureCalendarColor,
        source.procedureId || source.procedureName,
      ),
      kind: "Procedure",
    },
  ];

  (source.additionalServices ?? []).forEach((extra, index) => {
    const name = extra.name?.trim();
    if (!name) return;
    lines.push({
      key: `extra-${index}`,
      name,
      quantity: Number(extra.quantity ?? 1) || 1,
      amount: Number(extra.amount ?? 0) || 0,
      color: resolveServiceColor(null, extra.procedureCatalogId || name),
      kind: extra.procedureCatalogId ? "Procedure" : "Other service",
    });
  });

  return {
    lines,
    total: lines.reduce((sum, line) => sum + line.amount, 0),
  };
}

/** ₹ in the Indian grouping the rest of the app prints. */
export function formatRupees(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString("en-IN")}`;
}

/** Statuses after which a sitting can no longer be moved. */
const LOCKED_STATUSES = new Set([
  "Engaged",
  "Checked Out",
  "Cancelled",
  "Not Available",
]);

export function isSittingTimeLocked(status: string): boolean {
  return LOCKED_STATUSES.has(status);
}

type MoveFields = {
  scheduledDate: string;
  scheduledTime: string;
  roomId: string;
  doctorId: string;
};

/** Whether the draft asks the room or the therapist for a different slot. */
export function isSittingMove(draft: MoveFields, saved: MoveFields): boolean {
  return (
    draft.scheduledDate !== saved.scheduledDate ||
    draft.scheduledTime !== saved.scheduledTime ||
    draft.roomId !== saved.roomId ||
    draft.doctorId !== saved.doctorId
  );
}

/**
 * Whether the chosen start can be saved, as far as the popup can tell.
 *
 * A booking left where it is is always fine. A move must land on one of its
 * person's free times (02-11-2026: sittings are booked against people, not
 * rooms); `null` means they are still loading. With nobody to ask, the
 * server's own check decides.
 */
export function isSittingSlotSelectable(input: {
  isMove: boolean;
  staffId: string;
  time: string;
  freeTimes: readonly string[] | null;
}): boolean {
  if (!input.isMove || !input.staffId) return true;
  return Boolean(input.time && input.freeTimes?.includes(input.time));
}

/** The note under the row when the chosen time cannot be saved. */
export function describeSlotProblem(
  freeTimes: readonly string[] | null,
): string {
  if (freeTimes === null) return "Checking the free times...";
  if (freeTimes.length === 0) {
    return "There is no free time on this date. Pick another date or therapist.";
  }
  return "That time is not free. Choose one of the listed times.";
}

/** Field-by-field equality, so Save stays off until something changes. */
export function isDraftDirty<T extends Record<string, unknown>>(
  draft: T,
  saved: T,
): boolean {
  return JSON.stringify(draft) !== JSON.stringify(saved);
}

/** One billed extra on a sitting, as the popup edits it. */
export type SittingServiceLine = {
  procedureCatalogId: string | null;
  name: string;
  quantity: number;
  unitPrice: number;
};

/**
 * A sitting's services can be changed from the popup only while it is still
 * Scheduled; once it is under way or done, what was billed is history. The
 * server refuses the same.
 */
export function canEditSittingServices(status: string): boolean {
  return status === "Scheduled";
}

/** Adds a service picked in the Services drawer, at its listed price. */
export function addSittingService(
  lines: readonly SittingServiceLine[],
  option: { kind: string; id: string; name: string; price: number },
): SittingServiceLine[] {
  return [
    ...lines,
    {
      procedureCatalogId: option.kind === "procedure" ? option.id : null,
      name: option.name,
      quantity: 1,
      unitPrice: Number(option.price) || 0,
    },
  ];
}

export function removeSittingService(
  lines: readonly SittingServiceLine[],
  index: number,
): SittingServiceLine[] {
  return lines.filter((_, position) => position !== index);
}

/**
 * The lines as the API takes them: a catalogue line by its id (the server
 * names it), anything else by the name typed or picked.
 */
export function toSittingServiceInput(lines: readonly SittingServiceLine[]) {
  return lines.map((line) =>
    line.procedureCatalogId
      ? {
          procedureCatalogId: line.procedureCatalogId,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
        }
      : { name: line.name, quantity: line.quantity, unitPrice: line.unitPrice },
  );
}
