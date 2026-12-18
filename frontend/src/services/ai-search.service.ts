import { clientApi } from "@/lib/client-api";
import type { ApiOperationData } from "@/types/openapi.helpers";

export type AiSearchAnswer =
  ApiOperationData<"AiSearchController_search">;

export type AiSearchResultRow = AiSearchAnswer["results"][number];

export const aiSearchService = {
  ask: async (query: string): Promise<AiSearchAnswer> =>
    clientApi<AiSearchAnswer>("/ai-search", {
      method: "POST",
      body: JSON.stringify({ query }),
    }),
};

/**
 * Whether a query reads as a question rather than a name or a number.
 *
 * Quick Search stays a keyword palette for "Prashant" or "INV-204" — instant,
 * free, and what most people type. The AI round trip is reserved for text that
 * is actually asking something, so the palette never gets slower or more
 * expensive for the common case.
 */
const QUESTION_MARKERS =
  /\b(kitne|kitna|kaun|kab|kaha|kahan|kya|kyu|how|what|when|who|where|which|show|list|total|count|batao|dikhao|hain|hai)\b/i;

export function looksLikeQuestion(query: string): boolean {
  const trimmed = query.trim();
  if (trimmed.length < 8) {
    return false;
  }
  if (trimmed.endsWith("?")) {
    return true;
  }
  // Three words plus a question word — "aaj kitne appointments" qualifies,
  // "Meera Sharma" does not.
  const words = trimmed.split(/\s+/).filter(Boolean);
  return words.length >= 3 && QUESTION_MARKERS.test(trimmed);
}

type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: unknown) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

/**
 * The browser's own speech recognition, if this browser has it.
 *
 * Deliberately not a backend transcription call: the text lands in the box as
 * the person speaks, costs nothing, and never uploads audio. Browsers without
 * it (Firefox, older Safari) simply don't get the mic button.
 */
export function createSpeechRecognition(
  lang = "en-IN",
): SpeechRecognitionLike | null {
  if (typeof window === "undefined") {
    return null;
  }
  const Recognition =
    (window as unknown as Record<string, unknown>).SpeechRecognition ??
    (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
  if (typeof Recognition !== "function") {
    return null;
  }

  const recognition = new (Recognition as new () => SpeechRecognitionLike)();
  recognition.lang = lang;
  recognition.interimResults = true;
  recognition.continuous = false;
  return recognition;
}

/** Pulls the best transcript out of a SpeechRecognition result event. */
export function readSpeechTranscript(event: unknown): string {
  const results = (event as { results?: ArrayLike<ArrayLike<{ transcript?: string }>> })
    ?.results;
  if (!results) {
    return "";
  }
  let transcript = "";
  for (let i = 0; i < results.length; i += 1) {
    transcript += results[i]?.[0]?.transcript ?? "";
  }
  return transcript.trim();
}
