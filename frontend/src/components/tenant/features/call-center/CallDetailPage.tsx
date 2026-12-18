"use client";

 
// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { PageHeader } from "@/components/tenant/dashboard/components/PageHeader";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import {
  ArrowLeft,
  ArrowUpRight,
  ArrowDownLeft,
  Phone,
  Clock,
  Calendar,
  Play,
  Pause,
  Download,
  Copy,
  StickyNote,
  User as UserIcon,
  FileText,
  Link2,
  ExternalLink,
  Tag,
  Pencil,
  Save,
  Volume2,
} from "lucide-react";
import { toast } from "sonner";
import { useTenantDashboardContext } from "@/components/tenant/dashboard/tenant-dashboard-context";
import { useAuth } from "@/contexts/AuthContext";
import {
  callCenterService,
  type CallCenterCall,
} from "@/services/call-center.service";
import { usePatientDetailModal } from "@/components/tenant/features/patients/patient-detail-modal-context";

const statusConfig: Record<string, { label: string; bg: string; color: string }> = {
  completed: { label: "Connected", bg: "#dcfce7", color: "#166534" },
  missed: { label: "Missed", bg: "#fee2e2", color: "#991b1b" },
  failed: { label: "Busy", bg: "#fef3c7", color: "#92400e" },
  ringing: { label: "No Answer", bg: "#fee2e2", color: "#991b1b" },
  queued: { label: "Voicemail", bg: "#ede9fe", color: "#5b21b6" },
};

const speakerColors: Record<string, { dot: string }> = {
  doctor: { dot: "#3b82f6" },
  agent: { dot: "#3b82f6" },
  patient: { dot: "#22c55e" },
  system: { dot: "#8b5cf6" },
};

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return minutes > 0 ? `${minutes}m ${remainingSeconds}s` : `${remainingSeconds}s`;
}

function formatTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function transcriptText(segment: Record<string, unknown>, key: string) {
  return typeof segment[key] === "string" ? String(segment[key]) : "";
}

export function CallDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id;
  const { isHeaderPinned, setIsHeaderPinned, navigateTo } =
    useTenantDashboardContext();
  const { openPatientDetail } = usePatientDetailModal();
  const { can } = useAuth();
  const canCreateCall = can("call_center", "create");
  const canUpdateCall = can("call_center", "update");

  const [call, setCall] = useState<CallCenterCall | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const playInterval = useRef<NodeJS.Timeout | null>(null);
  const [isEditingNotes, setIsEditingNotes] = useState(false);
  const [editedNotes, setEditedNotes] = useState("");

  useEffect(() => {
    if (!id) return;
    callCenterService
      .getCallById(id)
      .then((response) => {
        setCall(response);
        setEditedNotes(response.notes || "");
      })
      .catch((error) => toast.error(error.message || "Unable to load call"));
  }, [id]);

  useEffect(() => {
    return () => {
      if (playInterval.current) clearInterval(playInterval.current);
    };
  }, []);

  const togglePlay = () => {
    if (isPlaying) {
      if (playInterval.current) clearInterval(playInterval.current);
      setIsPlaying(false);
      return;
    }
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
  };

  const handleSaveNotes = async () => {
    if (!call) return;
    try {
      const updated = await callCenterService.updateNotes(call.id, {
        notes: editedNotes,
      });
      setCall(updated);
      setIsEditingNotes(false);
      toast.success("Call notes updated.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to update notes");
    }
  };

  const copyTranscript = () => {
    if (!call?.transcript.length) return;
    const text = call.transcript
      .map((segment) => {
        const timestamp = transcriptText(segment, "timestamp");
        const speakerName = transcriptText(segment, "speakerName") || "Speaker";
        const textValue = transcriptText(segment, "text");
        return `[${timestamp}] ${speakerName}: ${textValue}`;
      })
      .join("\n\n");
    navigator.clipboard.writeText(text);
    toast.success("Full transcript copied to clipboard.");
  };

  const handleCallAgain = async () => {
    if (!call) return;
    try {
      const created = await callCenterService.createCall({
        direction: "outbound",
        contactName: call.contactName,
        contactPhone: call.contactPhone,
        status: "queued",
        notes: `Follow-up call queued from ${call.callNumber}.`,
      });
      toast.success(`Call ${created.callNumber} queued`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Unable to queue call");
    }
  };

  if (!call) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="text-center">
          <Phone className="w-12 h-12 mx-auto text-gray-300 dark:text-zinc-600 mb-3" />
          <p className="text-sm text-gray-500 dark:text-zinc-400">Call not found</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => navigateTo("/call-center/calls")}>
            Back to Call Logs
          </Button>
        </div>
      </div>
    );
  }

  const sConfig = statusConfig[call.status];
  const tags = Array.isArray(call.metadata.tags) ? call.metadata.tags.map(String) : [];

  return (
    <>
      <PageHeader
        title="Call Detail"
        breadcrumbs={[
          { label: "Call Center", onClick: () => navigateTo("/call-center/dashboard") },
          { label: "Call Logs", onClick: () => navigateTo("/call-center/calls") },
          { label: call.callNumber },
        ]}
        actions={[
          { label: "Back", icon: ArrowLeft, onClick: () => navigateTo("/call-center/calls"), variant: "outline" },
          ...(canCreateCall ? [{ label: "Call Again", icon: Phone, onClick: () => void handleCallAgain(), variant: "primary" as const }] : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onTogglePin={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className={`px-4 pb-4 space-y-4 ${isHeaderPinned ? "pt-4" : ""}`}>
        <Card className="p-4 border-gray-200 dark:border-zinc-800">
          <div className="flex flex-wrap items-start gap-6">
            <div className="w-12 h-12 rounded-lg flex items-center justify-center shrink-0" style={{ backgroundColor: call.direction === "inbound" ? "#dbeafe" : "#dcfce7" }}>
              {call.direction === "inbound" ? <ArrowDownLeft className="w-6 h-6 text-blue-600" /> : <ArrowUpRight className="w-6 h-6 text-green-600" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base text-gray-900 dark:text-white" style={{ fontWeight: 700 }}>{call.contactName}</h2>
                <Badge className="text-[0.625rem] px-2 py-0.5 border-0" style={{ backgroundColor: sConfig?.bg, color: sConfig?.color }}>{sConfig?.label}</Badge>
                <Badge className="text-[0.625rem] px-2 py-0.5 border-0" style={{ backgroundColor: call.direction === "inbound" ? "#dbeafe" : "#dcfce7", color: call.direction === "inbound" ? "#1e40af" : "#166534" }}>
                  {call.direction === "inbound" ? "Inbound" : "Outbound"}
                </Badge>
              </div>
              <div className="flex items-center gap-4 mt-2 text-xs text-gray-500 dark:text-zinc-500 flex-wrap">
                <span className="flex items-center gap-1"><Phone className="w-3.5 h-3.5" />{call.contactPhone}</span>
                <span className="flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{formatDuration(call.durationSeconds)}</span>
                <span className="flex items-center gap-1"><Calendar className="w-3.5 h-3.5" />{formatDate(call.startedAt)} at {formatTime(call.startedAt)}</span>
                <span className="flex items-center gap-1"><UserIcon className="w-3.5 h-3.5" />{call.agentName || "Unassigned"}</span>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {call.patientId && (
                <Button variant="outline" size="sm" onClick={() => call.patientId && openPatientDetail(call.patientId, call.contactName)}>
                  <UserIcon className="w-3.5 h-3.5 mr-1.5" />
                  Patient Profile
                </Button>
              )}
              {typeof call.metadata.linkedConsultationId === "string" && (
                <Button variant="outline" size="sm" onClick={() => navigateTo(`/opd/consultations/${call.metadata.linkedConsultationId}/view`)}>
                  <Link2 className="w-3.5 h-3.5 mr-1.5" />
                  Consultation
                </Button>
              )}
            </div>
          </div>

          {tags.length > 0 && (
            <div className="flex items-center gap-1.5 mt-3 pt-3 border-t border-gray-100 dark:border-zinc-800">
              <Tag className="w-3.5 h-3.5 text-gray-400" />
              {tags.map((tag) => <Badge key={tag} variant="outline" className="text-[0.625rem] px-2 py-0.5">{tag}</Badge>)}
            </div>
          )}
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-4">
            {call.recordingUrl && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
                <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-gray-400" />
                    <span className="text-sm text-gray-900 dark:text-white">Recording</span>
                  </div>
                  <Button variant="ghost" size="sm" className="text-xs" asChild>
                    <a href={call.recordingUrl} target="_blank" rel="noreferrer">
                      <Download className="w-3.5 h-3.5 mr-1.5" />
                      Download
                    </a>
                  </Button>
                </div>
                <div className="px-4 md:px-6 py-4">
                  <div className="flex items-center gap-3">
                    <button onClick={togglePlay} className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0" style={{ backgroundColor: "var(--brand-primary)" }}>
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                    </button>
                    <div className="flex-1">
                      <div className="w-full bg-gray-100 dark:bg-zinc-800 rounded-full h-1.5 cursor-pointer">
                        <div className="h-1.5 rounded-full transition-all" style={{ width: `${playProgress}%`, backgroundColor: "var(--brand-primary)" }} />
                      </div>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{formatDuration(Math.floor((call.durationSeconds * playProgress) / 100))}</span>
                        <span className="text-[0.6875rem] text-gray-400 dark:text-zinc-500">{formatDuration(call.durationSeconds)}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {call.transcript.length > 0 && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
                <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-gray-400" />
                    <span className="text-sm text-gray-900 dark:text-white">Transcription</span>
                    <Badge variant="secondary" className="text-[0.625rem] px-1.5 py-0 bg-blue-500/10 text-blue-600 dark:text-blue-400">AI Generated</Badge>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" className="text-xs" onClick={copyTranscript}>
                      <Copy className="w-3.5 h-3.5 mr-1.5" />
                      Copy
                    </Button>
                    <Button variant="ghost" size="sm" className="text-xs" onClick={() => toast.success("Added to consultation notes.")}>
                      <StickyNote className="w-3.5 h-3.5 mr-1.5" />
                      Add to Notes
                    </Button>
                  </div>
                </div>
                <div className="px-4 md:px-6 py-4 space-y-4 max-h-[500px] overflow-y-auto">
                  {call.transcript.map((segment, idx) => {
                    const speaker = transcriptText(segment, "speaker") || "system";
                    const sc = speakerColors[speaker] || speakerColors.system;
                    return (
                      <div key={idx} className="flex gap-3">
                        <div className="shrink-0 mt-1.5"><div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: sc.dot }} /></div>
                        <div className="flex-1">
                          <div className="flex items-center gap-2 mb-0.5">
                            <span className="text-xs text-gray-900 dark:text-white" style={{ fontWeight: 500 }}>{transcriptText(segment, "speakerName") || "Speaker"}</span>
                            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500">{transcriptText(segment, "timestamp")}</span>
                          </div>
                          <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">&ldquo;{transcriptText(segment, "text")}&rdquo;</p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {!call.transcript.length && call.recordingUrl && (
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black p-6 text-center">
                <FileText className="w-8 h-8 text-gray-300 dark:text-zinc-600 mx-auto mb-2" />
                <p className="text-sm text-gray-500 dark:text-zinc-400" style={{ fontWeight: 500 }}>No transcription available</p>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-1 mb-3">This recording hasn&apos;t been transcribed yet</p>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
              <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <StickyNote className="w-4 h-4 text-gray-400" />
                  <span className="text-sm text-gray-900 dark:text-white">Call Notes</span>
                </div>
                {!canUpdateCall ? null : !isEditingNotes ? (
                  <Button variant="ghost" size="sm" className="text-xs" onClick={() => { setEditedNotes(call.notes || ""); setIsEditingNotes(true); }}>
                    <Pencil className="w-3.5 h-3.5 mr-1.5" />
                    Edit
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" className="text-xs" onClick={() => void handleSaveNotes()}>
                    <Save className="w-3.5 h-3.5 mr-1.5" />
                    Save
                  </Button>
                )}
              </div>
              <div className="px-4 md:px-6 py-4">
                {isEditingNotes ? <Textarea value={editedNotes} onChange={(e) => setEditedNotes(e.target.value)} rows={5} autoFocus /> : <p className="text-sm text-gray-600 dark:text-zinc-400 leading-relaxed">{call.notes || "No notes added yet."}</p>}
              </div>
            </div>

            <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
              <div className="px-4 md:px-6 py-3 border-b border-gray-200 dark:border-zinc-800">
                <span className="text-sm text-gray-900 dark:text-white">Call Summary</span>
              </div>
              <div className="px-4 md:px-6 py-4 space-y-3 text-sm">
                {[
                  { label: "Call ID", value: call.callNumber },
                  { label: "Direction", value: call.direction === "inbound" ? "Inbound" : "Outbound" },
                  { label: "Duration", value: formatDuration(call.durationSeconds) },
                  { label: "Agent", value: call.agentName || "Unassigned" },
                  { label: "Patient ID", value: call.patientNumber || "Not linked" },
                  { label: "Recording", value: call.recordingUrl ? "Yes" : "No" },
                  { label: "Transcription", value: call.transcript.length > 0 ? "Yes" : "No" },
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between">
                    <span className="text-gray-500 dark:text-zinc-500">{row.label}</span>
                    <span className="text-gray-900 dark:text-zinc-300" style={{ fontWeight: 500 }}>{row.value}</span>
                  </div>
                ))}
                {typeof call.metadata.linkedConsultationId === "string" && (
                  <div className="flex items-center justify-between">
                    <span className="text-gray-500 dark:text-zinc-500">Consultation</span>
                    <button className="text-[var(--brand-primary)] hover:underline text-sm flex items-center gap-1" style={{ fontWeight: 500 }} onClick={() => navigateTo(`/opd/consultations/${call.metadata.linkedConsultationId}/view`)}>
                      {String(call.metadata.linkedConsultationId)}
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
