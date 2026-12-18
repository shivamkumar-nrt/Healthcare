"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/**
 * Changing a booking's status from the calendar, with a window to undo it.
 *
 * Lifted out of the OPD calendar so the procedure calendar behaves identically
 * rather than approximately. The interaction is not a plain "PATCH and toast" —
 * it has a shape that took several rounds to get right, and reimplementing it
 * from memory beside it would have produced something that looked the same and
 * wasn't:
 *
 *  1. A repeat of the current status, or a second click while one is in flight,
 *     does nothing. Both are easy to trigger on a dense grid.
 *  2. A status that drops the booking asks *why* before anything is sent, and
 *     comes back through here with the reason. Firing first and asking after
 *     leaves an unexplained cancellation when the dialog is dismissed.
 *  3. The change is announced immediately with a progress bar and an Undo, and
 *     only committed when that window closes. The delay is the feature: it is
 *     what makes a mis-click on a neighbouring card recoverable.
 *  4. The optimistic value is applied on success, not on click, so a rejected
 *     update never leaves the grid showing something the server disagrees with.
 *
 * What differs between the two calendars is only the vocabulary — which
 * statuses exist, what they are called, which of them need a reason, and which
 * endpoint commits them. Those arrive as arguments; nothing about appointments
 * or procedures is known here.
 */

export type CalendarQuickStatusRequest<TStatus extends string> = {
  id: string;
  status: TStatus;
  /** What to call the thing being changed, for the toast. */
  label: string;
};

export type UseCalendarQuickStatusOptions<TStatus extends string> = {
  /** Sends the change. Rejecting rolls the whole thing back. */
  commit: (input: {
    id: string;
    status: TStatus;
    reason?: string;
  }) => Promise<void>;
  /** Tailwind class for the status dot shown while updating. */
  statusDotClass: (status: TStatus) => string;
  /** Statuses that must be explained before they are sent. */
  requiresReason: (status: TStatus) => boolean;
  /** Applies the new status locally once the server has accepted it. */
  onCommitted: (id: string, status: TStatus) => void;
  /**
   * A chance to handle a failure specially — the OPD calendar turns one
   * particular rejection into an override dialog rather than an error toast.
   * Return true to say it has been dealt with and suppress the toast.
   */
  onCommitError?: (input: {
    id: string;
    status: TStatus;
    message: string;
    label: string;
  }) => boolean;
  /** How long the Undo stays open before the change is sent. */
  undoWindowMs?: number;
};

const DEFAULT_UNDO_WINDOW_MS = 1500;

export function useCalendarQuickStatus<TStatus extends string>({
  commit,
  statusDotClass,
  requiresReason,
  onCommitted,
  onCommitError,
  undoWindowMs = DEFAULT_UNDO_WINDOW_MS,
}: UseCalendarQuickStatusOptions<TStatus>) {
  const [pending, setPending] = useState<Record<string, TStatus>>({});
  /** The change waiting on a reason, or null. */
  const [reasonRequest, setReasonRequest] =
    useState<CalendarQuickStatusRequest<TStatus> | null>(null);

  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  const clearPending = useCallback((id: string) => {
    const timer = timers.current[id];
    if (timer) {
      clearTimeout(timer);
      delete timers.current[id];
    }
    setPending((current) => {
      if (!(id in current)) {
        return current;
      }
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  // A grid that unmounts mid-window must not fire the update afterwards: the
  // user has navigated away and would never see the result either way.
  useEffect(() => {
    const pendingTimers = timers.current;
    return () => {
      Object.values(pendingTimers).forEach((timer) => clearTimeout(timer));
      timers.current = {};
    };
  }, []);

  const requestStatusChange = useCallback(
    (input: {
      id: string;
      status: TStatus;
      label: string;
      currentStatus?: TStatus;
      reason?: string;
    }) => {
      const { id, status, label, currentStatus, reason } = input;

      if (currentStatus === status || pending[id]) {
        return;
      }

      if (requiresReason(status) && !reason) {
        setReasonRequest({ id, status, label });
        return;
      }

      setPending((current) => ({ ...current, [id]: status }));

      const toastId = toast.custom(
        (dismissId) => (
          <div className="w-[356px] bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 rounded-lg shadow-lg overflow-hidden">
            <div className="px-3.5 py-2.5 flex items-center gap-2.5">
              <div
                className={`w-2 h-2 rounded-full shrink-0 ${statusDotClass(status)}`}
              />
              <div className="min-w-0 flex-1">
                <p
                  className="text-xs text-gray-900 dark:text-white truncate"
                  style={{ fontWeight: 600 }}
                >
                  Updating to {status}
                </p>
                <p className="text-[0.625rem] text-gray-400 dark:text-zinc-500 truncate mt-0.5">
                  {label}
                </p>
              </div>
              <button
                onClick={() => {
                  clearPending(id);
                  toast.dismiss(dismissId);
                }}
                className="text-[0.625rem] px-2 py-1 rounded-md border border-gray-200 dark:border-zinc-700 text-gray-500 dark:text-zinc-400 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors shrink-0 cursor-pointer"
              >
                Undo
              </button>
            </div>
            <div className="h-[3px] bg-gray-100 dark:bg-zinc-800">
              <div
                className="h-full rounded-r-full"
                style={{
                  backgroundColor: "var(--brand-primary)",
                  animation: `statusProgress ${undoWindowMs}ms linear forwards`,
                }}
              />
            </div>
          </div>
        ),
        { duration: undoWindowMs + 300 },
      );

      timers.current[id] = setTimeout(async () => {
        delete timers.current[id];
        try {
          await commit({ id, status, reason });
          onCommitted(id, status);
          toast.dismiss(toastId);
          toast.success(`Status updated to ${status}`, { description: label });
        } catch (error) {
          toast.dismiss(toastId);
          const message =
            error instanceof Error ? error.message : "Failed to update status";
          const handled =
            onCommitError?.({ id, status, message, label }) ?? false;
          if (!handled) {
            toast.error(message);
          }
        } finally {
          setPending((current) => {
            if (!(id in current)) {
              return current;
            }
            const next = { ...current };
            delete next[id];
            return next;
          });
        }
      }, undoWindowMs);
    },
    [
      clearPending,
      commit,
      onCommitError,
      onCommitted,
      pending,
      requiresReason,
      statusDotClass,
      undoWindowMs,
    ],
  );

  return {
    /** Status changes currently inside their undo window, by id. */
    pending,
    requestStatusChange,
    clearPending,
    /** The change waiting on a reason, for the host to render its own dialog. */
    reasonRequest,
    clearReasonRequest: useCallback(() => setReasonRequest(null), []),
  };
}
