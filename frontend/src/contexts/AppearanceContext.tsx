"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  APPEARANCE_USER_FONT_SCALE_DEFAULT,
  buildAppearanceCssVariables,
  buildDefaultAppearanceSettings,
  resolveEffectiveFontSize,
  type AppearanceSettings,
} from "@/lib/appearance";

/**
 * Applies the clinic's typography and calendar colours to the live document.
 *
 * The server has already written these variables into a `<style>` block in the
 * head, so the first paint is correct and this provider changes nothing on
 * load. What it adds is the second half of the loop: when the settings page
 * saves — or moves a slider — the same variables are rewritten on the root
 * element, and every screen repaints without a reload. That is the pattern
 * `ThemeContext` already uses for the brand palette, kept separate here because
 * appearance has a preview mode and a per-user override that branding does not.
 */

type AppearanceContextValue = {
  settings: AppearanceSettings;
  /** Percentage of the clinic base size for the signed-in user. */
  userFontScale: number;
  /**
   * The px value `1rem` currently resolves to — the clinic's base size with
   * this user's zoom already applied and clamped.
   *
   * Exposed because a handful of screens lay themselves out with arithmetic
   * rather than with CSS. The OPD calendar is the one that matters: it computes
   * every slot frame, card height and the "now" line in absolute pixels, so
   * without this number those stay 40px tall while the text inside them grows
   * and a booking gets clipped. Reading it here rather than from
   * `getComputedStyle` keeps it exact and avoids a layout read on every render.
   */
  rootFontSize: number;
  /** Replaces the saved settings and repaints — call after a successful save. */
  applySettings: (settings: AppearanceSettings) => void;
  applyUserFontScale: (scale: number) => void;
  /**
   * Paints unsaved values over the document, for the settings page's live
   * preview. Passing `null` restores whatever is actually saved.
   */
  previewSettings: (settings: AppearanceSettings | null) => void;
};

const AppearanceContext = createContext<AppearanceContextValue | undefined>(
  undefined,
);

export function AppearanceProvider({
  children,
  initialSettings,
  initialUserFontScale = APPEARANCE_USER_FONT_SCALE_DEFAULT,
}: {
  children: ReactNode;
  initialSettings?: AppearanceSettings | null;
  initialUserFontScale?: number;
}) {
  const [settings, setSettings] = useState<AppearanceSettings>(
    () => initialSettings ?? buildDefaultAppearanceSettings(),
  );
  const [userFontScale, setUserFontScale] = useState<number>(
    initialUserFontScale,
  );
  const [preview, setPreview] = useState<AppearanceSettings | null>(null);

  // What this provider last wrote. Kept so a variable that stops being set —
  // a clinic clearing a colour back to the default — is removed from the
  // element rather than left behind as a stale inline override that the
  // stylesheet can no longer win against.
  const appliedKeys = useRef<string[]>([]);
  // The head block the server rendered is correct for the first paint, so
  // rewriting it on mount would be work that changes nothing. Skipped once.
  const hasHydrated = useRef(false);

  const effective = preview ?? settings;
  const rootFontSize = resolveEffectiveFontSize(
    effective.typography.baseFontSize,
    userFontScale,
  );

  useEffect(() => {
    if (!hasHydrated.current) {
      hasHydrated.current = true;
      return;
    }

    const variables = buildAppearanceCssVariables(effective, userFontScale);
    const root = document.documentElement;

    for (const key of appliedKeys.current) {
      if (!(key in variables)) {
        root.style.removeProperty(key);
      }
    }
    for (const [key, value] of Object.entries(variables)) {
      root.style.setProperty(key, value);
    }
    appliedKeys.current = Object.keys(variables);
  }, [effective, userFontScale]);

  const applySettings = useCallback((next: AppearanceSettings) => {
    setPreview(null);
    setSettings(next);
  }, []);

  const applyUserFontScale = useCallback((scale: number) => {
    setUserFontScale(scale);
  }, []);

  const previewSettings = useCallback((next: AppearanceSettings | null) => {
    setPreview(next);
  }, []);

  const value = useMemo<AppearanceContextValue>(
    () => ({
      settings,
      userFontScale,
      rootFontSize,
      applySettings,
      applyUserFontScale,
      previewSettings,
    }),
    [
      settings,
      userFontScale,
      rootFontSize,
      applySettings,
      applyUserFontScale,
      previewSettings,
    ],
  );

  return (
    <AppearanceContext.Provider value={value}>
      {children}
    </AppearanceContext.Provider>
  );
}

export function useAppearance(): AppearanceContextValue {
  const context = useContext(AppearanceContext);
  if (context === undefined) {
    throw new Error("useAppearance must be used within an AppearanceProvider");
  }
  return context;
}
