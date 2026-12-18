import {
  IPD_SHIFTS,
  type NurseShift,
  type RosterShift,
  type ShiftGap,
  type StationStockLine,
} from "@/services/ipd-roster.service";

/**
 * The roster grid and the station-stock ordering, kept out of the component so
 * the awkward parts - the night shift crossing midnight, and "low" sorting
 * above everything - are testable without rendering a ward.
 */

/** When each shift runs, for the column headings. */
export const SHIFT_WINDOW: Record<RosterShift, string> = {
  Morning: "07:00 – 14:00",
  Evening: "14:00 – 21:00",
  Night: "21:00 – 07:00",
};

const dayNumber = (iso: string): number => {
  const [y, m, d] = iso.split("-").map(Number);
  return Date.UTC(y, m - 1, d) / 86_400_000;
};

const isoOf = (n: number): string =>
  new Date(n * 86_400_000).toISOString().slice(0, 10);

/** Every day from `from` to `to`, both ends included. */
export function rosterDays(from: string, to: string): string[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    return [];
  }
  const days: string[] = [];
  for (let n = dayNumber(from); n <= dayNumber(to); n += 1) days.push(isoOf(n));
  return days;
}

/** The seven days starting on `from`, as a range the service can take. */
export function weekFrom(from: string): { from: string; to: string } {
  return { from, to: isoOf(dayNumber(from) + 6) };
}

/** The week before or after the one starting on `from`. */
export function shiftWeek(from: string, direction: -1 | 1): string {
  return isoOf(dayNumber(from) + 7 * direction);
}

const cellKey = (shiftDate: string, shift: RosterShift) =>
  `${shiftDate}|${shift}`;

/**
 * The roster as a lookup of day and shift to the nurses on it, with the
 * in-charge first: a ward manager reads a roster by cell, not by row.
 */
export function rosterGrid(shifts: NurseShift[]): Map<string, NurseShift[]> {
  const grid = new Map<string, NurseShift[]>();
  for (const shift of shifts) {
    const key = cellKey(shift.shiftDate, shift.shift);
    const cell = grid.get(key);
    if (cell) cell.push(shift);
    else grid.set(key, [shift]);
  }
  for (const cell of grid.values()) {
    cell.sort((a, b) => {
      if (a.dutyRole !== b.dutyRole) return a.dutyRole === "Incharge" ? -1 : 1;
      return a.nurseName.localeCompare(b.nurseName);
    });
  }
  return grid;
}

/** The nurses on one cell of the grid. */
export function cellShifts(
  grid: Map<string, NurseShift[]>,
  shiftDate: string,
  shift: RosterShift,
): NurseShift[] {
  return grid.get(cellKey(shiftDate, shift)) ?? [];
}

/** Whether this cell is one of the shifts the server called unstaffed. */
export function isUnstaffed(
  gaps: ShiftGap[],
  shiftDate: string,
  shift: RosterShift,
): boolean {
  return gaps.some((g) => g.shiftDate === shiftDate && g.shift === shift);
}

/**
 * How short the week is, in words. Counting gaps is the number a ward manager
 * acts on; counting filled shifts would hide the hole.
 */
export function gapSummary(gaps: ShiftGap[], days: number): string {
  const total = days * IPD_SHIFTS.length;
  if (gaps.length === 0) return `All ${total} shifts are covered.`;
  if (gaps.length === total) return `No nurse is on any of the ${total} shifts.`;
  return `${gaps.length} of ${total} shifts have nobody on them.`;
}

/** A date as the heading a ward puts on a column: "Fri 11 Dec". */
export function dayLabel(iso: string): string {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const [y, m, d] = iso.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return `${days[date.getUTCDay()]} ${d} ${months[m - 1]}`;
}

/**
 * Station stock with what is running out at the top, then by name. A ward
 * nurse opens this screen to find out what to indent for, so the answer has to
 * be the first thing on it.
 */
export function lowStockFirst(lines: StationStockLine[]): StationStockLine[] {
  return [...lines].sort((a, b) => {
    if (a.low !== b.low) return a.low ? -1 : 1;
    return a.medicineName.localeCompare(b.medicineName);
  });
}

/** What the station has, in one line. */
export function stationSummary(lowCount: number, lines: number): string {
  if (lines === 0) return "Nothing is stocked here yet.";
  if (lowCount === 0) return `${lines} item(s) stocked, none running low.`;
  return `${lowCount} of ${lines} item(s) need topping up.`;
}
