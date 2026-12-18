export interface AiPrescriptionSuggestionDraft {
  id: string;
  medication: string;
  type: string | null;
  dosage: string | null;
  frequency: string | null;
  route: string | null;
  duration: string | null;
  instructions: string | null;
  quantity: string | null;
  refills: string | null;
  rawText: string | null;
  /** When to take it and when to start, if the conversation said so. */
  timing?: string | null;
  startFrom?: string | null;
}

export interface AiTranscriptEntry {
  id: string;
  text: string;
  speakerLabel: string;
  startedAtMs: number | null;
  endedAtMs: number | null;
  isFinal: boolean;
}

export interface AiTranscriptDisplayEntry extends AiTranscriptEntry {
  role: "Doctor" | "Patient";
}

export type PlainAiPrescriptionSuggestionDraft = Omit<
  AiPrescriptionSuggestionDraft,
  "id"
>;

export type AiPrescriptionSessionPhase =
  | "idle"
  | "connecting"
  | "recording"
  | "paused"
  | "stopping";

export type AiPrescriptionBackgroundSupport =
  | "desktop-best-effort"
  | "unsupported";

export type AiPrescriptionLifecycleTrigger =
  | "visibility_hidden"
  | "pagehide"
  | "beforeunload";

export type AiPrescriptionLifecycleAction =
  | "continue"
  | "stop_and_save_draft"
  | "none";

export type AiPrescriptionBackgroundState =
  | "desktop_hidden_recording"
  | "unsupported_saved_draft"
  | null;

export interface AiPrescriptionPlaybackRecording {
  url: string;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
}

export const AI_AUDIO_WAVEFORM_POINT_COUNT = 96;

// Keep in sync with MAX_AUDIO_UPLOAD_BYTES in
// backend/src/modules-tenant/appointments/ai-prescription-processing.service.ts.
// Oversized uploads are rejected here because the server-side failure arrives as
// a torn connection: the proxy returns its own HTML error page, so the browser
// only ever sees a generic message.
export const AI_AUDIO_MAX_UPLOAD_BYTES = 14 * 1024 * 1024;

function formatAudioSizeMb(sizeBytes: number): string {
  return `${(sizeBytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function toOversizedAiAudioMessage(sizeBytes: number): string {
  return `Audio file is ${formatAudioSizeMb(sizeBytes)}. Maximum is ${formatAudioSizeMb(
    AI_AUDIO_MAX_UPLOAD_BYTES,
  )} - trim the recording or split it into shorter parts.`;
}

const AI_AUDIO_INTERNAL_SERVER_ERROR_MESSAGE =
  "AI processing failed on the server. Please retry; if it happens again, ask an admin to check the AI service configuration and pending database migrations.";
const AI_AUDIO_UNAVAILABLE_ERROR_MESSAGE =
  "AI could not transcribe or analyze this audio. Check that the recording is clear and try again.";
const AI_AUDIO_UNSUPPORTED_FORMAT_ERROR_MESSAGE =
  "Unsupported audio format. Upload MP3/MPEG, WAV, M4A, WebM, OGG, AAC, or FLAC audio.";

function slugifySuggestionPart(value: string | null | undefined): string {
  return (value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function toReadableAiPrescriptionErrorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return "Unable to process recorded consultation audio.";
  }

  const message = error.message.trim();
  if (!message) {
    return "Unable to process recorded consultation audio.";
  }

  const normalized = message.toLowerCase();
  if (normalized === "internal server error") {
    return AI_AUDIO_INTERNAL_SERVER_ERROR_MESSAGE;
  }
  if (normalized.includes("unsupported audio format")) {
    return AI_AUDIO_UNSUPPORTED_FORMAT_ERROR_MESSAGE;
  }
  if (normalized.includes("unable to process consultation audio")) {
    return AI_AUDIO_UNAVAILABLE_ERROR_MESSAGE;
  }
  if (
    normalized.includes("failed to fetch") ||
    normalized.includes("networkerror")
  ) {
    return "Unable to reach the server. Check your connection and try again.";
  }

  return message;
}

export function mapSpeakerLabelToRole(
  speakerLabel: string,
  isSpeakerMapSwapped: boolean,
): "Doctor" | "Patient" {
  const normalized = speakerLabel.trim().toLowerCase();
  const isPrimarySpeaker =
    normalized === "speaker_0" ||
    normalized === "speaker 0" ||
    normalized === "speaker-a" ||
    normalized === "speaker_a" ||
    normalized === "speaker a" ||
    normalized === "doctor";

  if (isPrimarySpeaker) {
    return isSpeakerMapSwapped ? "Patient" : "Doctor";
  }

  return isSpeakerMapSwapped ? "Doctor" : "Patient";
}

export function toTranscriptDisplayEntries(
  entries: AiTranscriptEntry[],
  isSpeakerMapSwapped: boolean,
): AiTranscriptDisplayEntry[] {
  return entries
    .filter((entry) => entry.text.trim().length > 0)
    .map((entry) => ({
      ...entry,
      role: mapSpeakerLabelToRole(entry.speakerLabel, isSpeakerMapSwapped),
    }));
}

export function buildPersistedTranscriptLines(
  entries: AiTranscriptEntry[],
  isSpeakerMapSwapped: boolean,
): string[] {
  return toTranscriptDisplayEntries(
    entries.filter((entry) => entry.isFinal),
    isSpeakerMapSwapped,
  ).map((entry) => `${entry.role}: ${entry.text.trim()}`);
}

export function parsePersistedTranscriptLines(
  transcriptLines: string[],
): AiTranscriptEntry[] {
  const parsedEntries: Array<AiTranscriptEntry | null> = transcriptLines.map(
    (line, index) => {
      const trimmed = line.trim();
      if (!trimmed) {
        return null;
      }

      const doctorMatch = trimmed.match(/^doctor:\s*(.+)$/i);
      if (doctorMatch) {
        return {
          id: `persisted-${index}`,
          text: doctorMatch[1] ?? "",
          speakerLabel: "speaker_0",
          startedAtMs: null,
          endedAtMs: null,
          isFinal: true,
        } satisfies AiTranscriptEntry;
      }

      const patientMatch = trimmed.match(/^patient:\s*(.+)$/i);
      if (patientMatch) {
        return {
          id: `persisted-${index}`,
          text: patientMatch[1] ?? "",
          speakerLabel: "speaker_1",
          startedAtMs: null,
          endedAtMs: null,
          isFinal: true,
        } satisfies AiTranscriptEntry;
      }

      return {
        id: `persisted-${index}`,
        text: trimmed,
        speakerLabel: index % 2 === 0 ? "speaker_0" : "speaker_1",
        startedAtMs: null,
        endedAtMs: null,
        isFinal: true,
      } satisfies AiTranscriptEntry;
    },
  );

  return parsedEntries.filter(
    (entry): entry is AiTranscriptEntry => entry !== null,
  );
}

export function normalizeSuggestionDrafts(
  suggestions: PlainAiPrescriptionSuggestionDraft[],
): AiPrescriptionSuggestionDraft[] {
  return suggestions.map((suggestion, index) => ({
    id: [
      "ai",
      slugifySuggestionPart(suggestion.medication),
      slugifySuggestionPart(suggestion.dosage),
      slugifySuggestionPart(suggestion.frequency),
      String(index),
    ].join("-"),
    ...suggestion,
  }));
}

export function stripSuggestionDraftIds(
  suggestions: AiPrescriptionSuggestionDraft[],
): PlainAiPrescriptionSuggestionDraft[] {
  return suggestions.map((suggestion) => ({
    medication: suggestion.medication,
    type: suggestion.type,
    dosage: suggestion.dosage,
    frequency: suggestion.frequency,
    route: suggestion.route,
    duration: suggestion.duration,
    instructions: suggestion.instructions,
    quantity: suggestion.quantity,
    refills: suggestion.refills,
    rawText: suggestion.rawText,
    timing: suggestion.timing ?? null,
    startFrom: suggestion.startFrom ?? null,
  }));
}


export function mergeContinuedAiSessionData(input: {
  previousTranscriptLines: string[];
  previousSuggestions: PlainAiPrescriptionSuggestionDraft[];
  nextTranscriptLines: string[];
  nextSuggestions: PlainAiPrescriptionSuggestionDraft[];
}): {
  transcriptLines: string[];
  suggestions: PlainAiPrescriptionSuggestionDraft[];
} {
  return {
    transcriptLines: [
      ...input.previousTranscriptLines,
      ...input.nextTranscriptLines,
    ].filter((line) => line.trim().length > 0),
    suggestions: [...input.previousSuggestions, ...input.nextSuggestions].filter(
      (suggestion) => suggestion.medication.trim().length > 0,
    ),
  };
}

export function mergeAudioRecordingBlobs(
  blobs: Blob[],
  preferredMimeType?: string,
): Blob | null {
  const parts = blobs.filter((blob) => blob.size > 0);
  if (parts.length === 0) {
    return null;
  }

  return new Blob(parts, {
    type:
      preferredMimeType?.trim() ||
      parts.find((blob) => blob.type.trim().length > 0)?.type ||
      "audio/webm",
  });
}

export function classifyAiPrescriptionBackgroundSupport(input: {
  userAgent?: string | null;
  maxTouchPoints?: number | null;
}): AiPrescriptionBackgroundSupport {
  const userAgent = (input.userAgent ?? "").toLowerCase();
  const maxTouchPoints = input.maxTouchPoints ?? 0;
  const mobilePattern =
    /android|iphone|ipad|ipod|mobile|tablet|silk|kindle|blackberry|opera mini|opera mobi|windows phone/;

  if (maxTouchPoints > 0 || mobilePattern.test(userAgent)) {
    return "unsupported";
  }

  return "desktop-best-effort";
}

export function resolveAiPrescriptionLifecycleAction(input: {
  phase: AiPrescriptionSessionPhase;
  trigger: AiPrescriptionLifecycleTrigger;
  backgroundSupport: AiPrescriptionBackgroundSupport;
}): AiPrescriptionLifecycleAction {
  if (input.phase !== "recording" && input.phase !== "paused") {
    return "none";
  }

  if (input.trigger === "visibility_hidden") {
    return input.backgroundSupport === "desktop-best-effort"
      ? "continue"
      : "stop_and_save_draft";
  }

  return "stop_and_save_draft";
}

export function resolveAiPrescriptionPlaybackRecording(input: {
  persistedRecording?: AiPrescriptionPlaybackRecording | null;
  draftRecording?: AiPrescriptionPlaybackRecording | null;
  preferDraftRecording?: boolean;
}): AiPrescriptionPlaybackRecording | null {
  if (input.preferDraftRecording) {
    return input.draftRecording ?? input.persistedRecording ?? null;
  }

  return input.persistedRecording ?? input.draftRecording ?? null;
}

export function resolveAiPrescriptionElapsedSeconds(input: {
  accumulatedMs: number;
  startedAtMs?: number | null;
  nowMs: number;
}): number {
  const startedAtMs = input.startedAtMs ?? null;
  const liveElapsedMs =
    startedAtMs === null ? 0 : Math.max(0, input.nowMs - startedAtMs);

  return Math.floor((Math.max(0, input.accumulatedMs) + liveElapsedMs) / 1000);
}

export function canPauseAiPrescriptionSession(
  phase: AiPrescriptionSessionPhase,
): boolean {
  return phase === "recording";
}

export function canResumeAiPrescriptionSession(
  phase: AiPrescriptionSessionPhase,
): boolean {
  return phase === "paused";
}

export function canStopAiPrescriptionSession(
  phase: AiPrescriptionSessionPhase,
): boolean {
  return phase === "recording" || phase === "paused";
}

export function createEmptyAudioWaveformSamples(
  pointCount: number = AI_AUDIO_WAVEFORM_POINT_COUNT,
): number[] {
  return Array.from({ length: pointCount }, () => 0);
}

export function buildAudioWaveformSamples(
  input: Float32Array,
  pointCount: number = AI_AUDIO_WAVEFORM_POINT_COUNT,
): number[] {
  if (pointCount <= 0) {
    return [];
  }

  if (input.length === 0) {
    return createEmptyAudioWaveformSamples(pointCount);
  }

  const step = Math.max(1, Math.floor(input.length / pointCount));

  return Array.from({ length: pointCount }, (_, index) => {
    const sampleIndex = Math.min(input.length - 1, index * step);
    return Number(Math.max(-1, Math.min(1, input[sampleIndex] ?? 0)).toFixed(4));
  });
}

export function buildAudioWaveformPath(
  samples: number[],
  width: number,
  height: number,
): string {
  if (samples.length === 0 || width <= 0 || height <= 0) {
    return "";
  }

  const centerY = height / 2;
  const amplitude = Math.max(8, height * 0.4);
  const stepX = samples.length === 1 ? width : width / (samples.length - 1);

  return samples
    .map((sample, index) => {
      const x = Number((index * stepX).toFixed(2));
      const y = Number((centerY + sample * amplitude).toFixed(2));
      return `${index === 0 ? "M" : "L"} ${x} ${y}`;
    })
    .join(" ");
}
