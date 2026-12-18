"use client";

import { useEffect } from "react";
import {
  Brain,
  CheckCircle,
  Mic,
  MicOff,
  Pause,
  Play,
  RefreshCw,
  X,
} from "lucide-react";
import { VoiceVisualizer, useVoiceVisualizer } from "react-voice-visualizer";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  appointmentsService,
  type AppointmentAiIntakeProcessResponse,
} from "@/services/appointments.service";
import { useAiPrescriptionSession } from "@/components/tenant/features/consultations/use-ai-prescription-session";
import { MODAL_HEADER_BAND_CLASS, MODAL_HEADER_CLOSE_CLASS } from "@/components/ui/dialog";
import { displayRef } from "@/lib/display-ref";

interface AiPrePrescriptionIntakeModalProps {
  isOpen: boolean;
  onClose: () => void;
  appointmentId: string | null;
  patientName: string;
  patientId: string;
  tokenNo: string;
  onProcessed?: (state: AppointmentAiIntakeProcessResponse) => void;
}

function formatElapsedTime(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function AiPrePrescriptionIntakeModal({
  isOpen,
  onClose,
  appointmentId,
  patientName,
  patientId,
  tokenNo,
  onProcessed,
}: AiPrePrescriptionIntakeModalProps) {
  const aiSession = useAiPrescriptionSession(appointmentId, {
    processAudio: appointmentsService.processAiIntakeAudio,
  });
  const aiVoiceVisualizer = useVoiceVisualizer({
    shouldHandleBeforeUnload: false,
  });
  const canContinueAiCapture =
    aiSession.displayEntries.length > 0 || aiSession.hasRetriableRecording;
  const aiPlaybackRecording = aiSession.playbackRecording;
  const aiBackgroundMessage = aiSession.backgroundMessage;

  useEffect(() => {
    if (!isOpen) {
      if (aiVoiceVisualizer.isRecordingInProgress) {
        aiVoiceVisualizer.stopRecording();
      }
      if (!aiVoiceVisualizer.isCleared) {
        aiVoiceVisualizer.clearCanvas();
      }
      return;
    }

    if (aiSession.isRecording) {
      if (
        !aiVoiceVisualizer.isRecordingInProgress &&
        !aiVoiceVisualizer.isProcessingStartRecording
      ) {
        aiVoiceVisualizer.startRecording();
      }
      return;
    }

    if (aiVoiceVisualizer.isRecordingInProgress) {
      aiVoiceVisualizer.stopRecording();
    }
    if (!aiVoiceVisualizer.isCleared) {
      aiVoiceVisualizer.clearCanvas();
    }
  }, [aiSession.isRecording, aiVoiceVisualizer, isOpen]);

  if (!isOpen) {
    return null;
  }

  const closeModal = () => {
    if (aiSession.isRecording || aiSession.isPaused) {
      toast.error("Stop the current AI recording before closing AI Intake.");
      return;
    }

    void aiSession.reset();
    onClose();
  };

  const startAiIntakeCapture = async () => {
    try {
      await aiSession.start("prescription");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to start AI transcription",
      );
    }
  };

  const stopAiIntakeCapture = async () => {
    try {
      const processed = await aiSession.stop();
      if (!processed) {
        return;
      }
      onProcessed?.(processed);
      toast.success("AI intake capture processed");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to stop AI transcription",
      );
    }
  };

  const pauseAiIntakeCapture = async () => {
    try {
      await aiSession.pause();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to pause AI transcription",
      );
    }
  };

  const resumeAiIntakeCapture = async () => {
    try {
      await aiSession.resume();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to continue AI transcription",
      );
    }
  };

  const retryAiIntakeCapture = async () => {
    try {
      const processed = await aiSession.retryProcessing();
      if (!processed) {
        return;
      }
      onProcessed?.(processed);
      toast.success("AI intake capture processed");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to retry AI transcription",
      );
    }
  };

  const continueAiIntakeCapture = async () => {
    try {
      await aiSession.continueRecording();
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to continue AI transcription",
      );
    }
  };

  const clearAndStartNewAiIntakeCapture = async () => {
    try {
      await aiSession.reset();
      await aiSession.start("prescription");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Unable to clear and start a new AI recording",
      );
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-4xl bg-white dark:bg-zinc-900 border border-gray-300 dark:border-zinc-700 rounded-lg shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className={`m-5 mb-0 flex-shrink-0 ${MODAL_HEADER_BAND_CLASS}`}>
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg flex items-center justify-center bg-white/20 text-white ring-1 ring-white/30">
              <Brain className="w-4.5 h-4.5" />
            </div>
            <div>
              <h3 className="text-lg leading-tight font-semibold tracking-tight">
                AI Pre-Prescription Intake
              </h3>
              <div className="flex items-center gap-2 mt-0.5">
                <span className="text-xs text-white/85">
                  {patientName}
                </span>
                <Badge
                  variant="outline"
                  className="text-[0.5625rem] px-1.5 py-0 border-white/40 bg-white/15 text-white"
                >
                  {tokenNo}
                </Badge>
                {displayRef(patientId) ? (
                  <Badge
                    variant="outline"
                    className="text-[0.5625rem] px-1.5 py-0 border-white/40 bg-white/15 text-white"
                  >
                    {displayRef(patientId)}
                  </Badge>
                ) : null}
              </div>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={closeModal}
            className={MODAL_HEADER_CLOSE_CLASS}
          >
            <X />
          </button>
        </div>

        <div className="overflow-y-auto p-4">
          <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 dark:border-zinc-800">
              <Brain
                className="w-4 h-4"
                style={{ color: "var(--brand-primary)" }}
              />
              <div className="flex-1 min-w-0">
                <span
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 600 }}
                >
                  AI Intake
                </span>
                <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                  Record doctor-patient conversation, then prefill clinical
                  intake details.
                </p>
              </div>
            </div>

            <div className="p-4">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() =>
                    aiSession.isRecording || aiSession.isPaused
                      ? void stopAiIntakeCapture()
                      : canContinueAiCapture
                        ? void continueAiIntakeCapture()
                        : void startAiIntakeCapture()
                  }
                  disabled={aiSession.isProcessing}
                  className={`w-14 h-14 rounded-full flex items-center justify-center transition-all shrink-0 ${
                    aiSession.isRecording || aiSession.isPaused
                      ? "bg-red-500 hover:bg-red-600"
                      : aiSession.isProcessing
                        ? "bg-gray-200 dark:bg-zinc-700 cursor-not-allowed"
                        : "hover:opacity-90"
                  }`}
                  style={
                    !aiSession.isRecording &&
                    !aiSession.isPaused &&
                    !aiSession.isProcessing
                      ? { backgroundColor: "var(--brand-primary)" }
                      : undefined
                  }
                >
                  {aiSession.isRecording || aiSession.isPaused ? (
                    <MicOff className="w-5 h-5 text-white" />
                  ) : aiSession.isProcessing ? (
                    <RefreshCw className="w-5 h-5 text-gray-400 dark:text-zinc-500 animate-spin" />
                  ) : (
                    <Mic className="w-5 h-5 text-white" />
                  )}
                </button>

                <div className="flex-1 min-w-0">
                  <p
                    className="text-sm text-gray-900 dark:text-white"
                    style={{ fontWeight: 600 }}
                  >
                    {aiSession.isRecording
                      ? "Recording consultation..."
                      : aiSession.isPaused
                        ? "Recording paused"
                        : aiSession.isProcessing
                          ? "AI is analyzing..."
                          : canContinueAiCapture
                            ? "Ready to continue"
                            : "Ready to record"}
                  </p>
                  <p className="text-xs text-gray-400 dark:text-zinc-500 mt-0.5">
                    {aiSession.isRecording
                      ? "Speak naturally. Pause if needed, or stop to generate the intake. Recording continues while this tab is in the background on supported desktop browsers."
                      : aiSession.isPaused
                        ? "Continue to keep adding to the same recording, or stop to process it."
                        : aiSession.isProcessing
                          ? "Extracting symptoms, history, allergies, and clinical intake from transcript"
                          : canContinueAiCapture
                            ? "You can continue the same intake, clear and start a fresh recording, replay the latest saved audio, or retry processing it."
                            : "Click the mic and begin the intake"}
                  </p>
                  {aiBackgroundMessage && (
                    <p className="mt-2 text-xs text-amber-600 dark:text-amber-400">
                      {aiBackgroundMessage}
                    </p>
                  )}
                  {aiSession.errorMessage && (
                    <p className="text-xs text-red-500 mt-2">
                      {aiSession.errorMessage}
                    </p>
                  )}
                  {(aiSession.isRecording || aiSession.isPaused) && (
                    <div className="mt-3">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          aiSession.isPaused
                            ? void resumeAiIntakeCapture()
                            : void pauseAiIntakeCapture()
                        }
                        className="h-8 text-xs gap-1.5"
                      >
                        {aiSession.isPaused ? (
                          <Play className="w-3.5 h-3.5" />
                        ) : (
                          <Pause className="w-3.5 h-3.5" />
                        )}
                        {aiSession.isPaused ? "Continue" : "Pause"}
                      </Button>
                    </div>
                  )}
                  {!aiSession.isRecording &&
                    !aiSession.isPaused &&
                    !aiSession.isProcessing &&
                    canContinueAiCapture && (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void continueAiIntakeCapture()}
                          className="h-8 text-xs gap-1.5"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Continue Recording
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void clearAndStartNewAiIntakeCapture()}
                          className="h-8 text-xs gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Clear & Start New
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => void retryAiIntakeCapture()}
                          className="h-8 text-xs gap-1.5"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          Retry Processing
                        </Button>
                        {aiPlaybackRecording?.url && (
                          <audio
                            controls
                            src={aiPlaybackRecording.url}
                            className="h-8"
                          />
                        )}
                      </div>
                    )}
                  {aiSession.isRecording && (
                    <div className="mt-3">
                      <div className="relative h-[84px] rounded-lg border border-gray-200 dark:border-zinc-800 bg-[linear-gradient(180deg,color-mix(in srgb, var(--brand-primary) 8%, transparent),color-mix(in srgb, var(--brand-primary) 2%, transparent))] dark:bg-[linear-gradient(180deg,color-mix(in srgb, var(--brand-primary) 14.0%, transparent),color-mix(in srgb, var(--brand-primary) 4%, transparent))] px-2 py-2 overflow-hidden">
                        <div className="absolute inset-x-0 top-1/2 border-t border-dashed border-gray-200 dark:border-zinc-800" />
                        <div
                          className="relative z-10 h-full w-full"
                          aria-label="Live microphone waveform"
                        >
                          <VoiceVisualizer
                            controls={aiVoiceVisualizer}
                            width="100%"
                            height={68}
                            onlyRecording
                            isControlPanelShown={false}
                            isDefaultUIShown={false}
                            isProgressIndicatorShown={false}
                            isProgressIndicatorOnHoverShown={false}
                            isAudioProcessingTextShown={false}
                            animateCurrentPick
                            backgroundColor="transparent"
                            mainBarColor="#915287"
                            secondaryBarColor="rgba(148, 163, 184, 0.38)"
                            barWidth={2}
                            gap={2}
                            rounded={4}
                            mainContainerClassName="h-full w-full"
                            canvasContainerClassName="h-full w-full"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                {(aiSession.isRecording || aiSession.isPaused) && (
                  <div
                    className="text-xs text-red-500 tabular-nums"
                    style={{ fontWeight: 600 }}
                  >
                    {formatElapsedTime(aiSession.elapsedSeconds)}
                  </div>
                )}
              </div>
            </div>

            {aiSession.displayEntries.length > 0 && (
              <div className="border-t border-gray-100 dark:border-zinc-800">
                <div className="flex items-center gap-2 px-4 py-2.5 bg-gray-50/80 dark:bg-zinc-900/40">
                  <span
                    className="text-xs text-gray-500 dark:text-zinc-400 uppercase tracking-wider"
                    style={{ fontWeight: 600 }}
                  >
                    Live Transcript
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={aiSession.swapSpeakers}
                    className="ml-auto h-7 text-[0.6875rem] gap-1.5"
                  >
                    <RefreshCw className="w-3 h-3" />
                    {aiSession.isSpeakerMapSwapped
                      ? "Patient -> Doctor"
                      : "Doctor -> Patient"}
                  </Button>
                </div>
                <div className="px-4 py-3 max-h-48 overflow-y-auto space-y-2">
                  {aiSession.displayEntries.map((entry) => {
                    const isDoctor = entry.role === "Doctor";
                    return (
                      <div
                        key={entry.id}
                        className={`flex items-start gap-2.5 ${isDoctor ? "" : "pl-5"}`}
                      >
                        <span
                          className={`text-[0.625rem] px-1.5 py-0.5 rounded shrink-0 mt-0.5 ${
                            isDoctor
                              ? "text-white"
                              : "bg-gray-100 dark:bg-zinc-800 text-gray-500 dark:text-zinc-400"
                          }`}
                          style={{
                            fontWeight: 600,
                            ...(isDoctor
                              ? { backgroundColor: "var(--brand-primary)" }
                              : {}),
                          }}
                        >
                          {isDoctor ? "Dr" : "Pt"}
                        </span>
                        <div className="min-w-0">
                          <p className="text-sm text-gray-700 dark:text-zinc-300">
                            {entry.text}
                          </p>
                          {!entry.isFinal && (
                            <span className="text-[0.625rem] text-gray-400 dark:text-zinc-500 italic">
                              Listening...
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {aiSession.processedAiState?.reportReady && (
            <div className="mt-3 flex items-center gap-2 text-xs text-green-600 dark:text-green-400">
              <CheckCircle className="w-3.5 h-3.5" />
              Intake details saved for consultation prefill.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
