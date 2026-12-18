import type {
  OtCase,
  OtChecklistDefinition,
  OtPhase,
  OtPhaseState,
  OtRoom,
  OtStatus,
} from "../../../../services/ipd-ot.service.ts";

export const STATUS_LABELS: Record<OtStatus, string> = {
  Scheduled: "Scheduled",
  InProgress: "In theatre",
  Completed: "Completed",
  Cancelled: "Cancelled",
};

/** A phase can be ticked only in the part of the case where it belongs. */
export function phaseEditable(phase: OtPhase, status: OtStatus, state: OtPhaseState | undefined): boolean {
  if (state?.completedAt) return false;
  return phase === "preOp" || phase === "signIn" ? status === "Scheduled" : status === "InProgress";
}

export function checklistProgress(definition: OtChecklistDefinition, items: Record<string, boolean> | undefined) {
  const done = definition.items.filter((item) => items?.[item.key] === true).length;
  return { done, total: definition.items.length, complete: done === definition.items.length };
}

/** The ticked items as they would be sent: every item of the checklist, true or false. */
export function itemsToSave(definition: OtChecklistDefinition, items: Record<string, boolean>): Record<string, boolean> {
  return Object.fromEntries(definition.items.map((item) => [item.key, items[item.key] === true]));
}

/** "2026-10-08" for the local calendar day of a date. */
export function localDay(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** A value for a datetime-local input, from an instant. */
export function toLocalInput(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${localDay(date)}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The instant a datetime-local input value means, in this browser's time zone. */
export function fromLocalInput(value: string): string {
  return new Date(value).toISOString();
}

export function timeRange(start: string, end: string): string {
  const fmt = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
  return `${fmt(start)}–${fmt(end)}`;
}

export interface RoomColumn {
  room: OtRoom;
  /** The day's cases in time order; cancelled ones are listed last. */
  cases: OtCase[];
}

/** The theatres with their cases for the day. A case whose room is unknown still shows. */
export function boardByRoom(rooms: OtRoom[], cases: OtCase[]): RoomColumn[] {
  const columns = rooms.map((room) => ({ room, cases: [] as OtCase[] }));
  for (const item of cases) {
    let column = columns.find((c) => c.room.id === item.roomId);
    if (!column) {
      column = { room: { id: item.roomId, name: item.roomName, type: "OT", branchId: null }, cases: [] };
      columns.push(column);
    }
    column.cases.push(item);
  }
  for (const column of columns) {
    column.cases.sort((a, b) => {
      const cancelled = Number(a.status === "Cancelled") - Number(b.status === "Cancelled");
      return cancelled || Date.parse(a.scheduledStart) - Date.parse(b.scheduledStart);
    });
  }
  return columns;
}

/** Is a theatre in use right now? */
export function roomInUse(column: RoomColumn): boolean {
  return column.cases.some((c) => c.status === "InProgress");
}

export function validCharge(line: { description: string; qty: string; rate: string; gstPercent: string }): boolean {
  const qty = Number(line.qty);
  const rate = Number(line.rate);
  const gst = line.gstPercent.trim() === "" ? 0 : Number(line.gstPercent);
  return (
    line.description.trim().length >= 3 &&
    Number.isFinite(qty) && qty >= 1 && qty <= 100 &&
    Number.isFinite(rate) && rate >= 0 &&
    Number.isFinite(gst) && gst >= 0 && gst <= 100
  );
}
