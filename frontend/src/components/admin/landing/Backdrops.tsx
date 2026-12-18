import { useId } from "react";
import { MARKETING_PHOTOS } from "@/components/admin/landing/marketing-images";

/*
 * Decorative section backgrounds for the public site. All drawn in SVG/CSS so
 * they follow light and dark mode and the brand colour, weigh almost nothing,
 * and need no image files. Each fills its (relatively positioned) parent and
 * ignores the pointer.
 */

const wrap =
  "pointer-events-none absolute inset-0 overflow-hidden [contain:paint]";

/** Layered, slowly drifting hills with film grain: the hero/CTA "landscape". */
export function HillsBackdrop({ className = "" }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <div aria-hidden className={`${wrap} ${className}`}>
      <svg
        className="hills-pan absolute bottom-0 h-[78%]"
        viewBox="0 0 1440 520"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id={`${id}a`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" style={{ stopColor: "var(--hills-a)" }} />
            <stop offset="0.55" style={{ stopColor: "var(--hills-b)" }} />
            <stop offset="1" style={{ stopColor: "var(--hills-c)" }} />
          </linearGradient>
          <linearGradient id={`${id}b`} x1="1" y1="0" x2="0" y2="0">
            <stop offset="0" style={{ stopColor: "var(--hills-c)" }} />
            <stop offset="1" style={{ stopColor: "var(--hills-a)" }} />
          </linearGradient>
          <linearGradient id={`${id}f`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" style={{ stopColor: "var(--hills-fade)", stopOpacity: 0 }} />
            <stop offset="1" style={{ stopColor: "var(--hills-fade)", stopOpacity: 1 }} />
          </linearGradient>
          <filter id={`${id}n`} x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" />
            <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.55 0" />
          </filter>
        </defs>
        <g className="hills-layer hills-layer--1" opacity="0.55">
          <path
            fill={`url(#${id}a)`}
            d="M-80 250 C 160 150, 330 120, 520 190 S 860 330, 1060 220 S 1350 110, 1520 190 V 560 H-80 Z"
          />
        </g>
        <g className="hills-layer hills-layer--2" opacity="0.75">
          <path
            fill={`url(#${id}b)`}
            d="M-80 340 C 140 260, 300 250, 480 300 S 820 420, 1020 330 S 1340 250, 1520 320 V 560 H-80 Z"
          />
        </g>
        <g className="hills-layer hills-layer--3" opacity="0.9">
          <path
            fill={`url(#${id}a)`}
            d="M-80 430 C 180 370, 380 360, 560 400 S 900 480, 1120 410 S 1380 370, 1520 410 V 560 H-80 Z"
          />
        </g>
        <rect width="1440" height="520" fill={`url(#${id}f)`} />
        <rect
          width="1440"
          height="520"
          filter={`url(#${id}n)`}
          opacity="0.16"
          style={{ mixBlendMode: "overlay" }}
        />
      </svg>
    </div>
  );
}

/** Closed, wobbling contour lines, like a map's elevation rings. */
const TOPO_PATHS: string[] = Array.from({ length: 16 }, (_, k) => {
  const base = 40 + k * 26;
  const points: string[] = [];
  for (let i = 0; i <= 96; i++) {
    const t = (i / 96) * Math.PI * 2;
    const r =
      base *
      (1 +
        0.13 * Math.sin(3 * t + k * 0.35) +
        0.07 * Math.sin(5 * t - k * 0.2) +
        0.04 * Math.sin(8 * t + k));
    points.push(
      `${i === 0 ? "M" : "L"}${(500 + r * Math.cos(t) * 1.25).toFixed(1)} ${(
        500 +
        r * Math.sin(t)
      ).toFixed(1)}`,
    );
  }
  return `${points.join(" ")} Z`;
});

export function TopoBackdrop({
  className = "",
  side = "right",
}: {
  className?: string;
  side?: "left" | "right";
}) {
  return (
    <div aria-hidden className={`${wrap} ${className}`}>
      <svg
        className={`topo-spin absolute top-1/2 h-[140%] w-auto -translate-y-1/2 text-gray-900 ${
          side === "right" ? "right-[-18%]" : "left-[-18%]"
        }`}
        viewBox="0 0 1000 1000"
        fill="none"
        stroke="currentColor"
        strokeWidth="1"
        style={{
          opacity: 0.09,
          maskImage: "radial-gradient(closest-side, #000 40%, transparent)",
          WebkitMaskImage: "radial-gradient(closest-side, #000 40%, transparent)",
        }}
      >
        {TOPO_PATHS.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </svg>
    </div>
  );
}

/** Soft drifting colour, for sections that want warmth without a picture. */
export function MeshBackdrop({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden className={`${wrap} ${className}`}>
      <div className="mesh-blob mesh-blob--a" />
      <div className="mesh-blob mesh-blob--b" />
      <div className="mesh-blob mesh-blob--c" />
    </div>
  );
}

/** A faded dot matrix. */
export function DotsBackdrop({ className = "" }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={`${wrap} text-gray-900 ${className}`}
      style={{
        opacity: 0.16,
        backgroundImage:
          "radial-gradient(currentColor 1px, transparent 1.2px)",
        backgroundSize: "22px 22px",
        maskImage:
          "radial-gradient(ellipse 70% 80% at 50% 40%, #000 20%, transparent)",
        WebkitMaskImage:
          "radial-gradient(ellipse 70% 80% at 50% 40%, #000 20%, transparent)",
      }}
    />
  );
}

/* ── Healthcare artwork (public/marketing/*.svg, used as masks so it takes the
   colour of the surrounding text / brand and follows light and dark mode) ── */

export type MedicalArtKind = "pattern" | "ecg" | "skyline" | "dna";

export function MedicalArt({
  kind,
  className = "",
}: {
  kind: MedicalArtKind;
  className?: string;
}) {
  if (kind === "ecg") {
    return (
      <div aria-hidden className={`med-ecg ${className}`}>
        <div className="med-ecg__base" />
        <div className="med-ecg__pulse">
          <span className="med-ecg__spark" />
        </div>
      </div>
    );
  }
  if (kind === "dna") {
    return (
      <div aria-hidden className={`med-dna ${className}`}>
        <div className="med-dna__inner" />
      </div>
    );
  }
  return <div aria-hidden className={`med-${kind} ${className}`} />;
}

/**
 * A real photograph for a section, under a colour wash. Renders nothing until
 * a path is set for the slot in `marketing-images.ts`.
 */
export function PhotoBackdrop({
  slot,
  className = "",
}: {
  slot: keyof typeof MARKETING_PHOTOS;
  className?: string;
}) {
  const src = MARKETING_PHOTOS[slot];
  if (!src) return null;
  return (
    <div aria-hidden className={`${wrap} ${className}`}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        className="photo-backdrop__img absolute inset-0 h-full w-full object-cover"
      />
      <div className="photo-backdrop__wash absolute inset-0" />
    </div>
  );
}
