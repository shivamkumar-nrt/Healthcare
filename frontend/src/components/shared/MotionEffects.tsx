"use client";

import { useEffect } from "react";

/** Bordered, rounded surfaces that get the pointer-following spotlight. */
const CARD =
  ':is(div, article, li, section)[class*="border"][class*="rounded"]:not(button):not(input)';

/**
 * Pointer effects of the reference UI: a soft glow of the brand colour follows
 * the pointer over medium/large cards (sets --mx/--my and toggles .rd-spot-on).
 */
export function MotionEffects() {
  useEffect(() => {
    if (window.matchMedia?.("(hover: none)").matches) return;
    let current: HTMLElement | null = null;
    const clear = () => {
      current?.classList.remove("rd-spot-on");
      current = null;
    };
    const onMove = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest?.(CARD) as HTMLElement | null;
      const ok =
        card &&
        card.offsetWidth > 160 &&
        card.offsetHeight > 70 &&
        !card.closest("aside, header, nav")
          ? card
          : null;
      if (ok !== current) {
        clear();
        current = ok;
        current?.classList.add("rd-spot-on");
      }
      if (current) {
        const r = current.getBoundingClientRect();
        current.style.setProperty("--mx", `${e.clientX - r.left}px`);
        current.style.setProperty("--my", `${e.clientY - r.top}px`);
      }
    };
    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", clear);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", clear);
      clear();
    };
  }, []);
  return null;
}
