"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Camera, CameraOff } from "lucide-react";
import { Button } from "@/components/ui/button";

interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorLike;

function getDetectorCtor(): BarcodeDetectorCtor | null {
  if (typeof window === "undefined") return null;
  const ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  return ctor ?? null;
}

const POLL_MS = 350;

// Feature support never changes during a session; this only gives a hydration-safe read.
function subscribeNever() {
  return () => {};
}

/**
 * Camera scanning is progressive enhancement: the button only renders when the
 * browser ships `BarcodeDetector`, and the stream is always released on result,
 * on stop and on unmount.
 */
export function BloodBankScanCamera({ onValue }: { onValue: (value: string) => void }) {
  const supported = useSyncExternalStore(
    subscribeNever,
    () => getDetectorCtor() !== null,
    () => false,
  );
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const onValueRef = useRef(onValue);

  useEffect(() => {
    onValueRef.current = onValue;
  }, [onValue]);

  useEffect(() => {
    if (!active) return;
    const Detector = getDetectorCtor();
    if (!Detector) return;
    let cancelled = false;
    let timer: number | undefined;

    const stop = () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };

    (async () => {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        const detector = new Detector({ formats: ["qr_code"] });
        const tick = async () => {
          if (cancelled) return;
          try {
            const found = await detector.detect(video);
            const value = found[0]?.rawValue;
            if (value) {
              stop();
              setActive(false);
              onValueRef.current(value);
              return;
            }
          } catch {
            // A frame that cannot be decoded is routine; keep polling.
          }
          timer = window.setTimeout(() => void tick(), POLL_MS);
        };
        void tick();
      } catch (caught) {
        if (!cancelled) {
          setError(
            caught instanceof Error ? caught.message : "Could not access the camera",
          );
          setActive(false);
        }
      }
    })();

    return stop;
  }, [active]);

  if (!supported) return null;

  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => {
          setError(null);
          setActive((value) => !value);
        }}
      >
        {active ? (
          <>
            <CameraOff className="w-3.5 h-3.5 mr-1.5" /> Stop camera
          </>
        ) : (
          <>
            <Camera className="w-3.5 h-3.5 mr-1.5" /> Use camera
          </>
        )}
      </Button>
      {error ? <p className="text-xs text-red-600">{error}</p> : null}
      {active ? (
        <video
          ref={videoRef}
          muted
          playsInline
          className="w-full max-w-sm rounded-lg border border-gray-200 bg-black dark:border-zinc-800"
        />
      ) : null}
    </div>
  );
}
