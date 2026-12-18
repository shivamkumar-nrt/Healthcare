"use client";

import { useEffect, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  getMessageTemplates,
  logPatientCommunication,
  type JourneyHeader,
  type MessageTemplate,
} from "@/services/patient-journey.service";
import { humanise } from "./journey.helpers";

/**
 * The Message action. The template list is fetched per patient and already has
 * promotional templates withheld when promotional consent is off, so the picker
 * cannot offer something the patient declined.
 */
export function JourneyMessageDialog({
  patientId,
  header,
  open,
  onOpenChange,
  onSent,
}: {
  patientId: string;
  header: JourneyHeader;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSent: () => void;
}) {
  const [templates, setTemplates] = useState<MessageTemplate[]>([]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    getMessageTemplates(patientId)
      .then((result) => {
        if (!cancelled) {
          setTemplates(result);
        }
      })
      .catch(() => {
        if (!cancelled) {
          toast.error("Could not load message templates");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, patientId]);

  const selectTemplate = (template: MessageTemplate) => {
    setSelectedKey(template.key);
    setBody(template.body);
  };

  const send = async () => {
    if (!body.trim()) {
      toast.error("Write a message first");
      return;
    }
    const template = templates.find((item) => item.key === selectedKey);
    setSending(true);
    try {
      await logPatientCommunication(patientId, {
        channel: header.preferredChannel === "CALL" ? "CALL" : header.preferredChannel,
        direction: "OUTBOUND",
        purpose: template?.purpose ?? "CLINICAL",
        title: template?.label ?? "Message",
        body,
        templateKey: template?.key,
      });
      toast.success("Message recorded on the register");
      onSent();
      onOpenChange(false);
      setBody("");
      setSelectedKey(null);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not send the message",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Message {header.fullName}</DialogTitle>
          <DialogDescription>
            Sending on {humanise(header.preferredChannel)} in{" "}
            {header.preferredLanguage.toUpperCase()}.
            {header.consent.promotional
              ? ""
              : " Promotional templates are hidden — this patient has not consented to them."}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            Loading templates…
          </p>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {templates.map((template) => (
                <button
                  key={template.key}
                  type="button"
                  aria-pressed={selectedKey === template.key}
                  onClick={() => selectTemplate(template)}
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    selectedKey === template.key
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {template.label}
                </button>
              ))}
            </div>

            <Textarea
              value={body}
              onChange={(event) => setBody(event.target.value)}
              rows={5}
              placeholder="Write the message…"
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={send} disabled={sending}>
            {sending ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Send className="mr-1.5 h-4 w-4" aria-hidden />
            )}
            Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
