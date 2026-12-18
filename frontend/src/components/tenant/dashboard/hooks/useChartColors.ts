"use client";

import { useState, useEffect } from "react";

/**
 * Hook that returns dark-mode-aware colors for recharts components.
 * Recharts uses SVG attributes (stroke, fill) which cannot be styled
 * with Tailwind's dark: prefix — so we must detect dark mode in JS
 * and pass the right hex values.
 */
export function useChartColors() {
  const [isDark, setIsDark] = useState(() =>
    typeof document !== "undefined"
      ? document.documentElement.classList.contains("dark")
      : false
  );

  useEffect(() => {
    const el = document.documentElement;
    const update = () => setIsDark(el.classList.contains("dark"));

    // Watch for class changes on <html>
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.attributeName === "class") {
          update();
          break;
        }
      }
    });
    observer.observe(el, { attributes: true });
    update(); // sync on mount
    return () => observer.disconnect();
  }, []);

  return {
    isDark,
    grid: isDark ? "#27272a" : "#e5e7eb",       // zinc-800 / gray-200
    axis: isDark ? "#71717a" : "#9ca3af",        // zinc-500 / gray-400
    tickFill: isDark ? "#a1a1aa" : "#9ca3af",    // zinc-400 / gray-400
    tooltip: {
      bg: isDark ? "#18181b" : "#ffffff",        // zinc-900 / white
      border: isDark ? "#3f3f46" : "#e5e7eb",    // zinc-700 / gray-200
      text: isDark ? "#fafafa" : "#111827",       // zinc-50 / gray-900
      label: isDark ? "#fafafa" : "#111827",
    },
  };
}



