'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { apiGetSafe } from './http';
import {
  applyPharmacyAppearance,
  normalizePharmacyAppearance,
  pharmacyAppearanceVariables,
  type PharmacyAppearance,
} from './pharmacyAppearance';
import {
  FALLBACK_IDENTITY,
  toBrandIdentity,
  type BrandingPayload,
  type TenantBrandIdentity,
} from './brandIdentity';

type ThemeMode = 'dark' | 'light';

interface ThemeContextType {
  theme: ThemeMode;
  toggleTheme: () => void;
  setTheme: (theme: ThemeMode) => void;
  /**
   * The clinic's own name and mark, from the same call that carries its
   * colours. Falls back to the product's identity rather than to a customer's.
   */
  identity: TenantBrandIdentity;
  /** The pharmacy's saved colours and type (Settings › Appearance). */
  appearance: PharmacyAppearance | null;
  /** Replaces the saved appearance after a save, so the app repaints at once. */
  setAppearance: (appearance: PharmacyAppearance) => void;
  /**
   * Paints an unsaved draft for live preview; `null` goes back to the saved
   * appearance. Only the settings screen calls this.
   */
  previewAppearance: (draft: PharmacyAppearance | null) => void;
}

const STORAGE_KEY = 'TW_ERP_THEME';

const ThemeContext = createContext<ThemeContextType>({
  theme: 'dark',
  toggleTheme: () => {},
  setTheme: () => {},
  identity: FALLBACK_IDENTITY,
  appearance: null,
  setAppearance: () => {},
  previewAppearance: () => {},
});

function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  root.classList.toggle('light', mode === 'light');
  root.classList.toggle('dark', mode !== 'light');
}

function readStoredTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    // Light unless the operator asked for dark. The tenant frontend defaults to
    // light, and a counter that opens dark beside an EMR that opens light reads
    // as a different product rather than the same one.
    return saved === 'dark' ? 'dark' : 'light';
  } catch {
    // A locked-down browser profile just gets the default.
    return 'light';
  }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  // Read lazily rather than in an effect: the initial value is known on the
  // first client render, so there is no flash of the wrong theme and no
  // second render to correct it. The server renders `light`, which is the
  // markup's own default.
  const [theme, setThemeState] = useState<ThemeMode>(() =>
    typeof window === 'undefined' ? 'light' : readStoredTheme(),
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  /**
   * The clinic's name and mark — identity only.
   *
   * Its colours are no longer applied here: since 23-11-2026 the pharmacy has
   * its own colours and type (below), independent of the EMR's branding.
   * Public and tenant-resolved, so the sign-in screen shows the clinic's name.
   */
  const [branding, setBranding] = useState<BrandingPayload | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await apiGetSafe<BrandingPayload | null>('/settings/branding/public', null);
      if (!cancelled) setBranding(result);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const identity = useMemo(() => toBrandIdentity(branding), [branding]);

  /**
   * The pharmacy's own colours, typeface and text size, from the pharmacy
   * module — not the EMR's Settings › Branding / › Appearance, which no longer
   * style this app. Public and tenant-resolved, so the sign-in screen already
   * wears them. `apiGetSafe` degrades to null, which leaves the stylesheet's
   * defaults in place; a failed call must not leave the counter unusable.
   */
  const [appearance, setAppearance] = useState<PharmacyAppearance | null>(null);
  const [draft, setDraft] = useState<PharmacyAppearance | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await apiGetSafe<unknown>('/pharmacy/appearance/public', null);
      if (!cancelled && result) setAppearance(normalizePharmacyAppearance(result));
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Re-derived on every theme change, because the readable variants are
  // measured against the canvas they sit on, and the canvas, text and bar
  // colours are light-theme choices.
  useEffect(() => {
    applyPharmacyAppearance(pharmacyAppearanceVariables(draft ?? appearance, theme));
  }, [appearance, draft, theme]);

  const saveAppearance = useCallback((next: PharmacyAppearance) => {
    setAppearance(next);
    setDraft(null);
  }, []);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    try {
      window.localStorage.setItem(STORAGE_KEY, mode);
    } catch {
      // The preference is lost on reload; nothing else breaks.
    }
  }, []);

  const value = useMemo<ThemeContextType>(
    () => ({
      theme,
      setTheme,
      toggleTheme: () => setTheme(theme === 'dark' ? 'light' : 'dark'),
      identity,
      appearance,
      setAppearance: saveAppearance,
      previewAppearance: setDraft,
    }),
    [theme, setTheme, identity, appearance, saveAppearance],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);

/** The clinic's own name and mark, for any chrome that paints them. */
export const useBrandIdentity = (): TenantBrandIdentity =>
  useContext(ThemeContext).identity;
