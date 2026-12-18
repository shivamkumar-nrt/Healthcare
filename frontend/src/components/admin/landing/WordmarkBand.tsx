"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { useTheme } from "@/contexts/ThemeContext";
import { MedicalArt } from "@/components/admin/landing/Backdrops";

/** Colour of letter `index` of `count`, blended along the three brand stops. */
function letterColor(index: number, count: number): string {
  const t = count <= 1 ? 0 : index / (count - 1);
  return t < 0.5
    ? `color-mix(in srgb, var(--wm-b) ${(t * 200).toFixed(0)}%, var(--wm-a))`
    : `color-mix(in srgb, var(--wm-c) ${((t - 0.5) * 200).toFixed(0)}%, var(--wm-b))`;
}

/**
 * The platform's name, set huge above the footer. Each letter rises out of a
 * blur one after another when the band scrolls into view, then keeps a slow
 * wave going; hovering a letter lifts it. An ECG trace runs behind the name.
 */
export function WordmarkBand() {
  const { appName } = useTheme();
  const ref = useRef<HTMLElement>(null);
  const name = appName.trim() || "HIMS";
  const chars = Array.from(name);
  const size = `clamp(3rem, ${Math.min(17, 138 / Math.max(chars.length, 4))}vw, 14rem)`;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) el.dataset.wm = "in";
        // Stop the endless wave while the band is far off screen.
        el.toggleAttribute("data-offscreen", !entry.isIntersecting);
      },
      { rootMargin: "0px 0px 8% 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section
      ref={ref}
      data-wm="pending"
      aria-label={name}
      className="wordmark-band relative overflow-hidden border-t border-gray-100 py-20 sm:py-28"
    >
      <MedicalArt kind="ecg" className="med-ecg--wordmark" />
      <div aria-hidden className="relative select-none text-center">
        <div
          className="wm-line mx-auto mb-8 h-px max-w-xs bg-gray-300"
        />
        <p
          className="whitespace-nowrap font-medium leading-[0.95] tracking-[-0.05em]"
          style={{ fontSize: size }}
        >
          {chars.map((ch, i) => (
            <span
              key={i}
              className="wm-char"
              style={
                {
                  "--c": i,
                  color: letterColor(i, chars.length),
                } as CSSProperties
              }
            >
              {ch === " " ? "\u00A0" : ch}
            </span>
          ))}
        </p>
        <p className="mt-8 text-sm uppercase tracking-[0.12em] text-gray-500">
          One patient record · Every department
        </p>
      </div>
    </section>
  );
}
