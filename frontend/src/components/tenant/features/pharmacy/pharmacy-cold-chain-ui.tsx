"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";

import {
  pharmacyService,
  type PharmacyColdChainGap,
  type PharmacyStorageLocation,
  type PharmacyTemperatureReading,
} from "@/services/pharmacy.service";

/**
 * The fridge register, on the screen that owns the fridges (§8).
 *
 * Deliberately not a report tab. A register is only worth keeping if somebody
 * writes in it twice a day, and a screen that shows readings without offering
 * to take one turns a two-minute routine into a navigation problem — which is
 * how paper registers end up filled in on Friday for the whole week.
 *
 * The gaps sit above the readings rather than beside them because they answer
 * a question the readings cannot: a page of good temperatures looks compliant
 * even when the fridge next door has not been read since Tuesday.
 */

const cellClass = "px-3 py-2 text-xs text-gray-700 dark:text-zinc-300";
const headClass =
  "px-3 py-2 text-left text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-400";

const formatWhen = (iso: string) => {
  const at = new Date(iso);
  return Number.isNaN(at.getTime()) ? iso : at.toLocaleString();
};

export function ColdChainRegister({
  locations,
  gaps,
  readings,
  breachCount,
  loading,
  canRecord,
  onRecorded,
  onOpenLayout,
}: {
  locations: PharmacyStorageLocation[];
  gaps: PharmacyColdChainGap[];
  readings: PharmacyTemperatureReading[];
  breachCount: number;
  loading: boolean;
  canRecord: boolean;
  onRecorded: () => void | Promise<void>;
  /**
   * Take the reader to the tab that can fix the only thing blocking them.
   *
   * Telling somebody where to go and not taking them there is how an empty
   * state becomes a dead end — the register cannot be started until a band
   * exists, and the band lives one tab away.
   */
  onOpenLayout: () => void;
}) {
  /**
   * Only locations that can actually accept a reading.
   *
   * A location with no band is refused by the server, so offering it here
   * would be offering a button that always fails.
   */
  const monitored = useMemo(
    () =>
      locations.filter(
        (node) =>
          node.isActive && node.minCelsius !== null && node.maxCelsius !== null,
      ),
    [locations],
  );

  const byId = useMemo(
    () => new Map(locations.map((node) => [node.id, node])),
    [locations],
  );

  const [locationId, setLocationId] = useState("");
  const [celsius, setCelsius] = useState("");
  const [actionTaken, setActionTaken] = useState("");
  const [saving, setSaving] = useState(false);

  const selected = monitored.find((node) => node.id === locationId) ?? null;

  /**
   * Whether this reading is a breach, worked out before it is sent.
   *
   * The server decides for real — this only exists so the "what was done about
   * it" box appears while the number is being typed rather than after a
   * rejected save, when the person has already walked away from the fridge.
   */
  const wouldBreach =
    selected !== null &&
    celsius.trim() !== "" &&
    !Number.isNaN(Number(celsius)) &&
    (Number(celsius) < Number(selected.minCelsius) ||
      Number(celsius) > Number(selected.maxCelsius));

  const canSubmit =
    canRecord &&
    selected !== null &&
    celsius.trim() !== "" &&
    !Number.isNaN(Number(celsius)) &&
    (!wouldBreach || actionTaken.trim() !== "") &&
    !saving;

  const submit = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      await pharmacyService.recordTemperatureReading(selected.id, {
        celsius: Number(celsius),
        actionTaken: actionTaken.trim() || undefined,
      });
      toast.success(`${celsius}°C recorded for ${selected.fullCode}`);
      setCelsius("");
      setActionTaken("");
      await onRecorded();
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to record the reading",
      );
    } finally {
      setSaving(false);
    }
  };

  if (monitored.length === 0) {
    return (
      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 px-4 py-8 text-center">
        <p className="text-sm text-gray-700 dark:text-zinc-300">
          No location has a temperature band set.
        </p>
        <p className="mt-1 text-xs text-gray-500 dark:text-zinc-400">
          Open a cold-chain location on the Layout tab and give it a lowest and
          highest safe temperature. Until then no reading can be judged, so
          none can be recorded.
        </p>
        <button
          type="button"
          onClick={onOpenLayout}
          className="mt-4 h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white"
        >
          Open the Layout tab
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {gaps.length > 0 ? (
        <div className="rounded-lg border border-amber-200 dark:border-amber-900/50 overflow-hidden">
          <div className="px-4 py-2.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/50">
            <p className="text-sm text-amber-900 dark:text-amber-300">
              <span style={{ fontWeight: 600 }}>
                {gaps.length} location{gaps.length === 1 ? "" : "s"} overdue a
                reading
              </span>
            </p>
          </div>
          <div className="max-h-40 overflow-y-auto">
            {gaps.map((gap) => (
              <div
                key={gap.locationId}
                className="px-4 py-2 border-b border-amber-100 dark:border-amber-900/40 last:border-b-0"
              >
                <p className="text-xs text-gray-900 dark:text-white font-mono">
                  {gap.fullCode}
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  {gap.message}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {canRecord ? (
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 p-4 space-y-3">
          <p className="text-xs text-gray-700 dark:text-zinc-300">
            Record a reading
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Location
              </span>
              <select
                value={locationId}
                onChange={(event) => setLocationId(event.target.value)}
                className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
              >
                <option value="">Choose…</option>
                {monitored.map((node) => (
                  <option key={node.id} value={node.id}>
                    {node.fullCode} ({node.minCelsius}–{node.maxCelsius}°C)
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-gray-500 dark:text-zinc-400">
                Reading °C
              </span>
              <input
                value={celsius}
                onChange={(event) => setCelsius(event.target.value)}
                inputMode="decimal"
                placeholder="4.5"
                className="mt-1 w-full h-8 px-2 text-xs border border-gray-200 dark:border-zinc-700 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-[var(--brand-primary)]"
              />
            </label>
            <div className="flex items-end">
              <button
                type="button"
                disabled={!canSubmit}
                onClick={submit}
                className="h-8 px-3 text-xs rounded-md bg-[var(--brand-primary)] text-white disabled:opacity-50"
              >
                {saving ? "Recording…" : "Record"}
              </button>
            </div>
          </div>

          {wouldBreach ? (
            <label className="block">
              <span className="text-xs text-red-500">
                {/* The server refuses this too. A register of unexplained
                    breaches is worse evidence than no register — it shows the
                    clinic knew. */}
                Outside the band. What was done about it?
              </span>
              <input
                value={actionTaken}
                onChange={(event) => setActionTaken(event.target.value)}
                placeholder="Moved stock to the backup fridge, engineer called"
                className="mt-1 w-full h-8 px-2 text-xs border border-red-300 dark:border-red-900 rounded-md bg-transparent text-gray-900 dark:text-zinc-100 outline-none focus:border-red-500"
              />
            </label>
          ) : null}
        </div>
      ) : null}

      <div className="rounded-lg border border-gray-200 dark:border-zinc-800 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <p className="text-xs text-gray-700 dark:text-zinc-300">
            The register
          </p>
          <p className="text-xs text-gray-500 dark:text-zinc-400">
            {readings.length} reading{readings.length === 1 ? "" : "s"}
            {breachCount > 0 ? (
              <span className="text-red-500">
                {" · "}
                {breachCount} breach{breachCount === 1 ? "" : "es"}
              </span>
            ) : null}
          </p>
        </div>

        {loading ? (
          <p className="px-4 py-8 text-center text-xs text-gray-500 dark:text-zinc-400">
            Loading the register…
          </p>
        ) : readings.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-gray-500 dark:text-zinc-400">
            Nothing has been recorded yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-gray-50 dark:bg-zinc-900">
                <tr>
                  <th className={headClass}>When</th>
                  <th className={headClass}>Location</th>
                  <th className={headClass}>Reading</th>
                  <th className={headClass}>Band</th>
                  <th className={headClass}>Action taken</th>
                </tr>
              </thead>
              <tbody>
                {readings.map((row) => (
                  <tr
                    key={row.id}
                    className="border-t border-gray-100 dark:border-zinc-800"
                  >
                    <td className={cellClass}>{formatWhen(row.readingAt)}</td>
                    <td className={`${cellClass} font-mono`}>
                      {byId.get(row.storageLocationId)?.fullCode ?? "—"}
                    </td>
                    <td
                      className={cellClass}
                      style={{
                        color: row.isBreach ? "#ef4444" : undefined,
                        fontWeight: row.isBreach ? 600 : undefined,
                      }}
                    >
                      {row.celsius}°C
                    </td>
                    <td className={cellClass}>
                      {/* Read from the reading, not the location: widening a
                          band next month must not make this row compliant. */}
                      {row.minCelsius}–{row.maxCelsius}°C
                    </td>
                    <td className={cellClass}>{row.actionTaken ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
