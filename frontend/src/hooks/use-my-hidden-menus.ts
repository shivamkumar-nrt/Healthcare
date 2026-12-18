"use client";

import { useEffect, useState } from "react";
import { MENU_VISIBILITY_CHANGED_EVENT } from "@/lib/menu-visibility";
import { menuVisibilityService } from "@/services/menu-visibility.service";

const STORAGE_PREFIX = "klinivate:hidden-menus:";
const EMPTY: ReadonlySet<string> = new Set();

function readCached(userId: string): ReadonlySet<string> {
  try {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + userId);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed)
      ? new Set(parsed.filter((item): item is string => typeof item === "string"))
      : EMPTY;
  } catch {
    return EMPTY;
  }
}

function writeCached(userId: string, items: string[]): void {
  try {
    window.localStorage.setItem(STORAGE_PREFIX + userId, JSON.stringify(items));
  } catch {
    // Storage blocked: the next load simply fetches again.
  }
}

/**
 * The menu entries hidden from the signed-in user's role.
 *
 * The last answer is cached per user so a reload does not flash the hidden
 * modules before the request returns. A failed request hides nothing: menu
 * visibility is cosmetic, and showing a permitted menu is the safe default.
 */
export function useMyHiddenMenus(
  userId: string | null | undefined,
): ReadonlySet<string> {
  // Tagged with the user it belongs to, so a sign-out or account switch never
  // shows the previous user's menus while the next answer is on its way.
  const [state, setState] = useState<{
    userId: string;
    items: ReadonlySet<string>;
  } | null>(null);

  useEffect(() => {
    if (!userId) return;

    let cancelled = false;
    const load = async (useCache: boolean) => {
      if (useCache) {
        const cached = readCached(userId);
        if (cached.size > 0) setState({ userId, items: cached });
      }
      try {
        const { hiddenItems } = await menuVisibilityService.getMine();
        if (cancelled) return;
        setState({ userId, items: new Set(hiddenItems) });
        writeCached(userId, hiddenItems);
      } catch {
        // Keep whatever is showing.
      }
    };

    void load(true);
    const onChanged = () => void load(false);
    window.addEventListener(MENU_VISIBILITY_CHANGED_EVENT, onChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(MENU_VISIBILITY_CHANGED_EVENT, onChanged);
    };
  }, [userId]);

  return userId && state?.userId === userId ? state.items : EMPTY;
}
