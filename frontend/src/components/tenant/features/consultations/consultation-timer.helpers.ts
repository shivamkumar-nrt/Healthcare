/**
 * When the consultation timer started.
 *
 * The timer used to start from `new Date()` when the page mounted, so a reload,
 * or leaving the page and coming back, reset it to 00:00 while the doctor was
 * still with the patient. It now runs from the consultation's real start until
 * the doctor completes it (user request, 15-10-2026).
 *
 * Order of trust:
 * 1. the start already kept in this browser for this consultation, so the
 *    timer survives reloads and navigation exactly;
 * 2. else the moment the visit was moved to Engaged (its status history), so
 *    opening the same consultation on another device carries on;
 * 3. else now.
 * A server time in the future or older than the cap is ignored: a clock or
 * timezone mismatch must not show a timer of minus a minute or nine hours.
 */

import type { AppointmentStatusHistoryEvent } from "@/services/appointments.service";

const STORAGE_PREFIX = "kv-consultation-started-at:";

/** No consultation runs this long; anything older is a stale entry. */
export const CONSULTATION_START_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export function consultationStartStorageKey(appointmentId: string): string {
  return `${STORAGE_PREFIX}${appointmentId}`;
}

/** The latest moment the visit became Engaged, as epoch ms, or null. */
export function engagedAtFromHistory(
  history: readonly AppointmentStatusHistoryEvent[] | null | undefined,
): number | null {
  let latest: number | null = null;
  for (const event of history ?? []) {
    if (event.kind !== "status" || event.status !== "engaged") continue;
    const at = Date.parse(event.at);
    if (Number.isFinite(at) && (latest === null || at > latest)) {
      latest = at;
    }
  }
  return latest;
}

export function isPlausibleConsultationStart(
  value: number | null,
  now: number,
): value is number {
  return (
    value !== null &&
    Number.isFinite(value) &&
    value <= now &&
    now - value <= CONSULTATION_START_MAX_AGE_MS
  );
}

export function resolveConsultationStart(input: {
  stored: number | null;
  engagedAt: number | null;
  now: number;
}): number {
  if (isPlausibleConsultationStart(input.stored, input.now))
    return input.stored;
  if (isPlausibleConsultationStart(input.engagedAt, input.now))
    return input.engagedAt;
  return input.now;
}

/*
 * Storage is a convenience: every access is guarded, because localStorage
 * throws outright in private windows and when site data is blocked, and a
 * timer that cannot be remembered must still run.
 */
export function readStoredConsultationStart(
  appointmentId: string,
): number | null {
  try {
    const raw = window.localStorage.getItem(
      consultationStartStorageKey(appointmentId),
    );
    const value = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

export function storeConsultationStart(
  appointmentId: string,
  startedAt: number,
): void {
  try {
    window.localStorage.setItem(
      consultationStartStorageKey(appointmentId),
      String(startedAt),
    );
  } catch {
    // Not remembered; the timer still runs for this page.
  }
}

export function clearConsultationStart(appointmentId: string): void {
  try {
    window.localStorage.removeItem(consultationStartStorageKey(appointmentId));
  } catch {
    // Nothing to clear.
  }
}
