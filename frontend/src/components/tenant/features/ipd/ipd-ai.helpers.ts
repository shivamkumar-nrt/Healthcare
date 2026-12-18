import type { AiMedicineLine } from "../../../../services/ipd-ai.service.ts";
import type { OrderSafety, PlaceMedicationOrderPayload } from "../../../../services/ipd-orders.service.ts";

/** How long the reason for passing an allergy, duplicate or major interaction must be. */
export const MIN_AI_OVERRIDE_LENGTH = 5;

/** The best format this browser can record, or null when it cannot record at all. */
export function pickRecorderMimeType(isSupported: (mimeType: string) => boolean): string | null {
  const preferred = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];
  return preferred.find((mimeType) => isSupported(mimeType)) ?? null;
}

export function dictationFileName(mimeType: string, now: number): string {
  const extension = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : "webm";
  return `dictation-${now}.${extension}`;
}

/** 83 seconds as "1:23". */
export function formatElapsed(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** A medicine line as the clinician edits it: every field text, so a half-typed value is fine. */
export interface MedicineLineState {
  medicineId: string | null;
  doseAmount: string;
  doseUnit: string;
  route: string;
  frequency: string;
  durationDays: string;
  prnIndication: string;
  instructions: string;
  overrideReason: string;
}

export function lineStateFromDraft(line: AiMedicineLine): MedicineLineState {
  const { order, match } = line;
  return {
    medicineId: match.status === "matched" ? match.medicineId : null,
    doseAmount: order.doseAmount == null ? "" : String(order.doseAmount),
    doseUnit: order.doseUnit ?? "",
    route: order.route ?? "",
    frequency: order.frequency ?? "",
    durationDays: order.durationDays == null ? "" : String(order.durationDays),
    prnIndication: order.prnIndication ?? "",
    instructions: order.instructions ?? "",
    overrideReason: "",
  };
}

/**
 * Why a line cannot be placed yet, in words, or null when it can. A line the
 * assistant was unsure of is never placed until the clinician has chosen the
 * medicine and filled every field the order form needs.
 */
export function linePlacementProblem(state: MedicineLineState, safety: OrderSafety | null): string | null {
  if (!state.medicineId) return "Choose the medicine";
  const dose = Number(state.doseAmount);
  if (!state.doseAmount.trim() || !Number.isFinite(dose) || dose <= 0) return "Enter the dose";
  if (!state.doseUnit) return "Choose the dose unit";
  if (!state.route) return "Choose the route";
  if (!state.frequency) return "Choose how often";
  if (state.frequency === "PRN" && state.prnIndication.trim().length < 3) return "Say when to give it (as-needed)";
  if (state.durationDays.trim()) {
    const days = Number(state.durationDays);
    if (!Number.isInteger(days) || days < 1 || days > 90) return "Duration must be 1 to 90 days";
  }
  if (safety?.requiresOverride && state.overrideReason.trim().length < MIN_AI_OVERRIDE_LENGTH) {
    return "Give a reason for going ahead despite the warning";
  }
  return null;
}

export function placementPayload(
  state: MedicineLineState,
  aiDraftId: string,
  safety: OrderSafety | null,
): PlaceMedicationOrderPayload {
  return {
    medicineId: state.medicineId as string,
    doseAmount: Number(state.doseAmount),
    doseUnit: state.doseUnit,
    route: state.route,
    frequency: state.frequency as PlaceMedicationOrderPayload["frequency"],
    ...(state.durationDays.trim() ? { durationDays: Number(state.durationDays) } : {}),
    ...(state.frequency === "PRN" ? { prnIndication: state.prnIndication.trim() } : {}),
    ...(state.instructions.trim() ? { instructions: state.instructions.trim() } : {}),
    ...(safety?.requiresOverride ? { overrideReason: state.overrideReason.trim() } : {}),
    aiDraftId,
  };
}

/** The badge for how well a spoken medicine matched the pharmacy master. */
export function matchBadge(line: AiMedicineLine, chosenMedicineId: string | null): { label: string; tone: "ok" | "warn" | "bad" } {
  if (chosenMedicineId && line.match.status !== "matched") return { label: "Medicine chosen", tone: "ok" };
  if (line.match.status === "matched") return { label: "Matched", tone: "ok" };
  if (line.match.status === "ambiguous") return { label: "Pick the medicine", tone: "warn" };
  return { label: "Not found", tone: "bad" };
}
