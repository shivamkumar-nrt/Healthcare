"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Info, Loader2, RotateCcw, Save, Send } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { communicationService } from "@/services/communication.service";
import {
  buildTemplateFormSchema,
  insertVariable,
  subjectLabel,
  toSaveTemplatePayload,
  toTemplateFormValues,
  type TemplateContent,
  type TemplateFormValues,
  type TemplatePreview,
  type TemplateVariable,
} from "../communication.helpers";
import { MessagePreview } from "./MessagePreview";
import { SendTestDialog } from "./SendTestDialog";
import { confirmAction } from "@/components/ui/confirm-dialog";

interface TemplateChannelFormProps {
  eventId: string;
  content: TemplateContent;
  variables: TemplateVariable[];
  singleMessage: boolean;
  canEdit: boolean;
  onSaved: (updated: TemplateContent) => void;
}

const PREVIEW_DELAY_MS = 400;

export function TemplateChannelForm({
  eventId,
  content,
  variables,
  singleMessage,
  canEdit,
  onSaved,
}: TemplateChannelFormProps) {
  const { channel, language } = content;
  const allowed = useMemo(
    () => variables.map((variable) => variable.name),
    [variables],
  );
  // An optional detail of this message, for the {{#if}} example in the hint.
  const exampleVariable = allowed[allowed.length - 1] ?? "patientName";
  const schema = useMemo(
    () => buildTemplateFormSchema(allowed, channel),
    [allowed, channel],
  );
  const form = useForm<TemplateFormValues>({
    resolver: zodResolver(schema),
    defaultValues: toTemplateFormValues(content),
    mode: "onChange",
  });
  const {
    register,
    handleSubmit,
    setValue,
    setError,
    reset,
    watch,
    formState: { errors, isSubmitting, isDirty },
  } = form;

  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const [focusedField, setFocusedField] = useState<"subject" | "body">("body");
  const [preview, setPreview] = useState<TemplatePreview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [testOpen, setTestOpen] = useState(false);

  const subject = watch("subject");
  const body = watch("body");

  // Rendered by the server with sample values, so the preview shows exactly
  // what the send path would produce (conditionals, missing values, email HTML).
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewing(true);
      communicationService
        .previewTemplate(eventId, channel, language, { subject, body })
        .then((result) => {
          if (!cancelled) setPreview(result);
        })
        .catch(() => {
          if (!cancelled) setPreview(null);
        })
        .finally(() => {
          if (!cancelled) setPreviewing(false);
        });
    }, PREVIEW_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [body, channel, eventId, language, subject]);

  const { ref: bodyRegisterRef, ...bodyField } = register("body");

  const addVariable = (name: string) => {
    if (!canEdit) return;
    if (focusedField === "subject") {
      setValue("subject", `${subject}{{${name}}}`, {
        shouldDirty: true,
        shouldValidate: true,
      });
      return;
    }
    const element = bodyRef.current;
    const next = insertVariable(
      body,
      name,
      element?.selectionStart ?? null,
      element?.selectionEnd ?? null,
    );
    setValue("body", next.text, { shouldDirty: true, shouldValidate: true });
    window.requestAnimationFrame(() => {
      element?.focus();
      element?.setSelectionRange(next.cursor, next.cursor);
    });
  };

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await communicationService.saveTemplate(
        eventId,
        channel,
        language,
        toSaveTemplatePayload(values, channel),
      );
      reset(toTemplateFormValues(saved));
      onSaved(saved);
      toast.success("Template saved — new messages will use this wording");
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Could not save the template";
      // The API names the offending variable; it is nearly always the body.
      setError(/subject|title/i.test(message) ? "subject" : "body", {
        type: "server",
        message,
      });
      toast.error(message);
    }
  });

  const resetToDefault = async () => {
    const confirmed = await confirmAction({
      title: "Reset this template to the default?",
      description: "Your changes to this message are replaced by the standard text.",
      confirmLabel: "Reset",
    });
    if (!confirmed) return;
    setResetting(true);
    try {
      const restored = await communicationService.resetTemplate(
        eventId,
        channel,
        language,
      );
      reset(toTemplateFormValues(restored));
      onSaved(restored);
      toast.success(
        "Back to the default wording. Your text is kept and can be saved again.",
      );
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not reset the template",
      );
    } finally {
      setResetting(false);
    }
  };

  const loadDefault = () => {
    setValue("subject", content.defaultSubject, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setValue("body", content.defaultBody, {
      shouldDirty: true,
      shouldValidate: true,
    });
  };

  return (
    <>
      <form
        onSubmit={onSubmit}
        noValidate
        className="grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-4"
      >
        <div className="space-y-4 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Badge
              variant={content.isActive ? "default" : "outline"}
              className="text-[0.625rem]"
            >
              {content.isActive ? "Custom wording" : "Default wording"}
            </Badge>
            {singleMessage && (
              <span className="text-xs text-gray-500 dark:text-zinc-400 flex items-center gap-1">
                <Info className="w-3.5 h-3.5" /> The same wording goes out on
                WhatsApp and as the email copy.
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <Label
              htmlFor={`subject-${channel}`}
              className="text-sm font-medium"
            >
              {subjectLabel(channel)} <span className="text-red-500">*</span>
            </Label>
            <Input
              id={`subject-${channel}`}
              {...register("subject")}
              onFocus={() => setFocusedField("subject")}
              disabled={!canEdit}
              aria-invalid={Boolean(errors.subject)}
              className="h-9 text-sm"
            />
            {errors.subject && (
              <p className="text-xs text-red-500">{errors.subject.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label
                htmlFor={`body-${channel}`}
                className="text-sm font-medium"
              >
                Message <span className="text-red-500">*</span>
              </Label>
              {canEdit && (
                <button
                  type="button"
                  className="text-xs text-primary hover:underline"
                  onClick={loadDefault}
                >
                  Start from default
                </button>
              )}
            </div>
            <Textarea
              id={`body-${channel}`}
              {...bodyField}
              ref={(element) => {
                bodyRegisterRef(element);
                bodyRef.current = element;
              }}
              onFocus={() => setFocusedField("body")}
              disabled={!canEdit}
              rows={channel === "sms" ? 5 : 11}
              aria-invalid={Boolean(errors.body)}
              className="text-sm font-mono"
            />
            {errors.body && (
              <p className="text-xs text-red-500">{errors.body.message}</p>
            )}
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500">
              Use <code>*bold*</code> for bold. Wrap a line in{" "}
              <code>{`{{#if ${exampleVariable}}} … {{/if}}`}</code> to leave it
              out when the value is empty.
            </p>
          </div>

          <div className="space-y-1.5">
            <p
              className="text-xs text-gray-600 dark:text-zinc-400"
              style={{ fontWeight: 500 }}
            >
              Variables — click to insert into the{" "}
              {focusedField === "subject" ? "subject" : "message"}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {variables.map((variable) => (
                <button
                  key={variable.name}
                  type="button"
                  disabled={!canEdit}
                  onClick={() => addVariable(variable.name)}
                  title={`${variable.label} — e.g. ${variable.sample}`}
                  className="px-2 py-1 rounded-md border border-gray-200 dark:border-zinc-800 bg-gray-50 dark:bg-zinc-950 text-[0.6875rem] text-gray-700 dark:text-zinc-300 hover:border-primary hover:text-primary disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {`{{${variable.name}}}`}
                </button>
              ))}
            </div>
          </div>

          {channel === "whatsapp" && (
            <Card className="p-3 space-y-3 bg-gray-50/60 dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
              <div>
                <p
                  className="text-sm text-gray-900 dark:text-white"
                  style={{ fontWeight: 500 }}
                >
                  Meta approved template (optional)
                </p>
                <p className="text-xs text-gray-500 dark:text-zinc-400">
                  WhatsApp only delivers business-started messages outside the
                  24-hour window as a template approved in Meta Business
                  Manager. Enter its name and the variables for{" "}
                  {"{{1}}, {{2}}, …"} in order; leave empty to send the text
                  above.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label
                    htmlFor={`wa-name-${eventId}`}
                    className="text-sm font-medium"
                  >
                    Template name
                  </Label>
                  <Input
                    id={`wa-name-${eventId}`}
                    placeholder={`${eventId}_v1`}
                    {...register("whatsappTemplateName")}
                    disabled={!canEdit}
                    className="h-9 text-sm"
                  />
                  {errors.whatsappTemplateName && (
                    <p className="text-xs text-red-500">
                      {errors.whatsappTemplateName.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label
                    htmlFor={`wa-lang-${eventId}`}
                    className="text-sm font-medium"
                  >
                    Language code
                  </Label>
                  <Input
                    id={`wa-lang-${eventId}`}
                    placeholder={language}
                    {...register("whatsappTemplateLanguage")}
                    disabled={!canEdit}
                    className="h-9 text-sm"
                  />
                  {errors.whatsappTemplateLanguage && (
                    <p className="text-xs text-red-500">
                      {errors.whatsappTemplateLanguage.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="space-y-1.5">
                <Label
                  htmlFor={`wa-params-${eventId}`}
                  className="text-sm font-medium"
                >
                  Variables in order ({"{{1}}, {{2}}, …"})
                </Label>
                <Input
                  id={`wa-params-${eventId}`}
                  placeholder={allowed.slice(0, 3).join(", ")}
                  {...register("whatsappTemplateParams")}
                  disabled={!canEdit}
                  className="h-9 text-sm"
                />
                {errors.whatsappTemplateParams && (
                  <p className="text-xs text-red-500">
                    {errors.whatsappTemplateParams.message}
                  </p>
                )}
              </div>
            </Card>
          )}

          {channel === "sms" && (
            <Card className="p-3 space-y-1.5 bg-gray-50/60 dark:bg-zinc-950 border-gray-200 dark:border-zinc-800">
              <Label htmlFor={`dlt-${eventId}`} className="text-sm font-medium">
                DLT template ID (India)
              </Label>
              <Input
                id={`dlt-${eventId}`}
                placeholder="1207161234567890123"
                {...register("smsDltTemplateId")}
                disabled={!canEdit}
                className="h-9 text-sm"
              />
              {errors.smsDltTemplateId && (
                <p className="text-xs text-red-500">
                  {errors.smsDltTemplateId.message}
                </p>
              )}
              <p className="text-xs text-gray-500 dark:text-zinc-400">
                Operators drop SMS that do not match a registered DLT template,
                so the text above must match the registered one.
              </p>
            </Card>
          )}

          {canEdit && (
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
              <div className="flex gap-2">
                {content.isActive && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void resetToDefault()}
                    disabled={resetting}
                  >
                    {resetting ? (
                      <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                    ) : (
                      <RotateCcw className="w-4 h-4 mr-1.5" />
                    )}
                    Reset to default
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setTestOpen(true)}
                  disabled={isDirty}
                >
                  <Send className="w-4 h-4 mr-1.5" />
                  Send test
                </Button>
              </div>
              <Button
                type="submit"
                size="sm"
                disabled={isSubmitting || !isDirty}
              >
                {isSubmitting ? (
                  <Loader2 className="w-4 h-4 mr-1.5 animate-spin" />
                ) : (
                  <Save className="w-4 h-4 mr-1.5" />
                )}
                Save template
              </Button>
            </div>
          )}
          {canEdit && isDirty && (
            <p className="text-[0.6875rem] text-gray-500 dark:text-zinc-500 text-right">
              Save first to send a test of the new wording.
            </p>
          )}
        </div>

        <MessagePreview
          channel={channel}
          preview={preview}
          loading={previewing}
        />
      </form>

      {/* Outside the form: React events bubble through portals, so a submit in
        the dialog would otherwise also submit the template. */}
      {testOpen && (
        <SendTestDialog
          open={testOpen}
          onOpenChange={setTestOpen}
          eventId={eventId}
          language={language}
          defaultChannel={channel}
          channels={singleMessage ? ["whatsapp", "email"] : [channel]}
        />
      )}
    </>
  );
}
