"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
} from "motion/react";

/** Edge of one grid box, in px. Lines and boxes share it so they line up. */
const CELL = 56;

const LINE = {
  light: "rgb(15 23 42 / 0.06)",
  dark: "rgb(255 255 255 / 0.07)",
  // Follows the surrounding text colour, so it suits light and dark mode.
  auto: "color-mix(in srgb, currentColor 8%, transparent)",
};
const BRAND_LINE = "color-mix(in srgb, var(--brand-primary) 55%, transparent)";

/**
 * How far the light reaches, in boxes, measured box-centre to pointer along
 * the grid (|dx| + |dy|). At 1.7 the box under the pointer is brightest, the
 * four beside it glow softly and the diagonal ones stay dark: a plus.
 */
const REACH = 1.7;

/** Brightness of a box whose centre is `dx`, `dy` boxes from the pointer. */
function plusLevel(dx: number, dy: number): number {
  const level = 1 - (Math.abs(dx) + Math.abs(dy)) / REACH;
  return level > 0 ? level : 0;
}

/**
 * Decorative hero backdrop: a faint box grid that lights up under the pointer.
 *
 * - the boxes around the pointer light up in a plus. Each box's brightness
 *   follows the pointer's distance to its centre every frame, so as the
 *   pointer crosses from one box to the next the light flows across instead
 *   of switching; boxes it leaves fade out softly;
 * - the grid lines near the pointer take the brand colour (a masked copy of
 *   the grid, so no per-line work);
 * - a soft glow follows the pointer.
 *
 * It listens on window instead of capturing events, so it never sits in front
 * of the hero's buttons. Pointer moves are batched to one update per frame
 * that writes inline opacity on the handful of boxes near the pointer:
 * nothing re-renders while the mouse moves. With reduced motion the glow
 * stays put.
 */
export function InteractiveGridBackground({
  tone = "auto",
}: {
  /** "dark" draws light lines and a stronger highlight, for dark sections;
   * "auto" (default) follows the page's text colour. */
  tone?: "light" | "dark" | "auto";
} = {}) {
  const maxOpacity = tone === "dark" ? 0.42 : 0.26;
  const layerRef = useRef<HTMLDivElement>(null);
  const cellsRef = useRef<HTMLDivElement>(null);
  const colsRef = useRef(0);
  const [grid, setGrid] = useState({ cols: 0, rows: 0 });
  const reduceMotion = useReducedMotion();

  const pointerX = useMotionValue(-1000);
  const pointerY = useMotionValue(-1000);
  const glowX = useSpring(pointerX, { stiffness: 140, damping: 22, mass: 0.6 });
  const glowY = useSpring(pointerY, { stiffness: 140, damping: 22, mass: 0.6 });

  useEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const observer = new ResizeObserver(([entry]) => {
      const cols = Math.ceil(entry.contentRect.width / CELL);
      const rows = Math.ceil(entry.contentRect.height / CELL);
      colsRef.current = cols;
      setGrid((prev) =>
        prev.cols === cols && prev.rows === rows ? prev : { cols, rows },
      );
    });
    observer.observe(layer);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    /** Boxes currently lit: index → opacity written. */
    let lit = new Map<number, number>();
    let pending: { x: number; y: number } | null = null;
    let frame = 0;

    const apply = (next: Map<number, number>) => {
      const cells = cellsRef.current?.children;
      if (!cells) return;
      for (const index of lit.keys()) {
        if (next.has(index)) continue;
        const cell = cells[index] as HTMLElement | undefined;
        if (!cell) continue;
        cell.style.transitionDuration = "600ms"; // let go softly
        cell.style.opacity = "0";
      }
      for (const [index, opacity] of next) {
        const cell = cells[index] as HTMLElement | undefined;
        if (!cell || lit.get(index) === opacity) continue;
        cell.style.transitionDuration = "120ms"; // follow closely
        cell.style.opacity = String(opacity);
      }
      lit = next;
    };

    const render = () => {
      frame = 0;
      if (!pending) {
        apply(new Map());
        return;
      }
      const cols = colsRef.current;
      const { x, y } = pending;
      // Pointer position in box units, measured from box centres.
      const gx = x / CELL - 0.5;
      const gy = y / CELL - 0.5;
      const baseCol = Math.round(gx);
      const baseRow = Math.round(gy);
      const next = new Map<number, number>();
      for (let row = baseRow - 2; row <= baseRow + 2; row++) {
        for (let col = baseCol - 2; col <= baseCol + 2; col++) {
          if (row < 0 || col < 0 || col >= cols) continue;
          const level = plusLevel(col - gx, row - gy);
          if (level <= 0) continue;
          // Round so tiny pointer moves do not rewrite every box.
          next.set(
            row * cols + col,
            Math.round(level * maxOpacity * 100) / 100,
          );
        }
      }
      apply(next);
    };

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(render);
    };

    const onMove = (event: PointerEvent) => {
      const layer = layerRef.current;
      if (!layer) return;
      const rect = layer.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      const inside = x >= 0 && y >= 0 && x < rect.width && y < rect.height;

      layer.style.setProperty("--spot", inside ? "1" : "0");
      pending = inside ? { x, y } : null;
      schedule();
      if (!inside) return;

      layer.style.setProperty("--mx", `${x}px`);
      layer.style.setProperty("--my", `${y}px`);
      if (!reduceMotion) {
        pointerX.set(x);
        pointerY.set(y);
      }
    };

    const onLeave = () => {
      layerRef.current?.style.setProperty("--spot", "0");
      pending = null;
      schedule();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    document.documentElement.addEventListener("mouseleave", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      document.documentElement.removeEventListener("mouseleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [reduceMotion, pointerX, pointerY, maxOpacity]);

  const gridLines = (color: string) =>
    `linear-gradient(to right, ${color} 1px, transparent 1px), linear-gradient(to bottom, ${color} 1px, transparent 1px)`;

  const fadeEdges =
    "radial-gradient(ellipse 85% 75% at 50% 35%, black 35%, transparent 100%)";
  const spotlight =
    "radial-gradient(240px circle at var(--mx) var(--my), black, transparent 100%)";

  return (
    <div
      ref={layerRef}
      aria-hidden
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={
        { "--mx": "-999px", "--my": "-999px", "--spot": 0 } as CSSProperties
      }
    >
      {/* faint base grid */}
      <div
        className="absolute inset-0"
        style={{
          backgroundImage: gridLines(LINE[tone]),
          backgroundSize: `${CELL}px ${CELL}px`,
          maskImage: fadeEdges,
          WebkitMaskImage: fadeEdges,
        }}
      />

      {/* Render-style ambient light: a brand-coloured copy of the grid, shown
          only through a large radial mask that drifts slowly across it, so the
          lines appear to catch light as it passes. Only the mask moves, which
          keeps the lines aligned with the boxes and pointer glow. */}
      <div
        className="hero-grid-sweep absolute inset-0"
        style={{
          backgroundImage: gridLines(
            tone === "dark"
              ? "color-mix(in srgb, var(--brand-primary) 60%, transparent)"
              : "color-mix(in srgb, var(--brand-primary) 38%, transparent)",
          ),
          backgroundSize: `${CELL}px ${CELL}px`,
        }}
      />

      {/* boxes that light up in a plus around the pointer */}
      <div
        ref={cellsRef}
        className="absolute left-0 top-0 grid"
        style={{
          gridTemplateColumns: `repeat(${grid.cols}, ${CELL}px)`,
          gridAutoRows: `${CELL}px`,
        }}
      >
        {Array.from({ length: grid.cols * grid.rows }, (_, i) => (
          <div
            key={i}
            className="opacity-0 transition-opacity ease-out"
            style={{ backgroundColor: "var(--brand-primary)" }}
          />
        ))}
      </div>

      {/* brand-coloured grid lines around the pointer */}
      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{
          opacity: "var(--spot)",
          backgroundImage: gridLines(BRAND_LINE),
          backgroundSize: `${CELL}px ${CELL}px`,
          maskImage: spotlight,
          WebkitMaskImage: spotlight,
        }}
      />

      {/* soft glow trailing the pointer */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{ opacity: "var(--spot)" }}
      >
        <motion.div
          className="absolute left-0 top-0 -ml-[220px] -mt-[220px] h-[440px] w-[440px] rounded-full blur-3xl"
          style={{
            x: glowX,
            y: glowY,
            opacity: tone === "dark" ? 0.3 : 0.16,
            background:
              "radial-gradient(closest-side, var(--brand-primary), transparent)",
          }}
        />
      </div>
    </div>
  );
}
