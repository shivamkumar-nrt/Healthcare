"use client";

/* eslint-disable react-hooks/set-state-in-effect, @typescript-eslint/no-explicit-any */
// @ts-nocheck
import {
  Phone,
  Clock,
  Calendar,
  User as UserIcon,
  ArrowUpRight,
  ArrowDownLeft,
  Play,
  Pause,
  FileText,
  Link2,
  ExternalLink,
  Tag,
  StickyNote,
  Volume2,
  Copy,
  X,
} from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  SHEET_BRAND_HEADER_CHIP_CLASS,
  SHEET_BRAND_HEADER_ICON_BUTTON_CLASS,
  SHEET_BRAND_HEADER_TILE_CLASS,
} from "@/components/ui/sheet-styles";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useState, useRef, useEffect } from "react";
import { toast } from "sonner";
import { displayRef } from "@/lib/display-ref";

export interface CallRecord {
  id: string;
  direction: "inbound" | "outbound";
  patientName: string;
  patientPhone: string;
  patientId: string | null;
  agentName: string;
  agentRole: string;
  status: string;
  duration: number;
  startTime: string;
  endTime: string | null;
  hasRecording: boolean;
  recordingUrl: string | null;
  hasTranscription: boolean;
  transcription: { speaker: string; speakerName: string; timestamp: string; text: string }[] | null;
  notes: string;
  tags: string[];
  linkedConsultationId: string | null;
}

interface QuickViewCallProps {
  call: CallRecord | null;
  open: boolean;
  onClose: () => void;
  onViewFull?: (id: string) => void;
  onCallAgain?: (phone: string) => void;
}

const statusConfig: Record<string, { bg: string; text: string }> = {
  connected: {
    bg: "bg-green-500/10 border-green-200 dark:border-green-800",
    text: "text-green-600 dark:text-green-400",
  },
  missed: {
    bg: "bg-red-500/10 border-red-200 dark:border-red-800",
    text: "text-red-500 dark:text-red-400",
  },
  busy: {
    bg: "bg-amber-500/10 border-amber-200 dark:border-amber-800",
    text: "text-amber-600 dark:text-amber-400",
  },
  "no-answer": {
    bg: "bg-red-500/10 border-red-200 dark:border-red-800",
    text: "text-red-500 dark:text-red-400",
  },
  voicemail: {
    bg: "bg-purple-500/10 border-purple-200 dark:border-purple-800",
    text: "text-purple-600 dark:text-purple-400",
  },
};

const speakerDots: Record<string, string> = {
  doctor: "#3b82f6",
  agent: "#3b82f6",
  patient: "#22c55e",
  system: "#8b5cf6",
};

function formatDuration(seconds: number): string {
  if (seconds === 0) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s}s`;
  return `${m}m ${s.toString().padStart(2, "0")}s`;
}

function formatDate(isoStr: string): string {
  return new Date(isoStr).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatTime(isoStr: string): string {
  return new Date(isoStr).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function QuickViewCall({
  call,
  open,
  onClose,
  onViewFull,
  onCallAgain,
}: QuickViewCallProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const playInterval = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    if (!open) {
      setIsPlaying(false);
      setPlayProgress(0);
      if (playInterval.current) clearInterval(playInterval.current);
    }
    return () => {
      if (playInterval.current) clearInterval(playInterval.current);
    };
  }, [open]);

  const togglePlay = () => {
    if (!call) return;
    if (isPlaying) {
      if (playInterval.current) clearInterval(playInterval.current);
      setIsPlaying(false);
    } else {
      setIsPlaying(true);
      playInterval.current = setInterval(() => {
        setPlayProgress((p) => {
          if (p >= 100) {
            clearInterval(playInterval.current!);
            setIsPlaying(false);
            return 0;
          }
          return p + 0.5;
        });
      }, 100);
    }
  };

  const copyTranscript = () => {
    if (!call?.transcription) return;
    const text = call.transcription
      .map((s) => `[${s.timestamp}] ${s.speakerName}: ${s.text}`)
      .join("\n\n");
    navigator.clipboard.writeText(text);
    toast.success("Transcript copied to clipboard.");
  };

  if (!call) return null;

  const sc = statusConfig[call.status] || statusConfig["missed"];
  const statusLabel = call.status === "no-answer" ? "No Answer" : call.status.charAt(0).toUpperCase() + call.status.slice(1);

  return (
    <Sheet open={open} onOpenChange={onClose}>
      <SheetContent className="w-full sm:max-w-lg bg-white dark:bg-black border-l border-gray-200 dark:border-zinc-800 p-0 gap-0 flex flex-col h-full overflow-hidden [&>button:last-child]:hidden">
        {/* Header */}
        <SheetHeader variant="brand" className="pr-5">
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${SHEET_BRAND_HEADER_TILE_CLASS}`}
              >
                {call.direction === "inbound" ? (
                  <ArrowDownLeft className="w-5 h-5" />
                ) : (
                  <ArrowUpRight className="w-5 h-5" />
                )}
              </div>
              <div>
                <SheetTitle>
                  {call.patientName}
                </SheetTitle>
                <SheetDescription>
                  {call.patientPhone} &middot; {call.direction === "inbound" ? "Inbound" : "Outbound"}
                </SheetDescription>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge
                variant="outline"
                className={`text-[0.625rem] px-1.5 py-0 ${sc.text} ${SHEET_BRAND_HEADER_CHIP_CLASS}`}
              >
                {statusLabel}
              </Badge>
              <button
                onClick={onClose}
                className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors ${SHEET_BRAND_HEADER_ICON_BUTTON_CLASS}`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </SheetHeader>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {/* Call Summary */}
          <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
            <div className="grid grid-cols-2 gap-3">
              <DetailRow icon={Clock} label="Duration" value={formatDuration(call.duration)} />
              <DetailRow icon={Calendar} label="Date" value={formatDate(call.startTime)} />
              <DetailRow icon={Clock} label="Time" value={formatTime(call.startTime)} />
              <DetailRow icon={UserIcon} label="Agent" value={call.agentName} />
              {call.patientId && (
                <DetailRow icon={UserIcon} label="Patient ID" value={call.patientId} />
              )}
              {call.linkedConsultationId && (
                <DetailRow icon={Link2} label="Consultation" value={call.linkedConsultationId} />
              )}
            </div>
          </div>

          {/* Tags */}
          {call.tags.length > 0 && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <div className="flex items-center gap-1.5 flex-wrap">
                <Tag className="w-3.5 h-3.5 text-gray-400" />
                {call.tags.map((tag) => (
                  <Badge
                    key={tag}
                    variant="outline"
                    className="text-[0.625rem] px-2 py-0.5"
                  >
                    {tag}
                  </Badge>
                ))}
              </div>
            </div>
          )}

          {/* Recording Player */}
          {call.hasRecording && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <h4
                className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-3"
                style={{ fontWeight: 600 }}
              >
                Recording
              </h4>
              <div className="flex items-center gap-3">
                <button
                  onClick={togglePlay}
                  className="w-9 h-9 rounded-full flex items-center justify-center text-white shrink-0"
                  style={{ backgroundColor: "var(--brand-primary)" }}
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5" />
                  ) : (
                    <Play className="w-3.5 h-3.5 ml-0.5" />
                  )}
                </button>
                <div className="flex-1">
                  <div className="w-full bg-gray-200 dark:bg-zinc-800 rounded-full h-1.5 cursor-pointer">
                    <div
                      className="h-1.5 rounded-full transition-all"
                      style={{
                        width: `${playProgress}%`,
                        backgroundColor: "var(--brand-primary)",
                      }}
                    />
                  </div>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                      {formatDuration(Math.floor((call.duration * playProgress) / 100))}
                    </span>
                    <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">
                      {formatDuration(call.duration)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Transcription Preview */}
          {call.hasTranscription && call.transcription && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <div className="flex items-center justify-between mb-3">
                <h4
                  className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                  style={{ fontWeight: 600 }}
                >
                  Transcription
                </h4>
                <button
                  onClick={copyTranscript}
                  className="inline-flex items-center gap-1 text-xs text-[var(--brand-primary)] hover:underline"
                >
                  <Copy className="w-3 h-3" />
                  Copy
                </button>
              </div>
              <div className="space-y-3 max-h-[280px] overflow-y-auto">
                {call.transcription.map((segment, idx) => {
                  const dotColor = speakerDots[segment.speaker] || speakerDots.system;
                  return (
                    <div key={idx} className="flex gap-2.5">
                      <div className="shrink-0 mt-1.5">
                        <div
                          className="w-2 h-2 rounded-full"
                          style={{ backgroundColor: dotColor }}
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[0.6875rem] text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>
                            {segment.speakerName}
                          </span>
                          <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">
                            {segment.timestamp}
                          </span>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-zinc-400 leading-relaxed">
                          &ldquo;{segment.text}&rdquo;
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Notes */}
          {call.notes && (
            <div className="p-4 border-b border-gray-200 dark:border-zinc-800">
              <h4
                className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider mb-2"
                style={{ fontWeight: 600 }}
              >
                Notes
              </h4>
              <p className="text-sm text-gray-600 dark:text-zinc-400">
                {call.notes}
              </p>
            </div>
          )}

          {/* Meta */}
          <div className="p-4">
            <div className="flex items-center justify-between text-[0.6875rem] text-gray-400 dark:text-zinc-500">
              {displayRef(call.id) ? <span>Call ID: {displayRef(call.id)}</span> : null}
              <span>{call.agentRole}</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
          <div className="flex flex-col gap-2">
            {onCallAgain && (
              <Button
                className="w-full text-white"
                style={{ backgroundColor: "var(--brand-primary)" }}
                onClick={() => onCallAgain(call.patientPhone)}
              >
                <Phone className="w-4 h-4 mr-1.5" />
                Call Again
              </Button>
            )}
            <Button
              variant="outline"
              className="w-full border-gray-200 dark:border-zinc-700"
              onClick={() => onViewFull?.(call.id)}
            >
              View Full Details
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: any;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="w-3.5 h-3.5 text-gray-400 dark:text-zinc-500 mt-0.5 shrink-0" />
      <div className="min-w-0">
        <p className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{label}</p>
        <p
          className="text-sm text-gray-700 dark:text-zinc-300 truncate"
          style={{ fontWeight: 500 }}
        >
          {value}
        </p>
      </div>
    </div>
  );
}


