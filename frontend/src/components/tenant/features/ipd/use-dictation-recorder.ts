"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { dictationFileName, pickRecorderMimeType } from "./ipd-ai.helpers";

export type DictationPhase = "idle" | "recording";

export interface Dictation {
  blob: Blob;
  fileName: string;
}

/**
 * Records one dictation from the microphone. `stop` resolves with the audio so
 * the caller can send it; nothing is uploaded or kept here.
 */
export function useDictationRecorder() {
  const [phase, setPhase] = useState<DictationPhase>("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const release = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    recorderRef.current = null;
  }, []);

  useEffect(() => release, [release]);

  const start = useCallback(async () => {
    setError(null);
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio.");
      return false;
    }
    const mimeType = pickRecorderMimeType((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType) {
      setError("This browser cannot record audio in a supported format.");
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType });
      chunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.start(1000);
      streamRef.current = stream;
      recorderRef.current = recorder;
      setElapsed(0);
      timerRef.current = setInterval(() => setElapsed((seconds) => seconds + 1), 1000);
      setPhase("recording");
      return true;
    } catch {
      setError("Allow the microphone to dictate.");
      release();
      return false;
    }
  }, [release]);

  const stop = useCallback(
    () =>
      new Promise<Dictation | null>((resolve) => {
        const recorder = recorderRef.current;
        if (!recorder) {
          resolve(null);
          return;
        }
        recorder.onstop = () => {
          const type = recorder.mimeType || "audio/webm";
          const blob = new Blob(chunksRef.current, { type });
          release();
          setPhase("idle");
          resolve(blob.size > 0 ? { blob, fileName: dictationFileName(type, Date.now()) } : null);
        };
        recorder.stop();
      }),
    [release],
  );

  const cancel = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder) {
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
    }
    release();
    setPhase("idle");
  }, [release]);

  return { phase, elapsed, error, start, stop, cancel };
}
