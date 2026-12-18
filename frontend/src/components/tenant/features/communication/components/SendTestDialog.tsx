"use client";

import { useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { communicationService } from "@/services/communication.service";
import {
  CHANNEL_LABELS,
  describeReason,
  testRecipientSchema,
  type TemplateChannel,
  type TemplateLanguage,
} from "../communication.helpers";

interface SendTestDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  eventId: string;
  language: TemplateLanguage;
  defaultChannel: TemplateChannel;
  /** A pharmacy message can be tested on WhatsApp or as its email copy. */
  channels: TemplateChannel[];
}

/**
 * Sends the saved wording, filled with sample values, to one recipient.
 * Mounted only while open, so every opening starts with an empty form.
 */
export function SendTestDialog({
  open,
  onOpenChange,
  eventId,
  language,
  defaultChannel,
  channels,
}: SendTestDialogProps) {
  const [channel, setChannel] = useState<TemplateChannel>(defaultChannel);
  const schema = useMemo(() => testRecipientSchema(channel), [channel]);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<{ recipient: string }>({
    resolver: zodResolver(schema),
    defaultValues: { recipient: "" },
  });

  const onSubmit = handleSubmit(async ({ recipient }) => {
    try {
      const result = await communicationService.sendTest(
        eventId,
        channel,
        language,
        recipient.trim(),
      );
      if (result.status === "SENT") {
        toast.success(`Test sent on ${CHANNEL_LABELS[channel]}`);
        onOpenChange(false);
        return;
      }
      const reason = describeReason(result.reason);
      setError("recipient", { type: "server", message: reason });
      toast.error(`Test not sent: ${reason}`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not send the test";
      setError("recipient", { type: "server", message });
      toast.error(message);
    }
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={onSubmit} noValidate>
          <DialogHeader>
            <DialogTitle>Send a test message</DialogTitle>
            <DialogDescription>
              The saved wording is sent with sample values, even if this message
              is switched off. The channel itself must be set up in Channel
              Settings.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-4">
            {channels.length > 1 && (
              <div className="space-y-1.5">
                <Label className="text-sm font-medium">Channel</Label>
                <Select
                  value={channel}
                  onValueChange={(value) => {
                    setChannel(value as TemplateChannel);
                    reset({ recipient: "" });
                  }}
                >
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {channels.map((item) => (
                      <SelectItem key={item} value={item}>
                        {CHANNEL_LABELS[item]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="test-recipient" className="text-sm font-medium">
                {channel === "email" ? "Email address" : "Mobile number"}{" "}
                <span className="text-red-500">*</span>
              </Label>
              <Input
                id="test-recipient"
                autoFocus
                placeholder={
                  channel === "email" ? "you@clinic.com" : "+919876543210"
                }
                {...register("recipient")}
                aria-invalid={Boolean(errors.recipient)}
                className="h-9 text-sm"
              />
              {errors.recipient && (
                <p className="text-xs text-red-500">
                  {errors.recipient.message}
                </p>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
              ) : (
                <Send className="w-4 h-4 mr-1.5" />
              )}
              Send test
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
