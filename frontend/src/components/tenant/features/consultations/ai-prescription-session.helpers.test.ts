import assert from "node:assert/strict";
import { describe, test } from "node:test";

import {
  AI_AUDIO_MAX_UPLOAD_BYTES,
  buildAudioWaveformPath,
  buildAudioWaveformSamples,
  buildPersistedTranscriptLines,
  canPauseAiPrescriptionSession,
  canResumeAiPrescriptionSession,
  canStopAiPrescriptionSession,
  classifyAiPrescriptionBackgroundSupport,
  createEmptyAudioWaveformSamples,
  mergeAudioRecordingBlobs,
  mapSpeakerLabelToRole,
  mergeContinuedAiSessionData,
  normalizeSuggestionDrafts,
  parsePersistedTranscriptLines,
  resolveAiPrescriptionElapsedSeconds,
  resolveAiPrescriptionLifecycleAction,
  resolveAiPrescriptionPlaybackRecording,
  stripSuggestionDraftIds,
  toOversizedAiAudioMessage,
  toReadableAiPrescriptionErrorMessage,
} from "./ai-prescription-session.helpers.ts";

describe("ai prescription session helpers", () => {
  test("maps AI audio processing failures to actionable display messages", () => {
    assert.match(
      toReadableAiPrescriptionErrorMessage(
        new Error("Internal server error"),
      ),
      /AI processing failed on the server/,
    );
    assert.match(
      toReadableAiPrescriptionErrorMessage(
        new Error("Unsupported audio format"),
      ),
      /Upload MP3\/MPEG/,
    );
    assert.match(
      toReadableAiPrescriptionErrorMessage(
        new Error("Unable to process consultation audio"),
      ),
      /could not transcribe or analyze/,
    );
    assert.equal(
      toReadableAiPrescriptionErrorMessage(new Error("No audio recorded.")),
      "No audio recorded.",
    );
  });

  test("reports both the actual and the maximum size for oversized audio", () => {
    assert.equal(AI_AUDIO_MAX_UPLOAD_BYTES, 14 * 1024 * 1024);
    const message = toOversizedAiAudioMessage(23.4 * 1024 * 1024);
    assert.match(message, /Audio file is 23\.4 MB/);
    assert.match(message, /Maximum is 14\.0 MB/);
  });

  test("maps neutral speaker labels to doctor and patient roles", () => {
    assert.equal(mapSpeakerLabelToRole("speaker_0", false), "Doctor");
    assert.equal(mapSpeakerLabelToRole("speaker_1", false), "Patient");
    assert.equal(mapSpeakerLabelToRole("speaker_0", true), "Patient");
    assert.equal(mapSpeakerLabelToRole("speaker_1", true), "Doctor");
  });

  test("builds persisted transcript lines from finalized utterances", () => {
    const transcriptLines = buildPersistedTranscriptLines(
      [
        {
          id: "1",
          text: "Good morning, tell me what happened.",
          speakerLabel: "speaker_0",
          startedAtMs: null,
          endedAtMs: null,
          isFinal: true,
        },
        {
          id: "2",
          text: "I have had a fever for two days.",
          speakerLabel: "speaker_1",
          startedAtMs: null,
          endedAtMs: null,
          isFinal: true,
        },
      ],
      false,
    );

    assert.deepEqual(transcriptLines, [
      "Doctor: Good morning, tell me what happened.",
      "Patient: I have had a fever for two days.",
    ]);
  });

  test("parses persisted transcript lines back into neutral speaker entries", () => {
    const entries = parsePersistedTranscriptLines([
      "Doctor: Start azithromycin after meals.",
      "Patient: I usually get acidity with antibiotics.",
    ]);

    assert.equal(entries.length, 2);
    assert.equal(entries[0]?.speakerLabel, "speaker_0");
    assert.equal(entries[1]?.speakerLabel, "speaker_1");
  });

  test("normalizes suggestions with stable ids", () => {
    const suggestions = normalizeSuggestionDrafts([
      {
        medication: "Paracetamol",
        type: "Tablet",
        dosage: "650mg",
        frequency: "1-1-1",
        route: "Oral",
        duration: "3 days",
        instructions: "After food",
        quantity: "9",
        refills: "0",
        rawText: null,
      },
    ]);

    assert.equal(suggestions.length, 1);
    assert.match(suggestions[0]?.id ?? "", /^ai-paracetamol-650mg-1-1-1-0$/);
  });

  test("merges continued transcript and suggestion data", () => {
    const merged = mergeContinuedAiSessionData({
      previousTranscriptLines: ["Doctor: Tell me more."],
      previousSuggestions: stripSuggestionDraftIds(
        normalizeSuggestionDrafts([
          {
            medication: "Paracetamol",
            type: "Tablet",
            dosage: "650mg",
            frequency: "1-1-1",
            route: "Oral",
            duration: "3 days",
            instructions: "After food",
            quantity: "9",
            refills: "0",
            rawText: null,
          },
        ]),
      ),
      nextTranscriptLines: ["Patient: Fever since yesterday."],
      nextSuggestions: [
        {
          medication: "Cetirizine",
          type: "Tablet",
          dosage: "10mg",
          frequency: "HS",
          route: "Oral",
          duration: "5 days",
          instructions: "At night",
          quantity: "5",
          refills: "0",
          rawText: null,
        },
      ],
    });

    assert.deepEqual(merged.transcriptLines, [
      "Doctor: Tell me more.",
      "Patient: Fever since yesterday.",
    ]);
    assert.equal(merged.suggestions.length, 2);
    assert.equal(merged.suggestions[1]?.medication, "Cetirizine");
  });

  test("merges audio recording blobs for continued capture", async () => {
    const first = new Blob(["first-segment"], { type: "audio/webm" });
    const second = new Blob(["second-segment"], { type: "audio/webm" });

    const merged = mergeAudioRecordingBlobs([first, second], "audio/webm");

    assert.ok(merged);
    assert.equal(merged?.type, "audio/webm");
    assert.equal(await merged?.text(), "first-segmentsecond-segment");
  });

  test("samples waveform points from live pcm input", () => {
    const levels = buildAudioWaveformSamples(
      Float32Array.from([-1, -0.5, 0, 0.5, 1, 0.25, -0.25, 0]),
      4,
    );

    assert.deepEqual(levels, [-1, 0, 1, -0.25]);
  });

  test("returns a flat waveform when there are no pcm samples", () => {
    assert.deepEqual(
      buildAudioWaveformSamples(new Float32Array(), 4),
      [0, 0, 0, 0],
    );
    assert.deepEqual(createEmptyAudioWaveformSamples(3), [0, 0, 0]);
  });

  test("builds an svg path for the waveform", () => {
    const path = buildAudioWaveformPath([-1, 0, 1], 120, 40);

    assert.equal(path, "M 0 4 L 60 20 L 120 36");
  });

  test("exposes pause, resume, and stop phase guards", () => {
    assert.equal(canPauseAiPrescriptionSession("recording"), true);
    assert.equal(canPauseAiPrescriptionSession("paused"), false);
    assert.equal(canResumeAiPrescriptionSession("paused"), true);
    assert.equal(canResumeAiPrescriptionSession("recording"), false);
    assert.equal(canStopAiPrescriptionSession("recording"), true);
    assert.equal(canStopAiPrescriptionSession("paused"), true);
    assert.equal(canStopAiPrescriptionSession("idle"), false);
  });

  test("classifies non-mobile browsers for desktop background capture", () => {
    assert.equal(
      classifyAiPrescriptionBackgroundSupport({
        userAgent:
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/135.0 Safari/537.36",
        maxTouchPoints: 0,
      }),
      "desktop-best-effort",
    );
    assert.equal(
      classifyAiPrescriptionBackgroundSupport({
        userAgent:
          "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148",
        maxTouchPoints: 5,
      }),
      "unsupported",
    );
  });

  test("continues recording in desktop hidden-tab mode", () => {
    assert.equal(
      resolveAiPrescriptionLifecycleAction({
        phase: "recording",
        trigger: "visibility_hidden",
        backgroundSupport: "desktop-best-effort",
      }),
      "continue",
    );
  });

  test("saves a local draft when background recording is unsupported", () => {
    assert.equal(
      resolveAiPrescriptionLifecycleAction({
        phase: "recording",
        trigger: "visibility_hidden",
        backgroundSupport: "unsupported",
      }),
      "stop_and_save_draft",
    );
  });

  test("saves a local draft on pagehide", () => {
    assert.equal(
      resolveAiPrescriptionLifecycleAction({
        phase: "recording",
        trigger: "pagehide",
        backgroundSupport: "desktop-best-effort",
      }),
      "stop_and_save_draft",
    );
  });

  test("prefers processed recording for playback by default", () => {
    assert.deepEqual(
      resolveAiPrescriptionPlaybackRecording({
        persistedRecording: {
          url: "/public/uploads/persisted.webm",
          mimeType: "audio/webm",
          fileName: "persisted.webm",
          sizeBytes: 2048,
        },
        draftRecording: {
          url: "blob:http://localhost/draft",
          mimeType: "audio/webm",
          fileName: "draft.webm",
          sizeBytes: 1024,
        },
      }),
      {
        url: "/public/uploads/persisted.webm",
        mimeType: "audio/webm",
        fileName: "persisted.webm",
        sizeBytes: 2048,
      },
    );
    assert.deepEqual(
      resolveAiPrescriptionPlaybackRecording({
        persistedRecording: null,
        draftRecording: {
          url: "blob:http://localhost/draft",
          mimeType: "audio/webm",
          fileName: "draft.webm",
          sizeBytes: 1024,
        },
      }),
      {
        url: "blob:http://localhost/draft",
        mimeType: "audio/webm",
        fileName: "draft.webm",
        sizeBytes: 1024,
      },
    );
  });

  test("recomputes elapsed seconds from timestamps after timer throttling", () => {
    assert.equal(
      resolveAiPrescriptionElapsedSeconds({
        accumulatedMs: 6_000,
        startedAtMs: 10_000,
        nowMs: 15_250,
      }),
      11,
    );
  });
});
