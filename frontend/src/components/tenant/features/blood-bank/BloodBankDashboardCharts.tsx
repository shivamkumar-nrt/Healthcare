"use client";

import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { useChartColors } from "@/hooks/useChartColors";
import { TONE_STYLES } from "./blood-bank.helpers";
import { hasTrendData, toTrendRows, type MonthPoint } from "./dashboard.helpers";

const NO_DATA = (
  <div className="flex h-44 items-center justify-center text-xs text-gray-500 dark:text-zinc-400">
    No data recorded yet.
  </div>
);

export function MonthlyTrendChart({
  points,
  label,
  color = TONE_STYLES.info.color,
}: {
  points: MonthPoint[] | null | undefined;
  label: string;
  color?: string;
}) {
  const colors = useChartColors();
  if (!hasTrendData(points)) return NO_DATA;
  const config: ChartConfig = { count: { label, color } };
  return (
    <ChartContainer config={config} className="h-44 w-full">
      <BarChart data={toTrendRows(points)} margin={{ left: -16, right: 4, top: 4 }}>
        <CartesianGrid vertical={false} stroke={colors.grid} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: colors.tickFill }}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: colors.tickFill }}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="count" fill="var(--color-count)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartContainer>
  );
}

export function LabelCountChart({
  rows,
  label,
  color = TONE_STYLES.danger.color,
}: {
  rows: Array<{ label: string; count: number }> | null | undefined;
  label: string;
  color?: string;
}) {
  const colors = useChartColors();
  const data = rows ?? [];
  if (!data.some((row) => row.count > 0)) return NO_DATA;
  const config: ChartConfig = { count: { label, color } };
  return (
    <ChartContainer config={config} className="h-44 w-full">
      <BarChart data={data} margin={{ left: -16, right: 4, top: 4 }}>
        <CartesianGrid vertical={false} stroke={colors.grid} />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          interval={0}
          tick={{ fontSize: 11, fill: colors.tickFill }}
        />
        <YAxis
          allowDecimals={false}
          tickLine={false}
          axisLine={false}
          tick={{ fontSize: 11, fill: colors.tickFill }}
        />
        <ChartTooltip content={<ChartTooltipContent />} />
        <Bar dataKey="count" fill="var(--color-count)" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartContainer>
  );
}
