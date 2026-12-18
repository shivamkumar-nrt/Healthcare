"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Type } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { useAppearance } from "@/contexts/AppearanceContext";
import {
  APPEARANCE_BASE_FONT_SIZE_DEFAULT,
  APPEARANCE_USER_FONT_SCALE_DEFAULT,
  APPEARANCE_USER_FONT_SCALE_MAX,
  APPEARANCE_USER_FONT_SCALE_MIN,
  resolveEffectiveFontSize,
} from "@/lib/appearance";
import { settingsService } from "@/services/settings.service";

/**
 * One person's text size, on top of the clinic-wide setting.
 *
 * Saved against the account rather than kept in browser storage, which is where
 * this application keeps its other personal display state. The people who reach
 * for this are the ones for whom the clinic's default is hard to read, and they
 * work across the consulting-room machine, the front desk and their own laptop;
 * a per-device preference would ask them to find this page again on each one.
 *
 * Deliberately a multiplier, not an absolute size. The clinic still decides the
 * house size, so raising it later moves this person's screen with it instead of
 * leaving them pinned to a number they set months ago.
 */
export function UserDisplayPreferenceCard() {
  const { userFontScale, applyUserFontScale } = useAppearance();

  const [scale, setScale] = useState<number>(userFontScale);
  const [savedScale, setSavedScale] = useState<number>(userFontScale);
  const [baseFontSize, setBaseFontSize] = useState<number>(
    APPEARANCE_BASE_FONT_SIZE_DEFAULT,
  );
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;

    settingsService
      .getUserAppearancePreference()
      .then((preference) => {
        if (cancelled) {
          return;
        }
        setScale(preference.fontScale);
        setSavedScale(preference.fontScale);
        setBaseFontSize(preference.baseFontSize);
      })
      .catch(() => {
        // A display preference is not worth an error toast on a page the user
        // opened to read something else; the control simply shows the value the
        // document is already rendering at.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  // Applied as it moves, and put back if the page is left without saving —
  // choosing a text size you cannot see the effect of is not a choice.
  useEffect(() => {
    applyUserFontScale(scale);
  }, [scale, applyUserFontScale]);

  useEffect(() => {
    return () => {
      applyUserFontScale(savedScale);
    };
  }, [applyUserFontScale, savedScale]);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    try {
      const preference =
        await settingsService.updateUserAppearancePreference(scale);
      setScale(preference.fontScale);
      setSavedScale(preference.fontScale);
      setBaseFontSize(preference.baseFontSize);
      toast.success("Display preference saved");
    } catch (error: unknown) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Failed to save display preference",
      );
    } finally {
      setIsSaving(false);
    }
  }, [scale]);

  const effective = resolveEffectiveFontSize(baseFontSize, scale);
  const isDirty = scale !== savedScale;

  return (
    <div className="grid md:grid-cols-[280px_1fr] gap-4 md:gap-8 px-4 md:px-6 py-4 md:py-6 items-start border-b border-gray-200 dark:border-zinc-800">
      <div>
        <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1 flex items-center gap-2">
          <Type className="h-4 w-4 text-[var(--brand-primary)]" />
          Your display
        </h3>
        <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
          Adjust the text size for your account only. It follows you to any
          device you sign in on, and moves with the clinic&rsquo;s own setting if
          that changes.
        </p>
      </div>

      <div className="space-y-3 max-w-md">
        <div>
          <Label
            htmlFor="user-font-scale"
            className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
          >
            Text size — {scale}%
          </Label>
          <input
            id="user-font-scale"
            type="range"
            min={APPEARANCE_USER_FONT_SCALE_MIN}
            max={APPEARANCE_USER_FONT_SCALE_MAX}
            step={5}
            value={scale}
            onChange={(event) => setScale(Number(event.target.value))}
            className="w-full accent-[var(--brand-primary)]"
          />
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-400 mt-1">
            Clinic default {baseFontSize}px — you read at {effective}px.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!isDirty || isSaving}
            onClick={() => void handleSave()}
          >
            {isSaving ? "Saving..." : "Save"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={scale === APPEARANCE_USER_FONT_SCALE_DEFAULT}
            onClick={() => setScale(APPEARANCE_USER_FONT_SCALE_DEFAULT)}
          >
            Use clinic default
          </Button>
        </div>
      </div>
    </div>
  );
}
