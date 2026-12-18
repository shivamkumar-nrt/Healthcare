"use client";

/* eslint-disable react/no-unescaped-entities */
// @ts-nocheck
import { useState, useMemo } from "react";
import {
  Plus,
  Trash2,
  Edit,
  ToggleLeft,
  ToggleRight,
  Clock,
  AlertTriangle,
  X,
  Timer,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { normalizeTimeValue } from "@/components/tenant/features/schedule/schedule-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { SESSION_TYPE_COLORS } from "@/components/tenant/features/schedule/schedule-category.helpers";

export interface Session {
  id: string;
  day: string;
  startTime: string;
  endTime: string;
  type: string;
  slotDuration: number; // in minutes: 5,10,15,20,30,45,60
  maxPatientsPerSlot: number;
  status: string;
}

const DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];
const SHORT_DAYS: Record<string, string> = {
  Monday: "Mon",
  Tuesday: "Tue",
  Wednesday: "Wed",
  Thursday: "Thu",
  Friday: "Fri",
  Saturday: "Sat",
  Sunday: "Sun",
};
const SESSION_TYPES = ["OPD", "Surgery", "Teleconsultation", "Procedure"];
const SLOT_DURATIONS = [5, 10, 15, 20, 30, 45, 60];

const CALENDAR_START_HOUR = 6;
const CALENDAR_END_HOUR = 22;
const TOTAL_HOURS = CALENDAR_END_HOUR - CALENDAR_START_HOUR;
const HOUR_HEIGHT = 60;
const TOP_PADDING = 32;

function formatTime(t: string) {
  const [h, m] = t.split(":");
  const hr = parseInt(h, 10);
  const ampm = hr >= 12 ? "PM" : "AM";
  const hr12 = hr === 0 ? 12 : hr > 12 ? hr - 12 : hr;
  return `${hr12}:${m} ${ampm}`;
}

function timeToMinutes(t: string) {
  const [h, m] = t.split(":");
  return parseInt(h, 10) * 60 + parseInt(m, 10);
}

function minutesToTime(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function getSessionTop(startTime: string) {
  const minutes = timeToMinutes(startTime);
  const calendarStartMinutes = CALENDAR_START_HOUR * 60;
  return ((minutes - calendarStartMinutes) / 60) * HOUR_HEIGHT;
}

function getSessionHeight(startTime: string, endTime: string) {
  const start = timeToMinutes(startTime);
  const end = timeToMinutes(endTime);
  return ((end - start) / 60) * HOUR_HEIGHT;
}

export function getSlotCount(session: Session) {
  const start = timeToMinutes(session.startTime);
  const end = timeToMinutes(session.endTime);
  const duration = end - start;
  return Math.floor(duration / session.slotDuration);
}

export function getTotalBookableSlots(sessions: Session[]) {
  return sessions
    .filter((s) => s.status === "active")
    .reduce((sum, s) => sum + getSlotCount(s), 0);
}

export function getTotalCapacity(sessions: Session[]) {
  return sessions
    .filter((s) => s.status === "active")
    .reduce((sum, s) => sum + getSlotCount(s) * s.maxPatientsPerSlot, 0);
}

function generateIndividualSlots(session: Session) {
  const slots: { start: string; end: string; index: number }[] = [];
  const startMin = timeToMinutes(session.startTime);
  const endMin = timeToMinutes(session.endTime);
  let idx = 0;
  for (let m = startMin; m + session.slotDuration <= endMin; m += session.slotDuration) {
    slots.push({
      start: minutesToTime(m),
      end: minutesToTime(m + session.slotDuration),
      index: idx++,
    });
  }
  return slots;
}

function matchesSessionStart(
  left: Pick<Session, "day" | "startTime">,
  right: Pick<Session, "day" | "startTime">,
) {
  return (
    left.day === right.day &&
    left.startTime === right.startTime
  );
}

function upsertSessionByStart(
  currentSessions: Session[],
  nextSession: Session,
  replaceSessionId?: string | null,
) {
  const preservedSessions = currentSessions.filter((session) => {
    if (replaceSessionId && session.id === replaceSessionId) {
      return false;
    }

    return !matchesSessionStart(session, nextSession);
  });

  return [...preservedSessions, nextSession];
}

const emptySessionForm = {
  day: "Monday",
  startTime: "09:00",
  endTime: "13:00",
  type: "OPD",
  slotDuration: "15",
  maxPatientsPerSlot: "1",
};

interface WeeklyScheduleCalendarProps {
  sessions: Session[];
  onSessionsChange: (sessions: Session[]) => void;
}

export function WeeklyScheduleCalendar({
  sessions,
  onSessionsChange,
}: WeeklyScheduleCalendarProps) {
  const [isAddDialogOpen, setIsAddDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(null);
  const [sessionForm, setSessionForm] = useState(emptySessionForm);
  const [repeatWeekly, setRepeatWeekly] = useState(false);
  const [repeatDays, setRepeatDays] = useState<string[]>(["Monday"]);
  const [hoveredSession, setHoveredSession] = useState<string | null>(null);
  const [detailSession, setDetailSession] = useState<Session | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);

  // Computed form preview
  const formSlotCount = useMemo(() => {
    const start = timeToMinutes(sessionForm.startTime);
    const end = timeToMinutes(sessionForm.endTime);
    const dur = parseInt(sessionForm.slotDuration) || 15;
    if (end <= start) return 0;
    return Math.floor((end - start) / dur);
  }, [sessionForm.startTime, sessionForm.endTime, sessionForm.slotDuration]);

  const handleOpenAdd = (day?: string, hour?: number) => {
    const selectedDay = day || "Monday";
    setEditingSessionId(null);
    setSessionForm({
      ...emptySessionForm,
      day: selectedDay,
      startTime:
        hour !== undefined
          ? `${String(hour).padStart(2, "0")}:00`
          : "09:00",
      endTime:
        hour !== undefined
          ? `${String(Math.min(hour + 4, CALENDAR_END_HOUR)).padStart(2, "0")}:00`
          : "13:00",
    });
    setRepeatWeekly(false);
    setRepeatDays([selectedDay]);
    setIsAddDialogOpen(true);
  };

  const handleOpenEdit = (session: Session) => {
    setEditingSessionId(session.id);
    setSessionForm({
      day: session.day,
      startTime: session.startTime,
      endTime: session.endTime,
      type: session.type,
      slotDuration: String(session.slotDuration),
      maxPatientsPerSlot: String(session.maxPatientsPerSlot),
    });
    setRepeatWeekly(false);
    setRepeatDays([session.day]);
    setIsAddDialogOpen(true);
  };

  const handleToggleRepeatDay = (day: string) => {
    setRepeatDays((currentDays) => {
      const nextDays = currentDays.includes(day)
        ? currentDays.filter((currentDay) => currentDay !== day)
        : [...currentDays, day];

      return nextDays.length ? nextDays : [day];
    });
  };

  const handleSaveSession = () => {
    const nextSessionBase = {
      day: sessionForm.day,
      startTime: sessionForm.startTime,
      endTime: sessionForm.endTime,
      type: sessionForm.type,
      slotDuration: parseInt(sessionForm.slotDuration) || 15,
      maxPatientsPerSlot: parseInt(sessionForm.maxPatientsPerSlot) || 1,
      status: "active",
    };

    if (editingSessionId) {
      onSessionsChange(
        upsertSessionByStart(sessions, {
          ...nextSessionBase,
          id: editingSessionId,
        }, editingSessionId)
      );
    } else {
      const targetDays = repeatWeekly ? repeatDays : [sessionForm.day];
      const nextSessions = targetDays.reduce((items, day, index) => {
        const nextSession = {
          ...nextSessionBase,
          id: `ses-${Date.now()}-${index}`,
          day,
        };

        return upsertSessionByStart(items, nextSession);
      }, sessions);

      onSessionsChange(nextSessions);
    }
    setIsAddDialogOpen(false);
    setEditingSessionId(null);
  };

  const handleToggleStatus = (sessionId: string) => {
    onSessionsChange(
      sessions.map((s) =>
        s.id === sessionId
          ? { ...s, status: s.status === "active" ? "inactive" : "active" }
          : s
      )
    );
  };

  const handleDeleteSession = () => {
    if (!deletingSessionId) return;
    onSessionsChange(sessions.filter((s) => s.id !== deletingSessionId));
    setIsDeleteDialogOpen(false);
    setDeletingSessionId(null);
  };

  const timeLabels: Array<{ hour: number; label: string }> = [];
  for (let h = CALENDAR_START_HOUR; h < CALENDAR_END_HOUR; h++) {
    const ampm = h >= 12 ? "PM" : "AM";
    const hr12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    timeLabels.push({ hour: h, label: `${hr12} ${ampm}` });
  }

  // Stats
  const activeSessions = sessions.filter((s) => s.status === "active");
  const totalBookable = getTotalBookableSlots(sessions);
  const totalCapacity = getTotalCapacity(sessions);
  const activeDays = [...new Set(activeSessions.map((s) => s.day))].length;
  const sessionTypes = [...new Set(sessions.map((s) => s.type))];
  const previewDays = repeatWeekly ? repeatDays : [sessionForm.day];
  const totalPreviewSlots = formSlotCount * previewDays.length;
  const previewCapacity =
    totalPreviewSlots * (parseInt(sessionForm.maxPatientsPerSlot) || 1);

  return (
    <>
      {/* Summary Stats */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 border border-gray-100 dark:border-zinc-800">
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500 mb-1">
            Sessions
          </p>
          <p className="text-lg text-gray-900 dark:text-white">
            {activeSessions.length}
            <span className="text-xs text-gray-500 dark:text-zinc-500 ml-1">
              / {sessions.length}
            </span>
          </p>
        </div>
        <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 border border-gray-100 dark:border-zinc-800">
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500 mb-1">
            Bookable Slots
          </p>
          <p className="text-lg text-gray-900 dark:text-white">
            {totalBookable}
            <span className="text-xs text-gray-500 dark:text-zinc-500 ml-1">
              / week
            </span>
          </p>
        </div>
        <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 border border-gray-100 dark:border-zinc-800">
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500 mb-1">
            Weekly Capacity
          </p>
          <p className="text-lg text-gray-900 dark:text-white">
            {totalCapacity}
            <span className="text-xs text-gray-500 dark:text-zinc-500 ml-1">
              patients
            </span>
          </p>
        </div>
        <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 border border-gray-100 dark:border-zinc-800">
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500 mb-1">
            Working Days
          </p>
          <p className="text-lg text-gray-900 dark:text-white">
            {activeDays}
            <span className="text-xs text-gray-500 dark:text-zinc-500 ml-1">
              / 7
            </span>
          </p>
        </div>
        <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 border border-gray-100 dark:border-zinc-800">
          <p className="text-[0.625rem] uppercase tracking-wider text-gray-500 dark:text-zinc-500 mb-1">
            Session Types
          </p>
          <div className="flex items-center gap-1 mt-1 flex-wrap">
            {sessionTypes.length > 0 ? (
              sessionTypes.map((type) => (
                <Badge
                  key={type}
                  className={`text-[0.625rem] px-1.5 py-0 ${SESSION_TYPE_COLORS[type]?.badge || "bg-gray-100 dark:bg-zinc-800 text-gray-600 dark:text-zinc-400"}`}
                >
                  {type}
                </Badge>
              ))
            ) : (
              <span className="text-sm text-gray-500 dark:text-zinc-500">
                None
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Legend + Add Button */}
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-3 flex-wrap">
          {Object.entries(SESSION_TYPE_COLORS).map(([type, colors]) => (
            <div key={type} className="flex items-center gap-1.5">
              <div
                className={`w-2.5 h-2.5 rounded-sm ${colors.bg} border ${colors.border}`}
              />
              <span className="text-[0.6875rem] text-gray-600 dark:text-zinc-400">
                {type}
              </span>
            </div>
          ))}
        </div>
        <Button
          size="sm"
          className="bg-[var(--brand-primary)] hover:bg-[#1e7ca3] text-white"
          onClick={() => handleOpenAdd()}
        >
          <Plus className="w-3.5 h-3.5 mr-1.5" />
          Add Session
        </Button>
      </div>

      {/* Weekly Calendar Grid */}
      <div className="border border-gray-200 dark:border-zinc-800 rounded-lg overflow-hidden bg-white dark:bg-black">
        {/* Day Headers */}
        <div className="grid grid-cols-[56px_repeat(7,1fr)] border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
          <div className="py-2.5 px-2 border-r border-gray-200 dark:border-zinc-800" />
          {DAYS.map((day) => {
            const daySessions = sessions.filter(
              (s) => s.day === day && s.status === "active"
            );
            const daySlots = daySessions.reduce(
              (sum, s) => sum + getSlotCount(s),
              0
            );
            return (
              <div
                key={day}
                className="py-2.5 px-2 border-r border-gray-200 dark:border-zinc-800 last:border-r-0 text-center"
              >
                <p className="text-[0.6875rem] text-gray-900 dark:text-white">
                  {SHORT_DAYS[day]}
                </p>
                {daySlots > 0 && (
                  <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                    {daySlots} slots
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Calendar Body */}
        <div className="overflow-x-auto">
          <div
            className="grid grid-cols-[56px_repeat(7,1fr)] relative"
            style={{ height: TOTAL_HOURS * HOUR_HEIGHT + TOP_PADDING }}
          >
            {/* Time Column */}
            <div className="border-r border-gray-200 dark:border-zinc-800 relative">
              {timeLabels.map(({ hour, label }) => (
                <div
                  key={hour}
                  className="absolute w-full flex items-start justify-end pr-2 -translate-y-1/2"
                  style={{
                    top: (hour - CALENDAR_START_HOUR) * HOUR_HEIGHT + TOP_PADDING,
                  }}
                >
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-600">
                    {label}
                  </span>
                </div>
              ))}
            </div>

            {/* Day Columns */}
            {DAYS.map((day) => {
              const daySessions = sessions.filter((s) => s.day === day);
              return (
                <div
                  key={day}
                  className="border-r border-gray-200 dark:border-zinc-800 last:border-r-0 relative cursor-pointer"
                  onClick={(e) => {
                    if (
                      (e.target as HTMLElement).closest("[data-session]")
                    )
                      return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const y = e.clientY - rect.top - TOP_PADDING;
                    const clickedHour =
                      Math.floor(y / HOUR_HEIGHT) + CALENDAR_START_HOUR;
                    handleOpenAdd(day, clickedHour);
                  }}
                >
                  {/* Hour grid lines */}
                  {timeLabels.map(({ hour }) => (
                    <div
                      key={hour}
                      className="absolute w-full border-t border-gray-100 dark:border-zinc-800/50"
                      style={{
                        top: (hour - CALENDAR_START_HOUR) * HOUR_HEIGHT + TOP_PADDING,
                      }}
                    />
                  ))}
                  {/* Half-hour lines */}
                  {timeLabels.map(({ hour }) => (
                    <div
                      key={`${hour}-half`}
                      className="absolute w-full border-t border-gray-50 dark:border-zinc-900/50 border-dashed"
                      style={{
                        top:
                          (hour - CALENDAR_START_HOUR) * HOUR_HEIGHT +
                          HOUR_HEIGHT / 2 + TOP_PADDING,
                      }}
                    />
                  ))}

                  {/* Session Blocks */}
                  {daySessions.map((session) => {
                    const top = getSessionTop(session.startTime);
                    const height = getSessionHeight(
                      session.startTime,
                      session.endTime
                    );
                    const colors =
                      SESSION_TYPE_COLORS[session.type] ||
                      SESSION_TYPE_COLORS.OPD;
                    const isInactive = session.status === "inactive";
                    const isHovered = hoveredSession === session.id;
                    const slotCount = getSlotCount(session);

                    return (
                      <div
                        key={session.id}
                        data-session
                        className={`absolute left-1 right-1 rounded-md border px-1.5 py-1 overflow-hidden transition-all group cursor-pointer ${
                          isInactive
                            ? "opacity-40 border-dashed border-gray-300 dark:border-zinc-700 bg-gray-100 dark:bg-zinc-900"
                            : `${colors.bg} ${colors.border} hover:shadow-md`
                        }`}
                        style={{
                          top: top + 1 + TOP_PADDING,
                          height: Math.max(height - 2, 28),
                          zIndex: isHovered ? 20 : 10,
                        }}
                        onMouseEnter={() => setHoveredSession(session.id)}
                        onMouseLeave={() => setHoveredSession(null)}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDetailSession(session);
                          setIsDetailOpen(true);
                        }}
                      >
                        <div className="flex items-start justify-between gap-0.5">
                          <div className="min-w-0 flex-1">
                            <p
                              className={`text-[0.625rem] truncate ${isInactive ? "text-gray-500 dark:text-zinc-500" : colors.text}`}
                            >
                              {session.type}
                            </p>
                            <p className="text-[0.625rem] text-gray-600 dark:text-zinc-400 truncate">
                              {formatTime(session.startTime)} -{" "}
                              {formatTime(session.endTime)}
                            </p>
                            {height >= 55 && (
                              <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-500 truncate mt-0.5">
                                {slotCount} slots &times;{" "}
                                {session.slotDuration}min
                              </p>
                            )}
                            {height >= 75 && session.maxPatientsPerSlot > 1 && (
                              <p className="text-[0.5625rem] text-gray-500 dark:text-zinc-500 truncate">
                                {session.maxPatientsPerSlot} pts/slot
                              </p>
                            )}
                            {isInactive && height >= 85 && (
                              <Badge className="mt-0.5 text-[0.5rem] px-1 py-0 bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500">
                                Inactive
                              </Badge>
                            )}
                          </div>
                          {/* Quick actions on hover */}
                          <div className="hidden group-hover:flex items-center gap-0.5 flex-shrink-0">
                            <button
                              className="p-0.5 rounded hover:bg-white/50 dark:hover:bg-zinc-800/50"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleStatus(session.id);
                              }}
                              title={
                                session.status === "active"
                                  ? "Deactivate"
                                  : "Activate"
                              }
                            >
                              {session.status === "active" ? (
                                <ToggleRight className="w-3 h-3 text-green-500" />
                              ) : (
                                <ToggleLeft className="w-3 h-3 text-gray-400" />
                              )}
                            </button>
                            <button
                              className="p-0.5 rounded hover:bg-white/50 dark:hover:bg-zinc-800/50"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeletingSessionId(session.id);
                                setIsDeleteDialogOpen(true);
                              }}
                            >
                              <X className="w-3 h-3 text-red-400" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Mobile fallback list */}
      <div className="mt-4 md:hidden">
        <p className="text-xs text-gray-500 dark:text-zinc-500 mb-2">
          All Sessions ({sessions.length})
        </p>
        <div className="space-y-2">
          {DAYS.filter((day) => sessions.some((s) => s.day === day)).map(
            (day) => (
              <div key={day}>
                <div className="flex items-center gap-2 mb-1.5">
                  <h4 className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
                    {day}
                  </h4>
                  <div className="flex-1 h-px bg-gray-100 dark:bg-zinc-800" />
                </div>
                <div className="space-y-1.5">
                  {sessions
                    .filter((s) => s.day === day)
                    .sort((a, b) =>
                      a.startTime.localeCompare(b.startTime)
                    )
                    .map((session) => {
                      const colors =
                        SESSION_TYPE_COLORS[session.type] ||
                        SESSION_TYPE_COLORS.OPD;
                      const slotCount = getSlotCount(session);
                      return (
                        <div
                          key={session.id}
                          className={`flex items-center justify-between rounded-lg border px-3 py-2 cursor-pointer ${
                            session.status === "inactive"
                              ? "opacity-50 border-dashed border-gray-300 dark:border-zinc-700 bg-gray-50 dark:bg-zinc-900"
                              : "border-gray-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
                          }`}
                          onClick={() => {
                            setDetailSession(session);
                            setIsDetailOpen(true);
                          }}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <Clock className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 flex-shrink-0" />
                            <span className="text-xs text-gray-900 dark:text-white">
                              {formatTime(session.startTime)} -{" "}
                              {formatTime(session.endTime)}
                            </span>
                            <Badge
                              className={`text-[0.625rem] px-1.5 py-0 ${colors.badge}`}
                            >
                              {session.type}
                            </Badge>
                            <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                              {slotCount}&times;{session.slotDuration}m
                            </span>
                          </div>
                          <div className="flex items-center gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0 text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleStatus(session.id);
                              }}
                            >
                              {session.status === "active" ? (
                                <ToggleRight className="w-3.5 h-3.5 text-green-500" />
                              ) : (
                                <ToggleLeft className="w-3.5 h-3.5" />
                              )}
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0 text-gray-400 hover:text-gray-600 dark:text-zinc-500 dark:hover:text-zinc-300"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenEdit(session);
                              }}
                            >
                              <Edit className="w-3 h-3" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-6 w-6 p-0 text-gray-400 hover:text-red-500 dark:text-zinc-500 dark:hover:text-red-400"
                              onClick={(e) => {
                                e.stopPropagation();
                                setDeletingSessionId(session.id);
                                setIsDeleteDialogOpen(true);
                              }}
                            >
                              <Trash2 className="w-3 h-3" />
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                </div>
              </div>
            )
          )}
          {sessions.length === 0 && (
            <div className="text-center py-8">
              <Clock className="w-8 h-8 text-gray-300 dark:text-zinc-700 mx-auto mb-2" />
              <p className="text-xs text-gray-500 dark:text-zinc-500">
                No sessions yet. Tap "Add Session" to create one.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Session Detail Sheet — shows individual bookable slots */}
      <Sheet open={isDetailOpen} onOpenChange={setIsDetailOpen}>
        <SheetContent className="w-full sm:max-w-md bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden">
          {detailSession && (() => {
            const colors =
              SESSION_TYPE_COLORS[detailSession.type] ||
              SESSION_TYPE_COLORS.OPD;
            const individualSlots = generateIndividualSlots(detailSession);
            const slotCount = individualSlots.length;
            const capacity = slotCount * detailSession.maxPatientsPerSlot;

            return (
              <>
                <SheetHeader variant="brand">
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-10 h-10 rounded-lg flex items-center justify-center ${SHEET_BRAND_HEADER_TILE_CLASS}`}
                    >
                      <Clock className="w-5 h-5" />
                    </div>
                    <div>
                      <SheetTitle>
                        {detailSession.type} Session
                      </SheetTitle>
                      <p className="text-xs text-white/80">
                        {detailSession.day} &middot;{" "}
                        {formatTime(detailSession.startTime)} -{" "}
                        {formatTime(detailSession.endTime)}
                      </p>
                    </div>
                  </div>
                </SheetHeader>

                <div className="px-4 py-4 space-y-4 flex-1 overflow-y-auto">
                  {/* Session Summary */}
                  <div className="grid grid-cols-3 gap-3">
                    <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 text-center">
                      <Timer className="w-4 h-4 text-gray-400 dark:text-zinc-500 mx-auto mb-1" />
                      <p className="text-lg text-gray-900 dark:text-white">
                        {detailSession.slotDuration}
                      </p>
                      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                        min / slot
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 text-center">
                      <Clock className="w-4 h-4 text-gray-400 dark:text-zinc-500 mx-auto mb-1" />
                      <p className="text-lg text-gray-900 dark:text-white">
                        {slotCount}
                      </p>
                      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                        bookable slots
                      </p>
                    </div>
                    <div className="bg-gray-50 dark:bg-zinc-900 rounded-lg p-3 text-center">
                      <Users className="w-4 h-4 text-gray-400 dark:text-zinc-500 mx-auto mb-1" />
                      <p className="text-lg text-gray-900 dark:text-white">
                        {capacity}
                      </p>
                      <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                        max patients
                      </p>
                    </div>
                  </div>

                  {detailSession.maxPatientsPerSlot > 1 && (
                    <div className="bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/30 rounded-lg px-3 py-2">
                      <p className="text-xs text-amber-700 dark:text-amber-400">
                        Group session: Up to{" "}
                        {detailSession.maxPatientsPerSlot} patients can
                        book the same slot.
                      </p>
                    </div>
                  )}

                  {/* Individual Bookable Slots */}
                  <div>
                    <div className="flex items-center justify-between mb-3">
                      <p className="text-xs text-gray-500 dark:text-zinc-500">
                        Individual Bookable Slots
                      </p>
                      <Badge className={`text-[0.625rem] px-1.5 py-0 ${colors.badge}`}>
                        {detailSession.slotDuration} min each
                      </Badge>
                    </div>
                    <div className="space-y-1">
                      {individualSlots.map((slot, idx) => (
                        <div
                          key={idx}
                          className={`flex items-center justify-between rounded-md px-3 py-2 border border-gray-200 dark:border-zinc-800 ${colors.bg}`}
                        >
                          <div className="flex items-center gap-2">
                            <div
                              className={`w-1.5 h-1.5 rounded-full ${
                                detailSession.status === "active"
                                  ? "bg-green-500"
                                  : "bg-gray-400"
                              }`}
                            />
                            <span className="text-xs text-gray-900 dark:text-white">
                              {formatTime(slot.start)} -{" "}
                              {formatTime(slot.end)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500">
                              Slot #{slot.index + 1}
                            </span>
                            {detailSession.maxPatientsPerSlot > 1 && (
                              <span className="text-[0.625rem] text-gray-400 dark:text-zinc-600">
                                ({detailSession.maxPatientsPerSlot} pts)
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Footer actions */}
                <div className="px-4 py-3 border-t border-gray-200 dark:border-zinc-800 flex items-center gap-2 sticky bottom-0 z-10 bg-white dark:bg-black flex-shrink-0">
                  <Button
                    variant="outline"
                    className="flex-1 border-gray-200 dark:border-zinc-800"
                    onClick={() => {
                      setIsDetailOpen(false);
                      handleOpenEdit(detailSession);
                    }}
                  >
                    <Edit className="w-4 h-4 mr-1.5" />
                    Edit Session
                  </Button>
                  <Button
                    variant="outline"
                    className="border-red-200 dark:border-red-900/30 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/10"
                    onClick={() => {
                      setIsDetailOpen(false);
                      setDeletingSessionId(detailSession.id);
                      setIsDeleteDialogOpen(true);
                    }}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </>
            );
          })()}
        </SheetContent>
      </Sheet>

      {/* Add/Edit Session Dialog */}
      <Dialog open={isAddDialogOpen} onOpenChange={setIsAddDialogOpen}>
        <DialogContent className="sm:max-w-[520px] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800">
          <DialogHeader>
            <DialogTitle>
              {editingSessionId ? "Edit Session" : "Add Session"}
            </DialogTitle>
            <DialogDescription>
              {editingSessionId
                ? "Update the session block details. Individual slots are auto-generated."
                : "Create a session block. Individual bookable slots will be auto-generated based on slot duration."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                  {editingSessionId ? "Day" : "Primary Day"}
                </Label>
                <Select
                  value={sessionForm.day}
                  onValueChange={(v) => {
                    setSessionForm({ ...sessionForm, day: v });
                    if (!editingSessionId) {
                      setRepeatDays((currentDays) => {
                        if (!repeatWeekly) {
                          return [v];
                        }

                        const daysWithoutPrimary = currentDays.filter(
                          (currentDay) => currentDay !== sessionForm.day,
                        );
                        return Array.from(new Set([v, ...daysWithoutPrimary]));
                      });
                    }
                  }}
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DAYS.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                  Session Type
                </Label>
                <Select
                  value={sessionForm.type}
                  onValueChange={(v) =>
                    setSessionForm({ ...sessionForm, type: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SESSION_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {t}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {!editingSessionId && (
              <div className="space-y-2 rounded-lg border border-gray-200 dark:border-zinc-800 p-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs text-gray-900 dark:text-white">
                      Repeat Weekly
                    </p>
                    <p className="text-[0.625rem] text-gray-500 dark:text-zinc-500 mt-0.5">
                      Copy this same session block to multiple weekdays.
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-7 px-2 text-[0.6875rem] border-gray-200 dark:border-zinc-800"
                    onClick={() => {
                      setRepeatWeekly((current) => {
                        const next = !current;
                        setRepeatDays([sessionForm.day]);
                        return next;
                      });
                    }}
                  >
                    {repeatWeekly ? "Enabled" : "Disabled"}
                  </Button>
                </div>
                {repeatWeekly && (
                  <div className="flex items-center gap-2 whitespace-nowrap overflow-x-auto scrollbar-none">
                    <Label className="text-[0.625rem] text-gray-900 dark:text-white shrink-0">
                      Weekdays
                    </Label>
                    <div className="flex items-center gap-1.5 min-w-max">
                      {DAYS.map((day) => {
                        const isSelected = repeatDays.includes(day);
                        return (
                          <Button
                            key={day}
                            type="button"
                            variant="outline"
                            className={
                              isSelected
                                ? "h-6 min-w-0 px-2 text-[0.625rem] border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                                : "h-6 min-w-0 px-2 text-[0.625rem] border-gray-200 dark:border-zinc-800"
                            }
                            onClick={() => handleToggleRepeatDay(day)}
                          >
                            {SHORT_DAYS[day]}
                          </Button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                  Start Time
                </Label>
                <Input
                  type="time"
                  value={sessionForm.startTime}
                  onChange={(e) =>
                    setSessionForm({
                      ...sessionForm,
                      // The picker can emit HH:mm:ss; keep form state on HH:mm.
                      startTime: normalizeTimeValue(e.target.value),
                    })
                  }
                />
              </div>
              <div>
                <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                  End Time
                </Label>
                <Input
                  type="time"
                  value={sessionForm.endTime}
                  onChange={(e) =>
                    setSessionForm({
                      ...sessionForm,
                      // The picker can emit HH:mm:ss; keep form state on HH:mm.
                      endTime: normalizeTimeValue(e.target.value),
                    })
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                  Slot Duration
                </Label>
                <Select
                  value={sessionForm.slotDuration}
                  onValueChange={(v) =>
                    setSessionForm({ ...sessionForm, slotDuration: v })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SLOT_DURATIONS.map((d) => (
                      <SelectItem key={d} value={String(d)}>
                        {d} minutes
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs text-gray-900 dark:text-white mb-2 block">
                  Max Patients / Slot
                </Label>
                <Input
                  type="number"
                  min="1"
                  placeholder="1"
                  value={sessionForm.maxPatientsPerSlot}
                  onChange={(e) =>
                    setSessionForm({
                      ...sessionForm,
                      maxPatientsPerSlot: e.target.value,
                    })
                  }
                />
              </div>
            </div>

            {/* Preview */}
            {formSlotCount > 0 && (
              <div className="bg-[var(--brand-primary)]/5 border border-[var(--brand-primary)]/20 rounded-lg p-3">
                <div className="flex items-center gap-2 mb-1.5">
                  <Timer className="w-3.5 h-3.5 text-[var(--brand-primary)]" />
                  <span className="text-xs text-[var(--brand-primary)]">
                    Slot Preview
                  </span>
                </div>
                <p className="text-sm text-gray-900 dark:text-white">
                  This {previewDays.length > 1 ? "weekly pattern will create" : "session will create"}{" "}
                  <span className="text-[var(--brand-primary)]">
                    {totalPreviewSlots} individual bookable slots
                  </span>
                  {previewDays.length > 1
                    ? ` across ${previewDays.length} weekdays`
                    : ""}, each {sessionForm.slotDuration} minutes long.
                </p>
                {parseInt(sessionForm.maxPatientsPerSlot) > 1 && (
                  <p className="text-xs text-gray-600 dark:text-zinc-400 mt-1">
                    Up to {sessionForm.maxPatientsPerSlot} patients per
                    slot &middot; Total capacity:{" "}
                    {previewCapacity}{" "}
                    patients
                  </p>
                )}
                <div className="flex flex-wrap gap-1 mt-2">
                  {Array.from({ length: Math.min(formSlotCount, 20) }).map(
                    (_, i) => {
                      const startMin =
                        timeToMinutes(sessionForm.startTime) +
                        i * (parseInt(sessionForm.slotDuration) || 15);
                      return (
                        <span
                          key={i}
                          className="text-[0.625rem] bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-700 rounded px-1.5 py-0.5 text-gray-600 dark:text-zinc-400"
                        >
                          {formatTime(minutesToTime(startMin))}
                        </span>
                      );
                    }
                  )}
                  {formSlotCount > 20 && (
                    <span className="text-[0.625rem] text-gray-500 dark:text-zinc-500 px-1.5 py-0.5">
                      +{formSlotCount - 20} more
                    </span>
                  )}
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsAddDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button
              className="bg-[var(--brand-primary)] hover:bg-[#1e7ca3] text-white"
              onClick={handleSaveSession}
              disabled={formSlotCount === 0}
            >
              {editingSessionId ? "Update Session" : "Add Session"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={isDeleteDialogOpen}
        onOpenChange={setIsDeleteDialogOpen}
      >
        <DialogContent className="sm:max-w-[420px] bg-white dark:bg-zinc-950 border border-gray-200 dark:border-zinc-800">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full border border-white/40 bg-white/15 flex items-center justify-center">
                <AlertTriangle className="w-5 h-5 text-white" />
              </div>
              <DialogTitle>Delete Session</DialogTitle>
            </div>
            <DialogDescription>
              Are you sure you want to delete this session and all its
              bookable slots? This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setIsDeleteDialogOpen(false)}
              className="border-gray-200 dark:border-zinc-800"
            >
              Cancel
            </Button>
            <Button
              onClick={handleDeleteSession}
              className="bg-red-600 hover:bg-red-700 text-white"
            >
              <Trash2 className="w-4 h-4 mr-1.5" />
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

