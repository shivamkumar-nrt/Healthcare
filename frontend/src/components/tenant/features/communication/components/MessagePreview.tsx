"use client";

import { Fragment } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import {
  CHANNEL_LABELS,
  type TemplateChannel,
  type TemplatePreview,
} from "../communication.helpers";

interface MessagePreviewProps {
  channel: TemplateChannel;
  preview: TemplatePreview | null;
  loading: boolean;
}

/** `*bold*` as bold, everything else as plain text (no HTML from the template). */
function renderFormatted(text: string) {
  return text
    .split(/(\*[^*\n]+\*)/g)
    .map((part, index) =>
      /^\*[^*\n]+\*$/.test(part) ? (
        <strong key={index}>{part.slice(1, -1)}</strong>
      ) : (
        <Fragment key={index}>{part}</Fragment>
      ),
    );
}

/**
 * How the message will look to the patient, filled with sample values: a
 * chat bubble for WhatsApp and SMS, a mail card for email.
 */
export function MessagePreview({
  channel,
  preview,
  loading,
}: MessagePreviewProps) {
  return (
    <div className="space-y-2 lg:sticky lg:top-0 self-start">
      <div className="flex items-center justify-between">
        <p
          className="text-xs text-gray-600 dark:text-zinc-400"
          style={{ fontWeight: 500 }}
        >
          Preview · {CHANNEL_LABELS[channel]} (sample values)
        </p>
        {loading && (
          <Loader2
            className="w-3.5 h-3.5 animate-spin text-gray-400"
            aria-label="Updating preview"
          />
        )}
      </div>

      {preview?.error && (
        <div className="flex gap-2 p-2.5 rounded-md border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{preview.error}</span>
        </div>
      )}

      {channel === "email" ? (
        <Card className="p-0 overflow-hidden bg-white dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
          <div className="px-3 py-2 border-b border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-900">
            <p className="text-[0.6875rem] text-gray-500">Subject</p>
            <p
              className="text-sm text-gray-900 dark:text-white"
              style={{ fontWeight: 600 }}
            >
              {preview?.subject || "—"}
            </p>
          </div>
          <div className="p-3 text-sm text-gray-800 dark:text-zinc-200 whitespace-pre-wrap break-words min-h-40">
            {preview ? renderFormatted(preview.body) : "—"}
          </div>
        </Card>
      ) : (
        <div
          className={`rounded-xl p-3 min-h-40 ${
            channel === "whatsapp"
              ? "bg-[#e5ddd5] dark:bg-zinc-900"
              : "bg-gray-100 dark:bg-zinc-900"
          }`}
        >
          <div
            className={`max-w-[92%] rounded-lg px-3 py-2 text-sm shadow-sm whitespace-pre-wrap break-words ${
              channel === "whatsapp"
                ? "bg-[#dcf8c6] text-gray-900 dark:bg-emerald-900/60 dark:text-zinc-100"
                : "bg-white text-gray-900 dark:bg-zinc-800 dark:text-zinc-100"
            }`}
          >
            {preview ? renderFormatted(preview.body) : "—"}
          </div>
        </div>
      )}

      {preview && (
        <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
          {preview.characterCount} characters
          {channel === "sms" &&
            ` · ${preview.smsSegments} SMS part${preview.smsSegments === 1 ? "" : "s"}`}
        </p>
      )}
    </div>
  );
}
