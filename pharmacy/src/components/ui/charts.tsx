'use client';

import React, { useState } from 'react';

/**
 * Two small charts for the dashboard, drawn as SVG so the app takes on no
 * chart library. Colours are passed in as CSS colours (tokens welcome).
 */

export interface DonutPart {
  label: string;
  value: number;
  color: string;
}

/** A ring split by value, with the hovered (or largest) part named in the hole. */
export function Donut({
  parts,
  size = 160,
  thickness = 22,
  format = (value: number) => String(value),
  emptyLabel = 'No data',
}: {
  parts: readonly DonutPart[];
  size?: number;
  thickness?: number;
  format?: (value: number) => string;
  emptyLabel?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = parts.filter((part) => part.value > 0);
  const total = shown.reduce((sum, part) => sum + part.value, 0);
  const radius = (size - thickness) / 2;
  const circumference = 2 * Math.PI * radius;
  const centre = size / 2;

  let offset = 0;
  const focus = hover ?? (shown.length ? 0 : null);
  const focused = focus !== null ? shown[focus] : null;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={shown.map((part) => `${part.label} ${format(part.value)}`).join(', ') || emptyLabel}
    >
      <circle cx={centre} cy={centre} r={radius} fill="none" stroke="var(--muted)" strokeWidth={thickness} />
      {total > 0 &&
        shown.map((part, index) => {
          const length = (part.value / total) * circumference;
          // A hairline gap between parts, unless there is only one.
          const gap = shown.length > 1 ? Math.min(2, length / 4) : 0;
          const dash = `${Math.max(0, length - gap)} ${circumference - Math.max(0, length - gap)}`;
          const circle = (
            <circle
              key={part.label}
              cx={centre}
              cy={centre}
              r={radius}
              fill="none"
              stroke={part.color}
              // A fixed width: growing it on hover pushed the ring past the
              // SVG's edge, where it was clipped flat.
              strokeWidth={thickness}
              strokeDasharray={dash}
              strokeDashoffset={-offset}
              transform={`rotate(-90 ${centre} ${centre})`}
              onMouseEnter={() => setHover(index)}
              onMouseLeave={() => setHover(null)}
              className="cursor-default"
            >
              <title>{`${part.label}: ${format(part.value)}`}</title>
            </circle>
          );
          offset += length;
          return circle;
        })}
      <text
        x={centre}
        y={centre - 4}
        textAnchor="middle"
        className="fill-foreground font-black tabular-nums"
        style={{ fontSize: size / 9 }}
      >
        {focused ? format(focused.value) : '—'}
      </text>
      <text
        x={centre}
        y={centre + size / 11}
        textAnchor="middle"
        className="fill-muted-foreground font-semibold"
        style={{ fontSize: size / 15 }}
      >
        {focused ? focused.label : emptyLabel}
      </text>
    </svg>
  );
}

/** A filled line over a few points, with a label under each and the value on hover. */
export function LineChart({
  points,
  color,
  height = 240,
  format = (value: number) => String(value),
  axisFormat = format,
}: {
  points: ReadonlyArray<{ label: string; value: number }>;
  color: string;
  height?: number;
  format?: (value: number) => string;
  axisFormat?: (value: number) => string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const width = 720;
  const pad = { top: 16, right: 16, bottom: 28, left: 64 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  // Four whole steps up the axis, each a round number, so no two ticks read alike.
  const max = Math.max(0, ...points.map((point) => point.value));
  const step = niceCeiling(Math.max(1, max / 4));
  const niceMax = step * 4;
  const x = (index: number) =>
    pad.left + (points.length <= 1 ? innerW / 2 : (index / (points.length - 1)) * innerW);
  const y = (value: number) => pad.top + innerH - (value / niceMax) * innerH;
  const line = points.map((point, index) => `${index ? 'L' : 'M'}${x(index)},${y(point.value)}`).join(' ');
  const area = points.length
    ? `${line} L${x(points.length - 1)},${pad.top + innerH} L${x(0)},${pad.top + innerH} Z`
    : '';
  const ticks = [0, 1, 2, 3, 4].map((index) => index * step);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-full" role="img" aria-label="Sales by day">
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={pad.left} x2={width - pad.right} y1={y(tick)} y2={y(tick)} stroke="var(--border)" />
          <text x={pad.left - 8} y={y(tick) + 4} textAnchor="end" className="fill-muted-foreground text-[11px] tabular-nums">
            {axisFormat(tick)}
          </text>
        </g>
      ))}
      <path d={area} fill={color} opacity={0.08} />
      <path d={line} fill="none" stroke={color} strokeWidth={3} strokeLinejoin="round" strokeLinecap="round" />
      {points.map((point, index) => (
        <g key={point.label} onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)}>
          <rect
            x={x(index) - innerW / Math.max(1, points.length) / 2}
            y={pad.top}
            width={innerW / Math.max(1, points.length)}
            height={innerH}
            fill="transparent"
          />
          <circle cx={x(index)} cy={y(point.value)} r={hover === index ? 6 : 4} fill={color} />
          <text x={x(index)} y={height - 8} textAnchor="middle" className="fill-muted-foreground text-[11px]">
            {point.label}
          </text>
          {hover === index && (
            <text
              x={x(index)}
              y={Math.max(pad.top + 10, y(point.value) - 12)}
              textAnchor="middle"
              className="fill-foreground text-[12px] font-bold tabular-nums"
            >
              {format(point.value)}
            </text>
          )}
        </g>
      ))}
    </svg>
  );
}

/** 1, 2, 2.5 or 5 times a power of ten (at least 1), at or above the value: a clean axis step. */
function niceCeiling(value: number): number {
  const power = 10 ** Math.max(0, Math.floor(Math.log10(value)));
  const steps = power >= 10 ? [1, 2, 2.5, 5, 10] : [1, 2, 5, 10];
  for (const step of steps) if (step * power >= value) return step * power;
  return 10 * power;
}
