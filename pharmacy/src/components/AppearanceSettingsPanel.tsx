'use client';

import React, { useEffect, useState } from 'react';
import { Palette, RotateCcw, Type } from 'lucide-react';
import { Field, FormGrid, FormSection, Segmented, buttonClass, inputClass } from '@/components/ui/form';
import { Select } from '@/components/ui/Select';
import { apiPatch } from '@/lib/http';
import {
  PHARMACY_COLOUR_DEFAULTS,
  PHARMACY_FONT_SIZE_DEFAULT,
  PHARMACY_FONT_SIZE_MAX,
  PHARMACY_FONT_SIZE_MIN,
  PHARMACY_RADIUS_DEFAULT,
  PHARMACY_RADIUS_MAX,
  PHARMACY_RADIUS_MIN,
  emptyPharmacyAppearance,
  isHexColour,
  normalizePharmacyAppearance,
  type PharmacyAppearance,
  type PharmacyColourKey,
} from '@/lib/pharmacyAppearance';
import { useTheme } from '@/lib/themeContext';
import { useToast } from '@/lib/toast';

/**
 * Settings › Appearance: the pharmacy app's own colours, typeface and text
 * size (23-11-2026). Independent of the EMR — nothing here changes the EMR,
 * and the EMR's branding no longer changes this app. Every change previews
 * live; leaving without saving puts the saved look back.
 */

const COLOUR_FIELDS: Array<{ key: PharmacyColourKey; label: string }> = [
  { key: 'primary', label: 'Primary' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'accent', label: 'Accent' },
  { key: 'background', label: 'Page background' },
  { key: 'text', label: 'Text' },
  { key: 'sidebar', label: 'Sidebar' },
  { key: 'topbar', label: 'Top bar' },
];

const FONT_OPTIONS = [
  // Unset is the design's Inter, so Inter is the default entry, not a second one.
  { value: 'system', label: 'Inter (default)' },
  { value: 'poppins', label: 'Poppins' },
  { value: 'ibm-plex-sans', label: 'IBM Plex Sans' },
  { value: 'roboto', label: 'Roboto' },
  { value: 'open-sans', label: 'Open Sans' },
  { value: 'work-sans', label: 'Work Sans' },
  { value: 'nunito-sans', label: 'Nunito Sans' },
  { value: 'source-sans-3', label: 'Source Sans 3' },
];

const WEIGHT_OPTIONS = [
  { value: '300', label: 'Light (300)' },
  { value: '400', label: 'Regular (400)' },
  { value: '500', label: 'Medium (500)' },
  { value: '600', label: 'Semibold (600)' },
  { value: '700', label: 'Bold (700)' },
];

const DENSITY_OPTIONS = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
] as const;

function ColourField({
  label,
  value,
  fallback,
  disabled,
  onChange,
}: {
  label: string;
  value: string | null;
  fallback: string;
  disabled: boolean;
  onChange: (value: string | null) => void;
}) {
  // What is typed, kept apart from the stored value so a half-typed hex does
  // not reset the colour on every keystroke.
  const [text, setText] = useState(value ?? '');
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(value ?? '');
  }
  const invalid = text.trim() !== '' && !isHexColour(text.trim());

  return (
    <Field label={label} error={invalid ? 'Use a colour like #1d63ed.' : undefined}>
      <div className="flex items-center gap-2">
        <input
          type="color"
          aria-label={`${label} colour`}
          disabled={disabled}
          value={value ?? fallback}
          onChange={(event) => onChange(event.target.value.toLowerCase())}
          className="h-9 w-11 shrink-0 cursor-pointer rounded-lg border border-border bg-card p-1 disabled:cursor-not-allowed"
        />
        <input
          type="text"
          disabled={disabled}
          value={text}
          placeholder={fallback}
          maxLength={7}
          onChange={(event) => {
            const next = event.target.value;
            setText(next);
            if (next.trim() === '') onChange(null);
            else if (isHexColour(next.trim())) onChange(next.trim().toLowerCase());
          }}
          className={`${inputClass} font-mono uppercase placeholder:normal-case`}
        />
        <button
          type="button"
          title="Default"
          aria-label={`${label}: default`}
          disabled={disabled || value === null}
          onClick={() => onChange(null)}
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
        >
          <RotateCcw className="h-4 w-4 shrink-0" />
        </button>
      </div>
    </Field>
  );
}

export default function AppearanceSettingsPanel({ canEdit }: { canEdit: boolean }) {
  const toast = useToast();
  const { appearance, setAppearance, previewAppearance } = useTheme();
  const saved = appearance ?? emptyPharmacyAppearance();
  const [draft, setDraft] = useState<PharmacyAppearance>(saved);
  const [isSaving, setIsSaving] = useState(false);
  // The saved look can arrive after the tab opens; follow it while nothing
  // has been edited yet.
  const [seenSaved, setSeenSaved] = useState(saved);
  if (JSON.stringify(saved) !== JSON.stringify(seenSaved)) {
    if (JSON.stringify(draft) === JSON.stringify(seenSaved)) setDraft(saved);
    setSeenSaved(saved);
  }

  // Live preview of the draft; the saved look comes back on leaving the tab.
  useEffect(() => {
    previewAppearance(draft);
  }, [draft, previewAppearance]);
  useEffect(() => () => previewAppearance(null), [previewAppearance]);

  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);

  const setColour = (key: PharmacyColourKey, value: string | null) =>
    setDraft((prev) => ({ ...prev, colors: { ...prev.colors, [key]: value } }));
  const setType = <K extends keyof PharmacyAppearance['typography']>(
    key: K,
    value: PharmacyAppearance['typography'][K],
  ) => setDraft((prev) => ({ ...prev, typography: { ...prev.typography, [key]: value } }));

  const numberOrNull = (raw: string, min: number, max: number): number | null => {
    if (raw.trim() === '') return null;
    const value = Number(raw);
    return Number.isFinite(value) ? Math.min(Math.max(value, min), max) : null;
  };

  const save = async () => {
    setIsSaving(true);
    try {
      const result = await apiPatch<unknown>('/pharmacy/appearance', draft);
      const next = normalizePharmacyAppearance(result);
      setAppearance(next);
      setDraft(next);
      toast.success('Appearance saved.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The appearance could not be saved.');
    } finally {
      setIsSaving(false);
    }
  };

  const t = draft.typography;

  return (
    <div className="space-y-5">
      <FormSection title="Colours" icon={Palette}>
        <FormGrid columns={3}>
          {COLOUR_FIELDS.map(({ key, label }) => (
            <ColourField
              key={key}
              label={label}
              value={draft.colors[key]}
              fallback={PHARMACY_COLOUR_DEFAULTS[key]}
              disabled={!canEdit}
              onChange={(value) => setColour(key, value)}
            />
          ))}
        </FormGrid>
      </FormSection>

      <FormSection title="Text & font" icon={Type}>
        <FormGrid columns={3}>
          <Field label="Font">
            <Select
              value={t.fontFamily && t.fontFamily !== 'inter' ? t.fontFamily : 'system'}
              onChange={(value) => setType('fontFamily', value === 'system' ? null : value)}
              options={FONT_OPTIONS}
              disabled={!canEdit}
              aria-label="Font"
            />
          </Field>
          <Field label="Text size (px)">
            <input
              type="number"
              step="0.5"
              min={PHARMACY_FONT_SIZE_MIN}
              max={PHARMACY_FONT_SIZE_MAX}
              disabled={!canEdit}
              value={t.baseFontSize ?? ''}
              placeholder={String(PHARMACY_FONT_SIZE_DEFAULT)}
              onChange={(event) =>
                setType('baseFontSize', numberOrNull(event.target.value, PHARMACY_FONT_SIZE_MIN, PHARMACY_FONT_SIZE_MAX))
              }
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Corner radius (px)">
            <input
              type="number"
              step="1"
              min={PHARMACY_RADIUS_MIN}
              max={PHARMACY_RADIUS_MAX}
              disabled={!canEdit}
              value={t.radius ?? ''}
              placeholder={String(PHARMACY_RADIUS_DEFAULT)}
              onChange={(event) =>
                setType('radius', numberOrNull(event.target.value, PHARMACY_RADIUS_MIN, PHARMACY_RADIUS_MAX))
              }
              className={`${inputClass} tabular-nums`}
            />
          </Field>
          <Field label="Heading weight">
            <Select
              value={String(t.headingWeight ?? 500)}
              onChange={(value) => setType('headingWeight', value === '500' ? null : Number(value))}
              options={WEIGHT_OPTIONS}
              searchable={false}
              disabled={!canEdit}
              aria-label="Heading weight"
            />
          </Field>
          <Field label="Body text weight">
            <Select
              value={String(t.bodyWeight ?? 400)}
              onChange={(value) => setType('bodyWeight', value === '400' ? null : Number(value))}
              options={WEIGHT_OPTIONS}
              searchable={false}
              disabled={!canEdit}
              aria-label="Body text weight"
            />
          </Field>
          <Field label="Density">
            <Segmented
              ariaLabel="Density"
              options={DENSITY_OPTIONS}
              value={(t.density as 'comfortable' | 'compact' | null) ?? 'comfortable'}
              onChange={(value) => canEdit && setType('density', value === 'comfortable' ? null : value)}
            />
          </Field>
        </FormGrid>
      </FormSection>

      {canEdit && (
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => setDraft(emptyPharmacyAppearance())}
            className={buttonClass.secondary}
          >
            <RotateCcw className="h-4 w-4" /> Reset all
          </button>
          <button type="button" onClick={() => setDraft(saved)} disabled={!dirty} className={buttonClass.ghost}>
            Discard
          </button>
          <button type="button" onClick={save} disabled={!dirty || isSaving} className={buttonClass.primary}>
            {isSaving ? 'Saving…' : 'Save'}
          </button>
        </div>
      )}
    </div>
  );
}
