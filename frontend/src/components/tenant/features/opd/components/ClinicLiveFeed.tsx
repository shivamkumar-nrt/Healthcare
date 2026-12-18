"use client";

/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/set-state-in-effect */
// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import {
  Users,
  Clock,
  UserCheck,
  DoorOpen,
  Stethoscope,
  LogIn,
  LogOut,
  AlertTriangle,
  CalendarCheck,
  Pause,
  Play,
  Timer,
  CircleDot,
  X,
  CalendarX,
  Activity,
  UserRound,
  ClockArrowUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";

// ─── Types ───

type EventType =
  | "check-in"
  | "check-out"
  | "consultation-start"
  | "consultation-end"
  | "walk-in"
  | "no-show"
  | "cancelled"
  | "rescheduled"
  | "room-assigned"
  | "appointment-booked"
  | "appointment-confirmed";

interface FeedEvent {
  id: string;
  type: EventType;
  message: string;
  timestamp: Date;
  isNew?: boolean;
}

// ─── Event Config (icon + color only) ───

const eventConfig: Record<EventType, { icon: any; color: string; bg: string; label: string }> = {
  "check-in":              { icon: LogIn,         color: "text-green-500",   bg: "bg-green-500/10",   label: "Check-In" },
  "check-out":             { icon: LogOut,        color: "text-gray-500",    bg: "bg-gray-500/10",    label: "Check-Out" },
  "consultation-start":    { icon: Stethoscope,   color: "text-[var(--brand-primary)]",   bg: "bg-[var(--brand-primary)]/10",   label: "Consultation" },
  "consultation-end":      { icon: UserCheck,     color: "text-blue-500",    bg: "bg-blue-500/10",    label: "Completed" },
  "walk-in":               { icon: DoorOpen,      color: "text-purple-500",  bg: "bg-purple-500/10",  label: "Walk-In" },
  "no-show":               { icon: AlertTriangle, color: "text-red-500",     bg: "bg-red-500/10",     label: "No-Show" },
  "cancelled":             { icon: X,             color: "text-red-400",     bg: "bg-red-400/10",     label: "Cancelled" },
  "rescheduled":           { icon: CalendarX,     color: "text-orange-500",  bg: "bg-orange-500/10",  label: "Rescheduled" },
  "room-assigned":         { icon: DoorOpen,      color: "text-indigo-500",  bg: "bg-indigo-500/10",  label: "Room" },
  "appointment-booked":    { icon: CircleDot,     color: "text-[var(--brand-primary)]",   bg: "bg-[var(--brand-primary)]/10",   label: "Booked" },
  "appointment-confirmed": { icon: CalendarCheck, color: "text-emerald-500", bg: "bg-emerald-500/10", label: "Confirmed" },
};

// ─── Feed event pool (appointment-related messages) ───

const eventPool: { type: EventType; message: string }[] = [
  { type: "check-in",              message: "Anita Roy checked in — Dr. Priya Sharma, Dermatology" },
  { type: "consultation-start",    message: "Dr. Rajesh Kumar started consultation with Sneha Iyer (Room 102)" },
  { type: "appointment-booked",    message: "Online booking: Sunita Rao — Dr. Meera Nair, tomorrow 10 AM" },
  { type: "consultation-end",      message: "Dr. Suresh Reddy completed consultation — Rahul Verma (Room 103)" },
  { type: "walk-in",               message: "Walk-in: Deepak Gupta — Fever & headache, assigned to Dr. Amit Patel" },
  { type: "room-assigned",         message: "Anjali Reddy assigned to Room 105 (Dr. Priya Sharma)" },
  { type: "check-out",             message: "Priya Gupta checked out — visit complete" },
  { type: "no-show",               message: "No-show: Arun Mehta — 10:00 AM with Dr. Amit Patel" },
  { type: "appointment-confirmed", message: "Ravi Kumar confirmed 2:30 PM appointment with Dr. Suresh Reddy" },
  { type: "check-in",              message: "Meera Joshi checked in — Vaccination, Token T-018" },
  { type: "consultation-start",    message: "Dr. Amit Patel started consultation with Vikram Patel (Room 201)" },
  { type: "rescheduled",           message: "Rescheduled: Kavita Menon — moved from 11 AM to 3:30 PM, Dr. Anita Desai" },
  { type: "check-in",              message: "Suresh Mehta checked in — General Check-up, Token T-019" },
  { type: "cancelled",             message: "Cancelled: Neha Kapoor — 1:00 PM with Dr. Anita Desai" },
  { type: "room-assigned",         message: "Kiran Das assigned to Room 102 (Dr. Rajesh Kumar)" },
  { type: "appointment-booked",    message: "New booking: Priya Nair — Dr. Rajesh Kumar, Cardiology, today 4 PM" },
  { type: "consultation-end",      message: "Dr. Priya Sharma completed consultation — Anita Roy (Room 105)" },
  { type: "check-out",             message: "Sneha Iyer checked out — follow-up in 2 weeks" },
  { type: "walk-in",               message: "Walk-in: Ramesh Sinha — Back pain, waiting for Dr. Amit Patel" },
  { type: "appointment-confirmed", message: "Anjali Reddy confirmed tomorrow 9:30 AM — Dr. Priya Sharma" },
  { type: "check-in",              message: "Kiran Das checked in — Follow-up, Token T-020" },
  { type: "no-show",               message: "No-show: Deepa Sharma — 11:30 AM with Dr. Meera Nair" },
  { type: "rescheduled",           message: "Rescheduled: Vikram Patel — moved to next Monday 10 AM, Dr. Amit Patel" },
  { type: "consultation-start",    message: "Dr. Anita Desai started consultation with Kavita Menon (Room 301)" },
  { type: "appointment-booked",    message: "Online booking: Arjun Reddy — Dr. Suresh Reddy, General, tomorrow 11 AM" },
];

// ─── Doctor Data ───

interface Doctor {
  name: string;
  avatar: string;
  dept: string;
  status: "available" | "busy" | "break";
  patient?: string;
  done: number;
  total: number;
}

const doctors: Doctor[] = [
  { name: "Dr. Rajesh Kumar",  avatar: "RK", dept: "Cardiology",   status: "busy",      patient: "Sneha Iyer",   done: 5, total: 9 },
  { name: "Dr. Priya Sharma",  avatar: "PS", dept: "Dermatology",  status: "available",                          done: 4, total: 7 },
  { name: "Dr. Amit Patel",    avatar: "AP", dept: "Orthopedics",  status: "busy",      patient: "Vikram Patel", done: 3, total: 8 },
  { name: "Dr. Meera Nair",    avatar: "MN", dept: "Pediatrics",   status: "break",                              done: 4, total: 7 },
  { name: "Dr. Suresh Reddy",  avatar: "SR", dept: "General",      status: "busy",      patient: "Rahul Verma",  done: 6, total: 8 },
  { name: "Dr. Anita Desai",   avatar: "AD", dept: "ENT",          status: "available",                          done: 2, total: 8 },
];

// ─── Waiting Queue Data ───

interface WaitingPt {
  token: string;
  name: string;
  avatar: string;
  doctor: string;
  wait: number;
  priority: "normal" | "urgent" | "vip";
}

const waitingList: WaitingPt[] = [
  { token: "015", name: "Vikram Patel",  avatar: "VP", doctor: "Dr. Amit Patel",   wait: 18, priority: "normal" },
  { token: "016", name: "Anjali Reddy",  avatar: "AR", doctor: "Dr. Priya Sharma", wait: 12, priority: "normal" },
  { token: "017", name: "Kiran Das",     avatar: "KD", doctor: "Dr. Rajesh Kumar", wait: 8,  priority: "vip" },
  { token: "018", name: "Meera Joshi",   avatar: "MJ", doctor: "Dr. Meera Nair",   wait: 5,  priority: "normal" },
  { token: "019", name: "Suresh Mehta",  avatar: "SM", doctor: "Dr. Suresh Reddy", wait: 3,  priority: "urgent" },
  { token: "020", name: "Kavita Menon",  avatar: "KM", doctor: "Dr. Anita Desai",  wait: 1,  priority: "normal" },
];

// ─── Helpers ───

const docStatusStyle: Record<string, { label: string; dot: string }> = {
  available: { label: "Available",    dot: "bg-green-500" },
  busy:      { label: "With Patient", dot: "bg-blue-500" },
  break:     { label: "On Break",     dot: "bg-orange-500" },
};

const formatTime = (d: Date) =>
  d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: true }).toUpperCase();

const timeAgo = (d: Date) => {
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  return `${Math.floor(s / 3600)}h ago`;
};

// ─── Component ───

export function ClinicLiveFeed({ isHeaderPinned = false }: { isHeaderPinned?: boolean }) {
  const [events, setEvents] = useState<FeedEvent[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  const [activeTab, setActiveTab] = useState<"live" | "doctors" | "waiting">("live");
  const feedRef = useRef<HTMLDivElement>(null);
  const idxRef = useRef(0);

  // Seed initial events
  useEffect(() => {
    const now = Date.now();
    const initial: FeedEvent[] = [];
    for (let i = 0; i < 10; i++) {
      const e = eventPool[i];
      initial.push({
        id: `s-${i}`,
        type: e.type,
        message: e.message,
        timestamp: new Date(now - (10 - i) * 40000),
      });
    }
    setEvents(initial);
    idxRef.current = 10;
  }, []);

  // Simulate new events
  useEffect(() => {
    if (isPaused) return;
    const iv = setInterval(() => {
      const e = eventPool[idxRef.current % eventPool.length];
      idxRef.current++;
      const id = `l-${Date.now()}`;
      setEvents((prev) => [{ id, type: e.type, message: e.message, timestamp: new Date(), isNew: true }, ...prev].slice(0, 60));
      setTimeout(() => setEvents((prev) => prev.map((ev) => (ev.id === id ? { ...ev, isNew: false } : ev))), 2500);
    }, 4000 + Math.random() * 4000);
    return () => clearInterval(iv);
  }, [isPaused]);

  // Auto-scroll to top on new event
  useEffect(() => {
    if (feedRef.current) feedRef.current.scrollTop = 0;
  }, [events.length]);

  const patientsIn = waitingList.length + doctors.filter((d) => d.status === "busy").length;
  const avgWait = Math.round(waitingList.reduce((a, b) => a + b.wait, 0) / waitingList.length);
  const availDrs = doctors.filter((d) => d.status === "available").length;

  return (
    <div className="flex flex-col gap-4">
      {/* ── Live Stat Cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard icon={Users} iconColor="text-[var(--brand-primary)]" iconBg="bg-[var(--brand-primary)]/10" label="Patients In Clinic" value={patientsIn} />
        <StatCard icon={Clock} iconColor="text-amber-500" iconBg="bg-amber-500/10" label="In Waiting Room" value={waitingList.length} />
        <StatCard icon={Timer} iconColor="text-pink-500" iconBg="bg-pink-500/10" label="Avg. Wait Time" value={`${avgWait} min`} />
        <StatCard icon={Stethoscope} iconColor="text-green-500" iconBg="bg-green-500/10" label="Doctors Available" value={`${availDrs} / ${doctors.length}`} />
      </div>

      {/* ── Tabs ── */}
      <div className={`sticky ${isHeaderPinned ? "top-[61px]" : "top-0"} z-10 bg-white dark:bg-black`}>
        <div className="flex items-center gap-1 border-b border-gray-200 dark:border-zinc-800">
          {([
            { id: "live" as const, label: "Live", icon: Activity, count: events.length },
            { id: "doctors" as const, label: "Doctors", icon: UserRound, count: doctors.length },
            { id: "waiting" as const, label: "Waiting", icon: ClockArrowUp, count: waitingList.length },
          ]).map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-1.5 px-3 py-2 text-sm border-b-2 transition-colors -mb-px cursor-pointer ${
                activeTab === tab.id
                  ? "border-[var(--brand-primary)] text-[var(--brand-primary)]"
                  : "border-transparent text-gray-500 dark:text-zinc-500 hover:text-gray-700 dark:hover:text-zinc-300"
              }`}
              style={{ fontWeight: activeTab === tab.id ? 600 : 500 }}
            >
              <tab.icon className="w-3.5 h-3.5" />
              {tab.label}
              <span className={`text-[0.625rem] px-1.5 py-0.5 rounded-full ${
                activeTab === tab.id
                  ? "bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]"
                  : "bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500"
              }`} style={{ fontWeight: 600 }}>
                {tab.count}
              </span>
            </button>
          ))}

          {/* Pause/Resume in Live tab */}
          {activeTab === "live" && (
            <div className="ml-auto pb-1">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 gap-1 text-xs text-gray-500 dark:text-zinc-400"
                onClick={() => setIsPaused(!isPaused)}
              >
                {isPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
                {isPaused ? "Resume" : "Pause"}
                {isPaused && (
                  <Badge className="bg-amber-100 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border-0 text-[0.625rem] ml-1">
                    Paused
                  </Badge>
                )}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* ── Tab Content ── */}

      {/* Live Feed */}
      {activeTab === "live" && (
        <div className="flex flex-col gap-3">
          {events.map((event) => {
            const cfg = eventConfig[event.type];
            const Icon = cfg.icon;
            const isNegative = event.type === "no-show" || event.type === "cancelled";
            return (
              <div
                key={event.id}
                className={`rounded-lg border px-4 py-3 flex items-start gap-3 transition-colors ${
                  isNegative
                    ? "border-red-200 dark:border-red-900/40 bg-red-50/50 dark:bg-red-950/10"
                    : event.isNew
                    ? "border-[var(--brand-primary)]/30 dark:border-[var(--brand-primary)]/20 bg-[var(--brand-primary)]/5 dark:bg-[var(--brand-primary)]/5"
                    : "border-gray-200 dark:border-zinc-800 bg-white dark:bg-black"
                }`}
              >
                {/* Icon */}
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0 ${cfg.bg}`}>
                  <Icon className={`w-4 h-4 ${cfg.color}`} />
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className={`text-[0.625rem] px-1.5 py-0.5 rounded ${cfg.bg} ${cfg.color}`} style={{ fontWeight: 600 }}>
                      {cfg.label}
                    </span>
                    {event.isNew && (
                      <span className="text-[0.625rem] text-[var(--brand-primary)]" style={{ fontWeight: 600 }}>NEW</span>
                    )}
                  </div>
                  <p className={`text-sm leading-snug ${isNegative ? "text-red-700 dark:text-red-300" : "text-gray-800 dark:text-zinc-200"}`}>
                    {event.message}
                  </p>
                </div>

                {/* Time */}
                <div className="flex flex-col items-end flex-shrink-0 gap-0.5">
                  <span className="text-[0.625rem] text-gray-400 dark:text-zinc-600 whitespace-nowrap" style={{ fontWeight: 500 }}>
                    {timeAgo(event.timestamp)}
                  </span>
                  <span className="text-[0.625rem] text-gray-300 dark:text-zinc-700 whitespace-nowrap">
                    {formatTime(event.timestamp)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Doctors Grid */}
      {activeTab === "doctors" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {doctors.map((doc) => {
            const st = docStatusStyle[doc.status];
            const pct = Math.round((doc.done / doc.total) * 100);
            return (
              <div
                key={doc.name}
                className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-3 py-2.5 space-y-2"
              >
                <div className="flex items-center gap-2.5">
                  <div className="relative flex-shrink-0">
                    <Avatar className="w-8 h-8">
                      <AvatarFallback className="text-[0.625rem] text-white" style={{ backgroundColor: "var(--brand-primary)", fontWeight: 600 }}>
                        {doc.avatar}
                      </AvatarFallback>
                    </Avatar>
                    <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-black ${st.dot}`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 600 }}>
                      {doc.name}
                    </p>
                    <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 truncate">
                      {doc.status === "busy" && doc.patient ? `with ${doc.patient}` : doc.dept}
                    </p>
                  </div>
                  <Badge
                    className={`text-[0.625rem] border-0 flex-shrink-0 ${
                      doc.status === "available"
                        ? "bg-green-100 dark:bg-green-900/20 text-green-600 dark:text-green-400"
                        : doc.status === "busy"
                        ? "bg-blue-100 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400"
                        : "bg-orange-100 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400"
                    }`}
                  >
                    {st.label}
                  </Badge>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-1 rounded-full bg-gray-100 dark:bg-zinc-800">
                    <div className="h-full rounded-full bg-[var(--brand-primary)]" style={{ width: `${pct}%` }} />
                  </div>
                  <span className="text-[0.625rem] text-gray-500 dark:text-zinc-400 flex-shrink-0" style={{ fontWeight: 600 }}>
                    {doc.done}/{doc.total}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Waiting Queue */}
      {activeTab === "waiting" && (
        <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="divide-y divide-gray-100 dark:divide-zinc-800/40">
            {waitingList.map((pt) => (
              <div
                key={pt.token}
                className={`px-4 py-2.5 flex items-center gap-3 ${
                  pt.priority === "urgent" ? "border-l-2 border-l-red-500" : pt.priority === "vip" ? "border-l-2 border-l-amber-500" : ""
                }`}
              >
                <span className="text-xs text-gray-400 dark:text-zinc-600 w-6 text-center flex-shrink-0" style={{ fontWeight: 700 }}>
                  {pt.token}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm text-gray-900 dark:text-white truncate" style={{ fontWeight: 500 }}>
                      {pt.name}
                    </p>
                    {pt.priority === "urgent" && (
                      <span className="text-[0.5rem] text-red-600 dark:text-red-400 uppercase" style={{ fontWeight: 700 }}>Urgent</span>
                    )}
                    {pt.priority === "vip" && (
                      <span className="text-[0.5rem] text-amber-600 dark:text-amber-400 uppercase" style={{ fontWeight: 700 }}>VIP</span>
                    )}
                  </div>
                  <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 truncate">{pt.doctor}</p>
                </div>
                <span
                  className={`text-xs flex-shrink-0 ${
                    pt.wait > 15 ? "text-red-500" : pt.wait > 8 ? "text-amber-500" : "text-gray-400 dark:text-zinc-500"
                  }`}
                  style={{ fontWeight: 600 }}
                >
                  {pt.wait}m
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Stat Card ───

function StatCard({
  icon: Icon,
  iconColor,
  iconBg,
  label,
  value,
}: {
  icon: any;
  iconColor: string;
  iconBg: string;
  label: string;
  value: string | number;
}) {
  return (
    <div className="rounded-lg border border-gray-200 dark:border-zinc-800 bg-white dark:bg-black px-4 py-3">
      <div className="flex items-center gap-3">
        <div className={`w-9 h-9 rounded-lg ${iconBg} flex items-center justify-center flex-shrink-0`}>
          <Icon className={`w-4 h-4 ${iconColor}`} />
        </div>
        <div>
          <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500" style={{ fontWeight: 500 }}>{label}</p>
          <p className="text-lg text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{value}</p>
        </div>
      </div>
    </div>
  );
}

