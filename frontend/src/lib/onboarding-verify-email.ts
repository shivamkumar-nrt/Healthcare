/**
 * Whole seconds from now until an ISO time the server gave, never negative.
 * The verify-email screen counts its "Resend in" down from this, so the
 * button unlocks when the server will actually accept a resend.
 */
export function secondsUntil(isoTime: string | null | undefined, now: number = Date.now()): number {
  const target = isoTime ? new Date(isoTime).getTime() : Number.NaN;
  if (!Number.isFinite(target)) {
    return 0;
  }
  return Math.max(0, Math.ceil((target - now) / 1000));
}
