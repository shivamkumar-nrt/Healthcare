"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Maximize2, Minimize2, Users, WifiOff } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import {
  queueDisplayService,
  type QueueDisplaySnapshot,
} from "@/services/queue-display.service";
import {
  findNewlyServingTokens,
  readTokenDisplayBranchId,
  TOKEN_DISPLAY_HIGHLIGHT_MS,
  TOKEN_DISPLAY_REFRESH_MS,
  tokenDisplayGridClass,
} from "./token-display.helpers";

/**
 * Waiting-room token board, opened from Queue & Tokens on a TV.
 *
 * Read-only and deliberately free of patient details: the API it reads sends
 * token numbers and doctor names only. Always dark, whatever the signed-in
 * user's theme, because it is read from across a room.
 */
export function TokenDisplayPage() {
  const searchParams = useSearchParams();
  const branchId = readTokenDisplayBranchId(searchParams);
  const { can, permissionsLoading, isLoading: authLoading } = useAuth();
  const canView = can("nav.opd.queue", "read");

  const [snapshot, setSnapshot] = useState<QueueDisplaySnapshot | null>(null);
  const [failed, setFailed] = useState(false);
  const [highlighted, setHighlighted] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => new Date());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const previousRef = useRef<QueueDisplaySnapshot | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await queueDisplayService.get({ branchId });
      const fresh = findNewlyServingTokens(
        previousRef.current?.doctors ?? null,
        next.doctors,
      );
      previousRef.current = next;
      setSnapshot(next);
      setFailed(false);
      if (fresh.size > 0) {
        setHighlighted(fresh);
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlighted(new Set());
          highlightTimerRef.current = null;
        }, TOKEN_DISPLAY_HIGHLIGHT_MS);
      }
    } catch {
      // The last good board stays up; a banner says it is stale.
      setFailed(true);
    }
  }, [branchId]);

  useEffect(() => {
    if (!canView) return;
    // First read on the next tick, then every interval, so state is only ever
    // set from a timer callback.
    const first = window.setTimeout(() => void load(), 0);
    const interval = window.setInterval(
      () => void load(),
      TOKEN_DISPLAY_REFRESH_MS,
    );
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [canView, load]);

  useEffect(() => {
    const tick = window.setInterval(() => setNow(new Date()), 1000);
    return () => {
      window.clearInterval(tick);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) {
      void document.exitFullscreen?.();
    } else {
      void document.documentElement.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const clock = useMemo(
    () =>
      now.toLocaleTimeString("en-IN", {
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
      }),
    [now],
  );
  const dateLabel = useMemo(
    () =>
      now.toLocaleDateString("en-IN", {
        weekday: "long",
        day: "numeric",
        month: "long",
      }),
    [now],
  );

  if (authLoading || permissionsLoading) {
    return <div className="min-h-screen bg-zinc-950" />;
  }

  if (!canView) {
    return (
      <div className="min-h-screen bg-zinc-950 text-zinc-300 flex items-center justify-center p-8 text-center">
        <p className="text-lg">
          You do not have access to the OPD queue, so the token display cannot
          be shown.
        </p>
      </div>
    );
  }

  const doctors = snapshot?.doctors ?? [];

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col select-none">
      <header className="flex items-center justify-between gap-6 px-8 py-5 border-b border-zinc-800">
        <div className="min-w-0">
          <h1 className="text-3xl md:text-4xl font-semibold tracking-tight">
            Token Display
          </h1>
          <p className="text-lg text-zinc-400 truncate">
            {snapshot?.branchName ? `${snapshot.branchName} · ` : ""}
            {dateLabel}
          </p>
        </div>
        <div className="flex items-center gap-5">
          <span className="text-4xl md:text-5xl font-semibold tabular-nums">
            {clock}
          </span>
          <button
            type="button"
            onClick={toggleFullscreen}
            className="p-2 rounded-md text-zinc-500 hover:text-white hover:bg-zinc-800 transition-colors cursor-pointer"
            title={isFullscreen ? "Exit full screen" : "Full screen"}
            aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
          >
            {isFullscreen ? (
              <Minimize2 className="w-6 h-6" />
            ) : (
              <Maximize2 className="w-6 h-6" />
            )}
          </button>
        </div>
      </header>

      {failed && (
        <div className="flex items-center justify-center gap-2 bg-amber-500/15 text-amber-300 py-2 text-base">
          <WifiOff className="w-5 h-5" />
          Reconnecting… the board below may be out of date.
        </div>
      )}

      <main className="flex-1 p-6 md:p-8">
        {!snapshot && !failed ? (
          <div className="h-full flex items-center justify-center text-2xl text-zinc-500">
            Loading queue…
          </div>
        ) : doctors.length === 0 ? (
          <div className="h-full min-h-[50vh] flex flex-col items-center justify-center gap-4 text-zinc-500">
            <Users className="w-16 h-16" />
            <p className="text-3xl">No patients waiting right now</p>
          </div>
        ) : (
          <div className={`grid gap-6 ${tokenDisplayGridClass(doctors.length)}`}>
            {doctors.map((doctor) => (
              <section
                key={doctor.doctorId}
                className="rounded-2xl border border-zinc-800 bg-zinc-900 flex flex-col overflow-hidden"
              >
                <div className="px-6 py-4 border-b border-zinc-800">
                  <h2 className="text-2xl md:text-3xl font-semibold truncate">
                    {doctor.doctorName}
                  </h2>
                  {doctor.specialization && (
                    <p className="text-base text-zinc-400 truncate">
                      {doctor.specialization}
                    </p>
                  )}
                </div>
                <div className="px-6 py-5 flex-1">
                  <p className="text-sm uppercase tracking-widest text-zinc-400 mb-2">
                    Now serving
                  </p>
                  {doctor.nowServing.length > 0 ? (
                    <div className="flex flex-wrap gap-3">
                      {doctor.nowServing.map((token) => {
                        const isFresh = highlighted.has(
                          `${doctor.doctorId}|${token}`,
                        );
                        return (
                          <span
                            key={token}
                            className={`text-6xl md:text-7xl font-bold tabular-nums rounded-xl px-4 py-1 transition-colors ${
                              isFresh
                                ? "bg-[var(--brand-primary)] text-white animate-pulse"
                                : "text-[var(--brand-primary)]"
                            }`}
                          >
                            {token}
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-5xl font-semibold text-zinc-600">—</p>
                  )}
                </div>
                <div className="px-6 py-4 border-t border-zinc-800 bg-zinc-950/40">
                  <div className="flex items-baseline justify-between mb-2">
                    <p className="text-sm uppercase tracking-widest text-zinc-400">
                      Next
                    </p>
                    <p className="text-base text-zinc-400">
                      {doctor.waitingCount} waiting
                    </p>
                  </div>
                  {doctor.next.length > 0 ? (
                    <div className="flex flex-wrap gap-2">
                      {doctor.next.map((token) => (
                        <span
                          key={token}
                          className="text-2xl md:text-3xl font-semibold tabular-nums rounded-lg bg-zinc-800 px-3 py-1"
                        >
                          {token}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xl text-zinc-600">No one waiting</p>
                  )}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
