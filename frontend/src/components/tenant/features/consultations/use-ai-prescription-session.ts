"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
} from "react";

import {
  appointmentsService,
  type AppointmentAiPrescriptionProcessResponse,
  type AppointmentPrescriptionAiRecording,
} from "@/services/appointments.service";
import {
  AI_AUDIO_MAX_UPLOAD_BYTES,
  buildAudioWaveformSamples,
  buildPersistedTranscriptLines,
  canPauseAiPrescriptionSession,
  canResumeAiPrescriptionSession,
  canStopAiPrescriptionSession,
  classifyAiPrescriptionBackgroundSupport,
  createEmptyAudioWaveformSamples,
  mergeAudioRecordingBlobs,
  normalizeSuggestionDrafts,
  parsePersistedTranscriptLines,
  resolveAiPrescriptionElapsedSeconds,
  resolveAiPrescriptionLifecycleAction,
  resolveAiPrescriptionPlaybackRecording,
  toOversizedAiAudioMessage,
  toReadableAiPrescriptionErrorMessage,
  toTranscriptDisplayEntries,
  type AiPrescriptionBackgroundState,
  type AiPrescriptionBackgroundSupport,
  type AiPrescriptionSessionPhase,
  type AiPrescriptionSuggestionDraft,
  type AiTranscriptDisplayEntry,
  type AiTranscriptEntry,
} from "./ai-prescription-session.helpers";

export interface AiAudioQuality {
  score: number;
  status: "excellent" | "good" | "fair" | "poor";
  peakLevel: number;
  rmsLevel: number;
  clippingRatio: number;
  speechRatio: number;
  noiseFloor: number;
  recommendation: string;
}

export interface AiAudioTestRecording {
  url: string;
  durationSeconds: number;
  sizeBytes: number;
  mimeType?: string;
  fileName?: string;
}

type HydrationPayload = {
  aiState?: AppointmentAiPrescriptionProcessResponse | null;
  transcriptLines?: string[];
  suggestions?: Array<Omit<AiPrescriptionSuggestionDraft, "id">>;
  isSpeakerMapSwapped?: boolean;
  recording?: AppointmentPrescriptionAiRecording | null;
};

type ProcessAiAudio = (
  appointmentId: string,
  blob: Blob,
  fileName?: string,
) => Promise<AppointmentAiPrescriptionProcessResponse>;

async function safeStopMedia(
  streamRef: MutableRefObject<MediaStream | null>,
  sourceRef: MutableRefObject<MediaStreamAudioSourceNode | null>,
  processorRef: MutableRefObject<ScriptProcessorNode | null>,
  audioContextRef: MutableRefObject<AudioContext | null>,
): Promise<void> {
  processorRef.current?.disconnect();
  sourceRef.current?.disconnect();
  streamRef.current?.getTracks().forEach((track) => track.stop());
  processorRef.current = null;
  sourceRef.current = null;
  streamRef.current = null;

  if (audioContextRef.current) {
    await audioContextRef.current.close().catch(() => undefined);
    audioContextRef.current = null;
  }
}

function buildDraftRecording(
  blob: Blob,
  fileName: string,
  objectUrl: string,
): AppointmentPrescriptionAiRecording {
  return {
    url: objectUrl,
    mimeType: blob.type.trim() || "audio/webm",
    fileName,
    sizeBytes: blob.size,
  };
}

export function useAiPrescriptionSession(
  appointmentId: string | null,
  options?: { processAudio?: ProcessAiAudio },
) {
  const [phase, setPhase] = useState<AiPrescriptionSessionPhase>("idle");
  const [mode, setMode] = useState<"prescription" | "audio_test">(
    "prescription",
  );
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [transcriptEntries, setTranscriptEntries] = useState<
    AiTranscriptEntry[]
  >([]);
  const [suggestions, setSuggestions] = useState<
    AiPrescriptionSuggestionDraft[]
  >([]);
  const [audioWaveformSamples, setAudioWaveformSamples] = useState<number[]>(
    createEmptyAudioWaveformSamples(),
  );
  const [isSpeakerMapSwapped, setIsSpeakerMapSwapped] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [processedAiState, setProcessedAiState] =
    useState<AppointmentAiPrescriptionProcessResponse | null>(null);
  const [hasRetriableRecording, setHasRetriableRecording] = useState(false);
  const [persistedRecording, setPersistedRecording] =
    useState<AppointmentPrescriptionAiRecording | null>(null);
  const [draftRecording, setDraftRecording] =
    useState<AppointmentPrescriptionAiRecording | null>(null);
  const [backgroundState, setBackgroundState] =
    useState<AiPrescriptionBackgroundState>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const lastRecordedBlobRef = useRef<Blob | null>(null);
  const mergedRecordingBlobRef = useRef<Blob | null>(null);
  const draftBlobRef = useRef<Blob | null>(null);
  const draftRecordingUrlRef = useRef<string | null>(null);
  const isContinueRecordingRef = useRef(false);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const elapsedStartedAtRef = useRef<number | null>(null);
  const elapsedAccumulatedMsRef = useRef(0);
  const phaseRef = useRef<AiPrescriptionSessionPhase>("idle");
  const lastWaveformUpdateRef = useRef(0);
  const isFinalizingRecordingRef = useRef(false);

  const backgroundSupport = useMemo<AiPrescriptionBackgroundSupport>(() => {
    if (typeof navigator === "undefined") {
      return "desktop-best-effort";
    }

    return classifyAiPrescriptionBackgroundSupport({
      userAgent: navigator.userAgent,
      maxTouchPoints: navigator.maxTouchPoints,
    });
  }, []);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const stopElapsedTimer = useCallback(() => {
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  const syncElapsedSeconds = useCallback(() => {
    setElapsedSeconds(
      resolveAiPrescriptionElapsedSeconds({
        accumulatedMs: elapsedAccumulatedMsRef.current,
        startedAtMs: elapsedStartedAtRef.current,
        nowMs: Date.now(),
      }),
    );
  }, []);

  const resetElapsedTracking = useCallback(() => {
    stopElapsedTimer();
    elapsedAccumulatedMsRef.current = 0;
    elapsedStartedAtRef.current = null;
    setElapsedSeconds(0);
  }, [stopElapsedTimer]);

  const beginElapsedTracking = useCallback(
    (options?: { reset?: boolean }) => {
      if (options?.reset) {
        elapsedAccumulatedMsRef.current = 0;
      }

      elapsedStartedAtRef.current = Date.now();
      syncElapsedSeconds();
      stopElapsedTimer();
      elapsedTimerRef.current = setInterval(() => {
        syncElapsedSeconds();
      }, 1000);
    },
    [stopElapsedTimer, syncElapsedSeconds],
  );

  const pauseElapsedTracking = useCallback(() => {
    if (elapsedStartedAtRef.current !== null) {
      elapsedAccumulatedMsRef.current +=
        Date.now() - elapsedStartedAtRef.current;
      elapsedStartedAtRef.current = null;
    }

    syncElapsedSeconds();
    stopElapsedTimer();
  }, [stopElapsedTimer, syncElapsedSeconds]);

  const resetWaveform = useCallback(() => {
    lastWaveformUpdateRef.current = 0;
    setAudioWaveformSamples(createEmptyAudioWaveformSamples());
  }, []);

  const clearDraftRecording = useCallback(() => {
    if (draftRecordingUrlRef.current && typeof URL !== "undefined") {
      URL.revokeObjectURL(draftRecordingUrlRef.current);
    }

    draftRecordingUrlRef.current = null;
    draftBlobRef.current = null;
    setDraftRecording(null);
  }, []);

  const updateRetriableRecordingState = useCallback(
    (options?: { persisted?: AppointmentPrescriptionAiRecording | null }) => {
      setHasRetriableRecording(
        Boolean(
          draftBlobRef.current ||
          lastRecordedBlobRef.current ||
          options?.persisted ||
          persistedRecording,
        ),
      );
    },
    [persistedRecording],
  );

  const createDraftRecording = useCallback(
    (blob: Blob, fileName = `consultation-${Date.now()}.webm`) => {
      clearDraftRecording();
      const objectUrl = URL.createObjectURL(blob);
      draftRecordingUrlRef.current = objectUrl;
      draftBlobRef.current = blob;
      const nextDraft = buildDraftRecording(blob, fileName, objectUrl);
      setDraftRecording(nextDraft);
      lastRecordedBlobRef.current = blob;
      setHasRetriableRecording(true);
      return nextDraft;
    },
    [clearDraftRecording],
  );

  const stopRecorder = useCallback(async () => {
    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;

    if (!recorder || recorder.state === "inactive") {
      return;
    }

    await new Promise<void>((resolve) => {
      recorder.addEventListener("stop", () => resolve(), { once: true });
      recorder.stop();
    });
  }, []);

  const reset = useCallback(
    async (options?: { keepError?: boolean }) => {
      resetElapsedTracking();
      await stopRecorder();
      recordedChunksRef.current = [];
      lastRecordedBlobRef.current = null;
      mergedRecordingBlobRef.current = null;
      clearDraftRecording();
      setHasRetriableRecording(false);
      setPersistedRecording(null);
      resetWaveform();
      await safeStopMedia(streamRef, sourceRef, processorRef, audioContextRef);
      phaseRef.current = "idle";
      setPhase("idle");
      setTranscriptEntries([]);
      setSuggestions([]);
      setIsSpeakerMapSwapped(false);
      setProcessedAiState(null);
      setBackgroundState(null);
      if (!options?.keepError) {
        setErrorMessage(null);
      }
    },
    [clearDraftRecording, resetElapsedTracking, resetWaveform, stopRecorder],
  );

  const hydrate = useCallback(
    (payload: HydrationPayload) => {
      resetElapsedTracking();
      lastRecordedBlobRef.current = null;
      mergedRecordingBlobRef.current = null;
      clearDraftRecording();
      phaseRef.current = "idle";
      setPhase("idle");
      const hydratedAiState = payload.aiState ?? null;
      setTranscriptEntries(
        parsePersistedTranscriptLines(
          payload.transcriptLines ?? hydratedAiState?.transcript ?? [],
        ),
      );
      setSuggestions(
        normalizeSuggestionDrafts(
          payload.suggestions ?? hydratedAiState?.suggestions ?? [],
        ),
      );
      const nextPersistedRecording =
        payload.recording ?? hydratedAiState?.recording ?? null;
      setPersistedRecording(nextPersistedRecording);
      setHasRetriableRecording(Boolean(nextPersistedRecording));
      setIsSpeakerMapSwapped(Boolean(payload.isSpeakerMapSwapped));
      setProcessedAiState(hydratedAiState);
      setBackgroundState(null);
      setErrorMessage(null);
    },
    [clearDraftRecording, resetElapsedTracking],
  );

  const removeSuggestion = useCallback((suggestionId: string) => {
    setSuggestions((current) =>
      current.filter((suggestion) => suggestion.id !== suggestionId),
    );
  }, []);

  const clearSuggestions = useCallback(() => {
    setSuggestions([]);
  }, []);

  const selectMode = useCallback((nextMode: "prescription" | "audio_test") => {
    if (nextMode === "audio_test") {
      setErrorMessage("Audio test mode has been removed.");
      return;
    }

    setMode("prescription");
    setErrorMessage(null);
  }, []);

  const processRecordedAudioBlob = useCallback(
    async (blob: Blob, fileName?: string) => {
      if (!appointmentId) {
        throw new Error("Appointment is required before recording.");
      }

      const processAudio =
        options?.processAudio ?? appointmentsService.processAiPrescriptionAudio;

      return processAudio(appointmentId, blob, fileName);
    },
    [appointmentId, options?.processAudio],
  );

  const loadDraftRecordingBlob = useCallback(async (): Promise<Blob | null> => {
    return draftBlobRef.current;
  }, []);

  const loadPersistedRecordingBlob =
    useCallback(async (): Promise<Blob | null> => {
      if (draftBlobRef.current) {
        return draftBlobRef.current;
      }

      if (mergedRecordingBlobRef.current) {
        return mergedRecordingBlobRef.current;
      }

      if (!persistedRecording?.url) {
        return null;
      }

      const recordingResponse = await fetch(persistedRecording.url, {
        credentials: "include",
      });
      if (!recordingResponse.ok) {
        throw new Error("Unable to reload saved recording.");
      }

      const rawBlob = await recordingResponse.blob();
      const preferredType =
        persistedRecording.mimeType?.trim() || rawBlob.type || "audio/webm";
      const hydratedBlob = new Blob([rawBlob], { type: preferredType });
      mergedRecordingBlobRef.current = hydratedBlob;
      return hydratedBlob;
    }, [persistedRecording?.mimeType, persistedRecording?.url]);

  const displayEntries = useMemo<AiTranscriptDisplayEntry[]>(
    () => toTranscriptDisplayEntries(transcriptEntries, isSpeakerMapSwapped),
    [isSpeakerMapSwapped, transcriptEntries],
  );

  const transcriptLines = useMemo(
    () => buildPersistedTranscriptLines(transcriptEntries, isSpeakerMapSwapped),
    [isSpeakerMapSwapped, transcriptEntries],
  );

  const backgroundMessage = useMemo(() => {
    if (backgroundState === "unsupported_saved_draft") {
      return "Recording was stopped because background capture is not reliable here. Your partial audio is saved in this tab.";
    }

    return null;
  }, [backgroundState]);

  const playbackRecording = useMemo(
    () =>
      resolveAiPrescriptionPlaybackRecording({
        persistedRecording: processedAiState?.recording ?? persistedRecording,
        draftRecording,
        preferDraftRecording: Boolean(draftRecording),
      }),
    [draftRecording, persistedRecording, processedAiState?.recording],
  );

  const applyProcessedResponse = useCallback(
    (response: AppointmentAiPrescriptionProcessResponse) => {
      const nextTranscriptLines = (response.transcript ?? [])
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      const nextSuggestions = response.suggestions ?? [];

      setTranscriptEntries(parsePersistedTranscriptLines(nextTranscriptLines));
      setSuggestions(normalizeSuggestionDrafts(nextSuggestions));
      setProcessedAiState({
        ...response,
        transcript: nextTranscriptLines,
        suggestions: nextSuggestions,
      });
      clearDraftRecording();
      setPersistedRecording(response.recording ?? null);
      setBackgroundState(null);
      setErrorMessage(null);
    },
    [clearDraftRecording],
  );

  const finalizeRecording = useCallback(
    async (options?: {
      saveDraftOnly?: boolean;
      draftReasonMessage?: string | null;
    }): Promise<AppointmentAiPrescriptionProcessResponse | null> => {
      if (
        !canStopAiPrescriptionSession(phaseRef.current) ||
        isFinalizingRecordingRef.current
      ) {
        return null;
      }

      isFinalizingRecordingRef.current = true;
      phaseRef.current = "stopping";
      setPhase("stopping");
      pauseElapsedTracking();

      try {
        await stopRecorder();
        await safeStopMedia(
          streamRef,
          sourceRef,
          processorRef,
          audioContextRef,
        );

        const chunks = recordedChunksRef.current;
        recordedChunksRef.current = [];
        if (chunks.length === 0) {
          throw new Error("No audio recorded. Please try again.");
        }

        const recordedBlob = new Blob(chunks, { type: "audio/webm" });
        let finalBlob = recordedBlob;

        if (isContinueRecordingRef.current) {
          const previousBlob = await loadPersistedRecordingBlob();
          const mergedBlob = mergeAudioRecordingBlobs(
            previousBlob ? [previousBlob, recordedBlob] : [recordedBlob],
            previousBlob?.type || recordedBlob.type,
          );

          if (mergedBlob) {
            finalBlob = mergedBlob;
          }
        }

        mergedRecordingBlobRef.current = finalBlob;
        lastRecordedBlobRef.current = finalBlob;
        isContinueRecordingRef.current = false;

        if (options?.saveDraftOnly) {
          createDraftRecording(finalBlob);
          setBackgroundState("unsupported_saved_draft");
          setErrorMessage(options.draftReasonMessage ?? null);
          phaseRef.current = "idle";
          setPhase("idle");
          return null;
        }

        setHasRetriableRecording(true);
        const response = await processRecordedAudioBlob(
          finalBlob,
          `consultation-${Date.now()}.webm`,
        );
        applyProcessedResponse(response);
        setHasRetriableRecording(false);
        phaseRef.current = "idle";
        setPhase("idle");
        return response;
      } catch (error) {
        isContinueRecordingRef.current = false;
        updateRetriableRecordingState();
        setErrorMessage(toReadableAiPrescriptionErrorMessage(error));
        phaseRef.current = "idle";
        setPhase("idle");
        return null;
      } finally {
        isFinalizingRecordingRef.current = false;
      }
    },
    [
      applyProcessedResponse,
      createDraftRecording,
      loadPersistedRecordingBlob,
      pauseElapsedTracking,
      processRecordedAudioBlob,
      stopRecorder,
      updateRetriableRecordingState,
    ],
  );

  const stopAndSaveDraft = useCallback(async () => {
    await finalizeRecording({
      saveDraftOnly: true,
      draftReasonMessage: null,
    });
  }, [finalizeRecording]);

  const start = useCallback(
    async (
      nextMode: "prescription" | "audio_test" = "prescription",
      options?: { append?: boolean },
    ) => {
      if (
        !appointmentId ||
        phaseRef.current === "connecting" ||
        phaseRef.current === "recording" ||
        phaseRef.current === "paused"
      ) {
        return;
      }

      void nextMode;

      const isContinueRecording = Boolean(options?.append);
      isContinueRecordingRef.current = isContinueRecording;

      if (isContinueRecording) {
        stopElapsedTimer();
        recordedChunksRef.current = [];
        lastRecordedBlobRef.current = null;
        resetWaveform();
        setBackgroundState(null);
        setErrorMessage(null);
      } else {
        await reset();
      }

      setMode("prescription");
      phaseRef.current = "connecting";
      setPhase("connecting");

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (typeof MediaRecorder === "undefined") {
        await safeStopMedia(
          streamRef,
          sourceRef,
          processorRef,
          audioContextRef,
        );
        throw new Error("MediaRecorder is not available in this browser.");
      }

      const AudioContextCtor =
        window.AudioContext ||
        (
          window as Window &
            typeof globalThis & {
              webkitAudioContext?: typeof AudioContext;
            }
        ).webkitAudioContext;
      const audioContext = new AudioContextCtor();
      const source = audioContext.createMediaStreamSource(stream);
      const processor = audioContext.createScriptProcessor(4096, 1, 1);

      streamRef.current = stream;
      sourceRef.current = source;
      processorRef.current = processor;
      audioContextRef.current = audioContext;
      recordedChunksRef.current = [];
      resetWaveform();

      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.addEventListener("dataavailable", (event) => {
        if (event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      });
      mediaRecorder.start(250);

      processor.onaudioprocess = (event) => {
        if (phaseRef.current !== "recording") {
          return;
        }

        const now = performance.now();
        if (now - lastWaveformUpdateRef.current >= 45) {
          lastWaveformUpdateRef.current = now;
          setAudioWaveformSamples(
            buildAudioWaveformSamples(event.inputBuffer.getChannelData(0)),
          );
        }
      };

      source.connect(processor);
      processor.connect(audioContext.destination);
      await audioContext.resume();

      phaseRef.current = "recording";
      setPhase("recording");
      setBackgroundState(null);
      beginElapsedTracking({ reset: true });
    },
    [
      appointmentId,
      beginElapsedTracking,
      reset,
      resetWaveform,
      stopElapsedTimer,
    ],
  );

  const stop = useCallback(async () => {
    return finalizeRecording();
  }, [finalizeRecording]);

  const pause = useCallback(async (): Promise<void> => {
    if (!canPauseAiPrescriptionSession(phaseRef.current)) {
      return;
    }

    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "recording") {
      return;
    }

    recorder.pause();
    pauseElapsedTracking();
    phaseRef.current = "paused";
    setPhase("paused");
  }, [pauseElapsedTracking]);

  const resume = useCallback(async (): Promise<void> => {
    if (!canResumeAiPrescriptionSession(phaseRef.current)) {
      return;
    }

    const recorder = mediaRecorderRef.current;
    if (!recorder || recorder.state !== "paused") {
      return;
    }

    recorder.resume();
    phaseRef.current = "recording";
    setPhase("recording");
    setBackgroundState(null);
    beginElapsedTracking();
  }, [beginElapsedTracking]);

  const retryProcessing =
    useCallback(async (): Promise<AppointmentAiPrescriptionProcessResponse | null> => {
      if (
        phaseRef.current === "recording" ||
        phaseRef.current === "paused" ||
        phaseRef.current === "connecting" ||
        isFinalizingRecordingRef.current
      ) {
        return null;
      }

      let retryBlob = lastRecordedBlobRef.current;
      const retryFileName =
        draftRecording?.fileName ??
        processedAiState?.recording?.fileName ??
        persistedRecording?.fileName;
      if (!retryBlob) {
        retryBlob = await loadDraftRecordingBlob();
      }
      if (!retryBlob) {
        retryBlob = await loadPersistedRecordingBlob();
      }
      if (retryBlob) {
        lastRecordedBlobRef.current = retryBlob;
        setHasRetriableRecording(true);
      }
      if (!retryBlob) {
        throw new Error("No failed recording available to retry.");
      }

      phaseRef.current = "stopping";
      setPhase("stopping");
      pauseElapsedTracking();

      try {
        const response = await processRecordedAudioBlob(
          retryBlob,
          retryFileName || `consultation-${Date.now()}.webm`,
        );
        applyProcessedResponse(response);
        mergedRecordingBlobRef.current = retryBlob;
        setHasRetriableRecording(false);
        phaseRef.current = "idle";
        setPhase("idle");
        return response;
      } catch (error) {
        updateRetriableRecordingState();
        setErrorMessage(toReadableAiPrescriptionErrorMessage(error));
        phaseRef.current = "idle";
        setPhase("idle");
        return null;
      }
    }, [
      applyProcessedResponse,
      draftRecording?.fileName,
      loadDraftRecordingBlob,
      loadPersistedRecordingBlob,
      pauseElapsedTracking,
      persistedRecording?.fileName,
      processRecordedAudioBlob,
      processedAiState?.recording?.fileName,
      updateRetriableRecordingState,
    ]);

  const processUploadedAudio = useCallback(
    async (
      file: File,
    ): Promise<AppointmentAiPrescriptionProcessResponse | null> => {
      if (
        phaseRef.current === "recording" ||
        phaseRef.current === "paused" ||
        phaseRef.current === "connecting" ||
        isFinalizingRecordingRef.current
      ) {
        setErrorMessage("Stop the current recording before uploading audio.");
        return null;
      }

      if (!file.type.startsWith("audio/") && !file.type.startsWith("video/")) {
        setErrorMessage("Upload a supported audio recording file.");
        return null;
      }

      if (file.size > AI_AUDIO_MAX_UPLOAD_BYTES) {
        setErrorMessage(toOversizedAiAudioMessage(file.size));
        return null;
      }

      const uploadBlob = new Blob([file], {
        type: file.type || "audio/webm",
      });
      lastRecordedBlobRef.current = uploadBlob;
      mergedRecordingBlobRef.current = uploadBlob;
      setHasRetriableRecording(true);
      setBackgroundState(null);
      setErrorMessage(null);
      phaseRef.current = "stopping";
      setPhase("stopping");
      pauseElapsedTracking();

      try {
        const response = await processRecordedAudioBlob(
          uploadBlob,
          file.name || `consultation-upload-${Date.now()}.webm`,
        );
        applyProcessedResponse(response);
        setHasRetriableRecording(false);
        phaseRef.current = "idle";
        setPhase("idle");
        return response;
      } catch (error) {
        updateRetriableRecordingState();
        setErrorMessage(toReadableAiPrescriptionErrorMessage(error));
        phaseRef.current = "idle";
        setPhase("idle");
        return null;
      }
    },
    [
      applyProcessedResponse,
      pauseElapsedTracking,
      processRecordedAudioBlob,
      updateRetriableRecordingState,
    ],
  );

  const swapSpeakers = useCallback(() => {
    setIsSpeakerMapSwapped((current) => !current);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined" || typeof window === "undefined") {
      return undefined;
    }

    // Background capture is only best-effort on desktop tabs. Everything else
    // is downgraded to a local draft so we do not silently lose recorded audio.
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        syncElapsedSeconds();
        if (backgroundState === "desktop_hidden_recording") {
          setBackgroundState(null);
        }
        return;
      }

      const action = resolveAiPrescriptionLifecycleAction({
        phase: phaseRef.current,
        trigger: "visibility_hidden",
        backgroundSupport: backgroundSupport,
      });

      if (action === "continue") {
        if (phaseRef.current === "recording") {
          setBackgroundState("desktop_hidden_recording");
        }
        return;
      }

      if (action === "stop_and_save_draft") {
        void stopAndSaveDraft();
      }
    };

    const handlePageHide = () => {
      const action = resolveAiPrescriptionLifecycleAction({
        phase: phaseRef.current,
        trigger: "pagehide",
        backgroundSupport,
      });

      if (action === "stop_and_save_draft") {
        void stopAndSaveDraft();
      }
    };

    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      const action = resolveAiPrescriptionLifecycleAction({
        phase: phaseRef.current,
        trigger: "beforeunload",
        backgroundSupport,
      });

      if (action === "stop_and_save_draft") {
        void stopAndSaveDraft();
        event.preventDefault();
        event.returnValue = "";
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("pagehide", handlePageHide);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("pagehide", handlePageHide);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [
    backgroundState,
    backgroundSupport,
    stopAndSaveDraft,
    syncElapsedSeconds,
  ]);

  useEffect(() => {
    return () => {
      void reset();
    };
  }, [reset]);

  return {
    audioQuality: null as AiAudioQuality | null,
    backgroundMessage,
    backgroundState,
    clearSuggestions,
    displayEntries,
    draftRecording,
    elapsedSeconds,
    errorMessage,
    hasDraftRecording: draftRecording !== null,
    hasRetriableRecording,
    hydrate,
    isProcessing: phase === "stopping",
    isPaused: phase === "paused",
    isRecording: phase === "recording",
    isSpeakerMapSwapped,
    mode,
    pause,
    playbackRecording,
    processedAiState,
    processUploadedAudio,
    recording: processedAiState?.recording ?? persistedRecording ?? null,
    removeSuggestion,
    retryProcessing,
    reset,
    resume,
    setMode: selectMode,
    start,
    stop,
    continueRecording: () => start("prescription", { append: true }),
    audioTestRecording: null as AiAudioTestRecording | null,
    audioTestProcessedRecording: null as AiAudioTestRecording | null,
    audioWaveformSamples,
    suggestions,
    swapSpeakers,
    transcriptLines,
  };
}
