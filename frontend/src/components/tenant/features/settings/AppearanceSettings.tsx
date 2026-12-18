"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Palette, RotateCcw, Save, Type } from "lucide-react";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAppearance } from "@/contexts/AppearanceContext";
import {
  APPEARANCE_BASE_FONT_SIZE_MAX,
  APPEARANCE_BASE_FONT_SIZE_MIN,
  APPEARANCE_DENSITIES,
  APPEARANCE_FONT_FAMILIES,
  APPEARANCE_FONT_LABELS,
  APPEARANCE_FONT_WEIGHTS,
  APPEARANCE_RADIUS_MAX,
  APPEARANCE_RADIUS_MIN,
  calendarCardBackground,
  isLegibleCardColor,
  type AppearanceDensity,
  type AppearanceFontFamily,
  type AppearanceFontWeight,
} from "@/lib/appearance";
import { buildCalendarCardStyle } from "@/components/tenant/features/schedule/calendar-card-color.helpers";
import { settingsService } from "@/services/settings.service";
import { appointmentsService } from "@/services/appointments.service";
import { procedureRoomsService } from "@/services/procedure-rooms.service";
import {
  APPEARANCE_STATUS_ENTRIES,
  APPEARANCE_VISIT_NATURE_ENTRIES,
  areAppearanceFormValuesEqual,
  buildDefaultAppearanceFormValues,
  buildDoctorColorEntry,
  buildRoomColorEntry,
  normaliseColorInput,
  toAppearanceFormValues,
  toAppearanceSettings,
  toAppearanceUpdatePayload,
  type AppearanceColorEntry,
  type AppearanceFormValues,
} from "./appearance-settings.helpers";

/**
 * Settings › Administration › Appearance.
 *
 * Deliberately not a React Hook Form screen, unlike its neighbours. This form's
 * output is not a set of fields to validate but a live stylesheet: every change
 * repaints the whole application through `AppearanceContext`, and the preview
 * panel is the real thing rather than a mock. Plain state keeps "what is on
 * screen" and "what is being previewed" the same object; RHF's internal store
 * would sit between the two and the preview would lag a keystroke behind.
 *
 * There is nothing to validate here that the controls do not already enforce —
 * every field is a select, a bounded range, or a colour input — and the server
 * re-checks all of it regardless.
 */

const DENSITY_LABELS: Record<AppearanceDensity, string> = {
  comfortable: "Comfortable",
  compact: "Compact",
};

const WEIGHT_LABELS: Record<AppearanceFontWeight, string> = {
  300: "Light (300)",
  400: "Regular (400)",
  500: "Medium (500)",
  600: "Semibold (600)",
  700: "Bold (700)",
};

function SectionCard({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: typeof Type;
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
      <div className="px-4 py-4 border-b border-gray-100 dark:border-zinc-800/50 flex items-start gap-3">
        <div className="h-9 w-9 rounded-lg bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] flex items-center justify-center shrink-0">
          <Icon className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-sm text-gray-900 dark:text-white font-semibold">
            {title}
          </h2>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1 max-w-3xl">
            {description}
          </p>
        </div>
      </div>
      <div className="px-4 py-4 space-y-4">{children}</div>
    </section>
  );
}

/**
 * One colour row.
 *
 * The two states are the point of this control. Unset shows the colour actually
 * in force as a swatch painted with the CSS variable — which for OPD is the
 * clinic's brand colour and moves when branding does — and says "Default". Only
 * once somebody chooses does the row hold a hex, and "Reset" puts it back to
 * null rather than to whatever hex the default happens to look like today.
 */
function ColorRow({
  entry,
  value,
  carriesText,
  onChange,
}: {
  entry: AppearanceColorEntry;
  value: string | null;
  /** The colour is a card body with white text on it, not just the strip. */
  carriesText: boolean;
  onChange: (next: string | null) => void;
}) {
  // The hex field is typed into a character at a time, and "#4f4" is a valid
  // three-digit hex on the way to an invalid four-digit one — so the raw text
  // is held here while `value` holds only what is actually storable. Syncing the
  // two with an effect would fight the typist on every keystroke; instead the
  // parent remounts this row through `key` whenever it replaces the values
  // wholesale (load, Reset, save), which is the only time the draft is stale.
  const [draft, setDraft] = useState<string>(value ?? "");

  const isCustom = value !== null;
  // A visit-type colour is the card body with white text on it, so one too
  // pale to carry white text is drawn a shade darker than chosen. Said here,
  // where it can still be changed, rather than noticed later on the calendar. A
  // status colour is the strip down the card's left edge, and on a counter its
  // text flips to dark, so any shade is fine there.
  const isTooLight =
    carriesText && value !== null && !isLegibleCardColor(value);
  const swatchColor =
    value ??
    `var(${entry.cssVar}${entry.fallback ? `, ${entry.fallback}` : ""})`;

  return (
    <div className="flex flex-wrap items-center gap-3 py-2">
      <div
        className="h-8 w-8 rounded-md border border-gray-300 dark:border-zinc-700 shrink-0"
        style={{
          backgroundColor: carriesText
            ? calendarCardBackground(swatchColor)
            : swatchColor,
        }}
        aria-hidden="true"
      />
      <span className="flex-1 text-sm text-gray-900 dark:text-white truncate">
        {entry.label}
      </span>
      <input
        type="color"
        aria-label={`${entry.label} colour`}
        value={value ?? entry.seed}
        className="h-9 w-10 rounded border border-gray-300 dark:border-zinc-700 cursor-pointer bg-transparent"
        onChange={(event) => onChange(event.target.value.toLowerCase())}
      />
      <Input
        aria-label={`${entry.label} colour hex`}
        value={draft}
        placeholder="Default"
        className="h-9 w-28 font-mono text-xs"
        onChange={(event) => {
          setDraft(event.target.value);
          onChange(normaliseColorInput(event.target.value));
        }}
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="h-9 px-2 text-xs"
        disabled={!isCustom}
        onClick={() => {
          setDraft("");
          onChange(null);
        }}
      >
        Reset
      </Button>
      {isTooLight ? (
        <p className="w-full text-[0.6875rem] text-[var(--status-warning-fg)]">
          Too light for white text, so booking cards show it a shade darker
          to stay readable. Pick something deeper to see it exactly as chosen.
        </p>
      ) : null}
    </div>
  );
}

function ColorGroup({
  title,
  hint,
  entries,
  values,
  version,
  carriesText,
  onChange,
}: {
  title: string;
  hint: string;
  entries: readonly AppearanceColorEntry[];
  carriesText: boolean;
  values: Record<string, string | null>;
  /** Bumped when the whole form is replaced, to remount each row's draft. */
  version: number;
  onChange: (key: string, next: string | null) => void;
}) {
  return (
    <div>
      <Label className="text-xs font-medium text-gray-900 dark:text-white block">
        {title}
      </Label>
      <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">{hint}</p>
      <div className="mt-2 divide-y divide-gray-100 dark:divide-zinc-800/50">
        {entries.map((entry) => (
          <ColorRow
            key={`${entry.key}-${version}`}
            entry={entry}
            value={values[entry.key] ?? null}
            carriesText={carriesText}
            onChange={(next) => onChange(entry.key, next)}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * One doctor's (or room's) calendar column colour at a time.
 *
 * A clinic can have dozens of doctors and rooms, so rather than a row each, a
 * dropdown picks one and the usual colour row edits it. The list is the
 * calendar's own — the OPD doctor list, or the procedure room list — so it is
 * exactly what gets a column. Each option carries a swatch of the colour in
 * force, so the dropdown doubles as a view of what has been coloured.
 */
function EntityColorGroup({
  title,
  hint,
  noun,
  load,
  failedMessage,
  values,
  version,
  onChange,
}: {
  title: string;
  hint: string;
  /** "doctor" / "room", for the dropdown's own words. */
  noun: string;
  load: () => Promise<AppearanceColorEntry[]>;
  failedMessage: string;
  values: Record<string, string | null>;
  version: number;
  onChange: (id: string, next: string | null) => void;
}) {
  const [entries, setEntries] = useState<AppearanceColorEntry[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "failed">(
    "loading",
  );
  const [selectedId, setSelectedId] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    load()
      .then((list) => {
        if (!cancelled) {
          setEntries(list);
          setLoadState("ready");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadState("failed");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [load]);

  const selected = entries.find((entry) => entry.key === selectedId) ?? null;
  const swatchFor = (entry: AppearanceColorEntry) =>
    values[entry.key] ?? entry.fallback;

  return (
    <div>
      <Label className="text-xs font-medium text-gray-900 dark:text-white block">
        {title}
      </Label>
      <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">{hint}</p>
      {loadState === "failed" ? (
        <p className="mt-2 text-xs text-[var(--status-warning-fg)]">
          {failedMessage}
        </p>
      ) : (
        <div className="mt-2">
          <Select
            value={selectedId}
            onValueChange={setSelectedId}
            disabled={loadState !== "ready" || entries.length === 0}
          >
            <SelectTrigger
              className="h-9 w-full sm:w-80"
              aria-label={`Choose a ${noun}`}
            >
              <SelectValue
                placeholder={
                  loadState === "loading"
                    ? `Loading ${noun}s…`
                    : entries.length === 0
                      ? `No ${noun}s`
                      : `Choose a ${noun}`
                }
              />
            </SelectTrigger>
            <SelectContent>
              {entries.map((entry) => (
                <SelectItem key={entry.key} value={entry.key}>
                  <span className="flex items-center gap-2">
                    <span
                      className="h-3 w-3 shrink-0 rounded-full"
                      style={{ backgroundColor: swatchFor(entry) }}
                      aria-hidden="true"
                    />
                    <span>{entry.label}</span>
                    {values[entry.key] ? (
                      <span className="text-[0.6875rem] text-gray-500 dark:text-zinc-400">
                        · custom
                      </span>
                    ) : null}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {selected ? (
            <div className="mt-2 divide-y divide-gray-100 dark:divide-zinc-800/50">
              <ColorRow
                key={`${selected.key}-${version}`}
                entry={selected}
                value={values[selected.key] ?? null}
                carriesText={false}
                onChange={(next) => onChange(selected.key, next)}
              />
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}

/** The OPD calendar's doctors, as colour rows. */
const loadDoctorEntries = async (): Promise<AppearanceColorEntry[]> =>
  (await appointmentsService.getAppointmentDoctors()).map(
    buildDoctorColorEntry,
  );

/** The clinic's active procedure rooms, as colour rows. */
const loadRoomEntries = async (): Promise<AppearanceColorEntry[]> => {
  const response = await procedureRoomsService.listRooms(
    {},
    { page: 1, pageSize: 100 },
    { field: "name", direction: "ASC" },
  );
  return response.data
    .filter((room) => room.isActive)
    .map(buildRoomColorEntry);
};

/**
 * The preview is the application, not a picture of it.
 *
 * Everything in this panel is built from the same components and the same
 * calendar colour variables the real screens use, so it cannot show something
 * the product will not. That is also why it does not need its own copy of any
 * colour: the variables are already live on the document by the time this
 * renders, put there by `AppearanceContext` from the values being edited.
 */
function AppearancePreview() {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100 dark:border-zinc-800/50">
        <h2 className="text-sm text-gray-900 dark:text-white font-semibold">
          Preview
        </h2>
        <p className="text-xs text-gray-500 dark:text-zinc-400 mt-1">
          Live — the whole application is already showing these values. Nothing
          is saved until you press Save.
        </p>
      </div>

      <div className="px-4 py-4 space-y-4">
        <div className="space-y-1">
          <h1>Heading one</h1>
          <h3>Heading three</h3>
          <p className="text-sm text-gray-600 dark:text-zinc-300">
            Body text at the clinic&rsquo;s base size. The quick brown fox jumps
            over the lazy dog.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button type="button" size="sm">
            Primary
          </Button>
          <Button type="button" size="sm" variant="outline">
            Secondary
          </Button>
          <Input className="h-9 w-40" placeholder="Input field" readOnly />
        </div>

        <div className="rounded-md border border-gray-200 dark:border-zinc-800 overflow-hidden">
          <div className="px-3 py-2 bg-gray-50 dark:bg-zinc-900/40 text-[0.6875rem] uppercase tracking-wide text-gray-500 dark:text-zinc-400">
            Table row
          </div>
          <div className="px-3 flex items-center justify-between text-sm text-gray-700 dark:text-zinc-200 border-t border-gray-100 dark:border-zinc-800/50 h-[var(--density-row-height)]">
            <span>Anita Sharma</span>
            <span className="text-gray-500 dark:text-zinc-400">10:30 AM</span>
          </div>
        </div>

        <div>
          <p className="text-xs text-gray-500 dark:text-zinc-400 mb-2">
            Booking cards
          </p>
          <div className="space-y-2">
            <PreviewBookingCard
              name="Anita Sharma"
              detail="9:00 AM · OPD"
              statusColor="var(--cal-status-waiting)"
              visitColor="var(--cal-nature-new)"
              badgeLabel="Waiting"
              natureLabel="New"
            />
            <PreviewBookingCard
              name="Rahul Verma"
              detail="9:30 AM · Procedure"
              statusColor="var(--cal-status-engaged)"
              visitColor="var(--cal-nature-procedure)"
              badgeLabel="Engaged"
              natureLabel="Proc"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Built the way the calendar builds a card, not approximately like it — same
 * visit-type body and status strip from `buildCalendarCardStyle`, same
 * white-on-deep treatment, same translucent
 * chips. A preview that flattered the real thing would be worse than no
 * preview: it is here so somebody can judge a colour before saving it.
 */
function PreviewBookingCard({
  name,
  detail,
  statusColor,
  visitColor,
  badgeLabel,
  natureLabel,
}: {
  name: string;
  detail: string;
  statusColor: string;
  visitColor: string;
  badgeLabel: string;
  natureLabel: string;
}) {
  return (
    <div
      className="rounded-md border border-black/10 pl-2 pr-3 py-2 flex items-center gap-2"
      style={buildCalendarCardStyle(statusColor, visitColor)}
    >
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-white truncate">{name}</p>
        <p className="text-[0.6875rem] text-white/70 truncate">{detail}</p>
      </div>
      <span className="rounded border border-white/25 bg-white/15 px-1.5 py-0 text-[0.625rem] text-white">
        {natureLabel}
      </span>
      <span className="rounded bg-white/20 px-1.5 py-0 text-[0.625rem] text-white">
        {badgeLabel}
      </span>
    </div>
  );
}

export function AppearanceSettings() {
  const { isHeaderPinned, setIsHeaderPinned } = useTenantDashboardContext();
  // Saving needs the settings update permission; without it the page is
  // read-only, so the Reset / Save buttons are hidden.
  const { can } = useAuth();
  const canUpdateSettings = can("settings.general", "update");
  const { applySettings, previewSettings } = useAppearance();

  const [values, setValues] = useState<AppearanceFormValues>(
    buildDefaultAppearanceFormValues,
  );
  const [saved, setSaved] = useState<AppearanceFormValues>(
    buildDefaultAppearanceFormValues,
  );
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  // Incremented whenever `values` is replaced rather than edited, so each colour
  // row drops the raw hex text it was holding and adopts the new value.
  const [formVersion, setFormVersion] = useState(0);

  const isDirty = useMemo(
    () => !areAppearanceFormValuesEqual(values, saved),
    [values, saved],
  );

  useEffect(() => {
    let cancelled = false;

    settingsService
      .getAppearanceSettings()
      .then((record) => {
        if (cancelled) {
          return;
        }
        const next = toAppearanceFormValues(record);
        setValues(next);
        setSaved(next);
        setFormVersion((version) => version + 1);
      })
      .catch((error: unknown) => {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load appearance settings",
        );
      })
      .finally(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Paint the edited values over the live document — the preview panel is the
  // application itself, not a mock of it. Leaving the page hands control back to
  // what is actually saved, so an abandoned edit never follows the user to
  // another screen.
  useEffect(() => {
    if (isLoading) {
      return;
    }
    previewSettings(toAppearanceSettings(values));
  }, [values, isLoading, previewSettings]);

  useEffect(() => {
    return () => {
      previewSettings(null);
    };
  }, [previewSettings]);

  const patch = useCallback((next: Partial<AppearanceFormValues>) => {
    setValues((current) => ({ ...current, ...next }));
  }, []);

  const patchColor = useCallback(
    (
      group: "status" | "visitNature" | "doctor" | "room",
      key: string,
      next: string | null,
    ) => {
      setValues((current) => ({
        ...current,
        [group]: { ...current[group], [key]: next },
      }));
    },
    [],
  );

  // Clearing a doctor or room that had no saved colour is no change at all:
  // drop the key rather than send a `null` that would only make the form look
  // edited.
  const patchEntityColor = useCallback(
    (group: "doctor" | "room", id: string, next: string | null) => {
      if (next === null && !(id in saved[group])) {
        setValues((current) => {
          const map = { ...current[group] };
          delete map[id];
          return { ...current, [group]: map };
        });
        return;
      }
      patchColor(group, id, next);
    },
    [patchColor, saved],
  );

  const handleReset = useCallback(() => {
    setValues(saved);
    setFormVersion((version) => version + 1);
  }, [saved]);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    try {
      const record = await settingsService.updateAppearanceSettings(
        toAppearanceUpdatePayload(values),
      );
      const next = toAppearanceFormValues(record);
      setValues(next);
      setSaved(next);
      setFormVersion((version) => version + 1);
      // Promotes the preview to the saved state, so leaving this page no longer
      // reverts what was just saved.
      applySettings(toAppearanceSettings(next));
      toast.success("Appearance settings saved");
    } catch (error: unknown) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save appearance settings",
      );
    } finally {
      setIsSaving(false);
    }
  }, [applySettings, values]);

  return (
    <>
      <PageHeader
        title="Appearance"
        breadcrumbs={[{ label: "Administration" }, { label: "Appearance" }]}
        actions={[
          ...(canUpdateSettings
            ? [
              {
                label: "Reset",
                icon: RotateCcw,
                onClick: handleReset,
                variant: "outline" as const,
                disabled: !isDirty || isSaving,
              },
              {
                label: isSaving ? "Saving..." : "Save",
                icon: Save,
                onClick: () => void handleSave(),
                variant: "default" as const,
                disabled: isSaving || isLoading,
              },
            ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="p-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        <div className="space-y-4">
          <SectionCard
            icon={Type}
            title="Typography"
            description="The typeface and weights every screen in this clinic renders in. Fonts are served from this application, never from a third-party font service."
          >
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Font family
                </Label>
                <Select
                  value={values.fontFamily}
                  onValueChange={(next) =>
                    patch({ fontFamily: next as AppearanceFontFamily })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPEARANCE_FONT_FAMILIES.map((family) => (
                      <SelectItem key={family} value={family}>
                        {APPEARANCE_FONT_LABELS[family]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Heading weight
                </Label>
                <Select
                  value={String(values.headingWeight)}
                  onValueChange={(next) =>
                    patch({
                      headingWeight: Number(next) as AppearanceFontWeight,
                    })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPEARANCE_FONT_WEIGHTS.map((weight) => (
                      <SelectItem key={weight} value={String(weight)}>
                        {WEIGHT_LABELS[weight]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Body weight
                </Label>
                <Select
                  value={String(values.bodyWeight)}
                  onValueChange={(next) =>
                    patch({ bodyWeight: Number(next) as AppearanceFontWeight })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPEARANCE_FONT_WEIGHTS.map((weight) => (
                      <SelectItem key={weight} value={String(weight)}>
                        {WEIGHT_LABELS[weight]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            icon={Type}
            title="Scale & density"
            description="Base size drives everything: text, spacing and corner radii are all measured against it, so moving it rescales the whole interface rather than only the type."
          >
            <div className="grid sm:grid-cols-3 gap-4">
              <div>
                <Label
                  htmlFor="appearance-base-size"
                  className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                >
                  Base text size — {values.baseFontSize}px
                </Label>
                <input
                  id="appearance-base-size"
                  type="range"
                  min={APPEARANCE_BASE_FONT_SIZE_MIN}
                  max={APPEARANCE_BASE_FONT_SIZE_MAX}
                  step={1}
                  value={values.baseFontSize}
                  onChange={(event) =>
                    patch({ baseFontSize: Number(event.target.value) })
                  }
                  className="w-full accent-[var(--brand-primary)]"
                />
                <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-1">
                  Bounded so a full day still fits inside the calendar&rsquo;s
                  booking cards.
                </p>
              </div>

              <div>
                <Label
                  htmlFor="appearance-radius"
                  className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                >
                  Corner radius — {values.radius}px
                </Label>
                <input
                  id="appearance-radius"
                  type="range"
                  min={APPEARANCE_RADIUS_MIN}
                  max={APPEARANCE_RADIUS_MAX}
                  step={1}
                  value={values.radius}
                  onChange={(event) =>
                    patch({ radius: Number(event.target.value) })
                  }
                  className="w-full accent-[var(--brand-primary)]"
                />
              </div>

              <div>
                <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                  Density
                </Label>
                <Select
                  value={values.density}
                  onValueChange={(next) =>
                    patch({ density: next as AppearanceDensity })
                  }
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {APPEARANCE_DENSITIES.map((density) => (
                      <SelectItem key={density} value={density}>
                        {DENSITY_LABELS[density]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-1">
                  Compact tightens table rows without shrinking the text, so a
                  long list fits more of itself on screen.
                </p>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            icon={Palette}
            title="Calendar colours"
            description="What the OPD calendar reads by. A colour left on Default follows the application."
          >
            <ColorGroup
              title="Visit type"
              hint="The body of every booking card on the OPD and procedure calendars, and the New / F/U / Proc badge."
              entries={APPEARANCE_VISIT_NATURE_ENTRIES}
              carriesText
              values={values.visitNature}
              version={formVersion}
              onChange={(key, next) => patchColor("visitNature", key, next)}
            />

            <ColorGroup
              title="Booking status"
              hint="The wide strip down the left of every booking card, plus the counters above the calendars. OPD uses Scheduled, Confirmed, Waiting, Engaged, Cancelled, Not Available and Checked Out; a procedure sitting uses Scheduled, Pre-Op, Engaged, Cancelled, Not Available and Checked Out. Text and border shades are derived from whatever you choose."
              entries={APPEARANCE_STATUS_ENTRIES}
              carriesText={false}
              values={values.status}
              version={formVersion}
              onChange={(key, next) => patchColor("status", key, next)}
            />

            <EntityColorGroup
              title="Doctor column"
              hint="The colour of a doctor's column on the OPD calendar: the dot and count above it, and the doctor's mark on their bookings. Choose a doctor, then set their colour. A doctor left on Default keeps the colour the calendar gives them."
              noun="doctor"
              load={loadDoctorEntries}
              failedMessage="The doctor list could not be loaded. Doctor colours need access to OPD appointments."
              values={values.doctor}
              version={formVersion}
              onChange={(id, next) => patchEntityColor("doctor", id, next)}
            />

            <EntityColorGroup
              title="Procedure room column"
              hint="The colour of a room's column on the procedure calendar: the dot and count above it, and the room's mark on its bookings. Choose a room, then set its colour. A room left on Default uses the clinic's brand colour."
              noun="room"
              load={loadRoomEntries}
              failedMessage="The room list could not be loaded. Room colours need access to procedure rooms."
              values={values.room}
              version={formVersion}
              onChange={(id, next) => patchEntityColor("room", id, next)}
            />

          </SectionCard>
        </div>

        <div className="lg:sticky lg:top-4">
          <AppearancePreview />
        </div>
      </div>
    </>
  );
}
