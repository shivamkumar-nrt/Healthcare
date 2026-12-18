"use client";

import type { FieldPath, UseFormReturn } from "react-hook-form";
import { Mail, TestTube } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { NotificationChannelSection } from "./NotificationChannelSection";
import type { SmtpEmailSettingsValues } from "./smtp-email-settings";

/** Any React Hook Form whose values keep the SMTP settings under `email`. */
export interface SmtpEmailFormShape {
  email: SmtpEmailSettingsValues;
}

const labelClass = "text-xs text-gray-700 dark:text-zinc-300 mb-1.5 block";

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="text-xs text-red-600 dark:text-red-400 mt-1">{message}</p>;
}

/**
 * The Email (SMTP) block: host, port, username, password, encryption, from
 * name, from email (and, for a clinic, digest frequency) plus "Send Test
 * Email". Rendered by the clinic's Notifications page and the Super Admin's
 * Settings -> Email (SMTP) page so both stay the same screen.
 */
export function SmtpEmailSettingsSection<TForm extends SmtpEmailFormShape>({
  form,
  enabled = true,
  onToggle,
  connected,
  description = "Configure SMTP server for sending email notifications",
  fromNamePlaceholder = "Your Clinic Name",
  fromEmailPlaceholder = "noreply@clinic.com",
  showDigestFrequency = true,
  readOnly = false,
  onSendTest,
  isSendingTest = false,
  isFirst,
}: {
  form: UseFormReturn<TForm>;
  enabled?: boolean;
  /** Omit to hide the on/off switch (the section is then always open). */
  onToggle?: () => void;
  connected?: boolean;
  description?: string;
  fromNamePlaceholder?: string;
  fromEmailPlaceholder?: string;
  showDigestFrequency?: boolean;
  readOnly?: boolean;
  onSendTest?: () => void;
  isSendingTest?: boolean;
  isFirst?: boolean;
}) {
  // The fields only touch `email.*`, which every TForm has; narrowing the form
  // here keeps the field paths typed without each page re-declaring them.
  const { register, setValue, watch, formState } =
    form as unknown as UseFormReturn<SmtpEmailFormShape>;
  const errors = formState.errors.email;
  const encryption = watch("email.encryption");
  const digestFrequency = watch("email.digestFrequency");
  const setSelect = (
    path: FieldPath<SmtpEmailFormShape>,
    value: string,
  ) => setValue(path, value as never, { shouldDirty: true, shouldValidate: formState.isSubmitted });

  return (
    <NotificationChannelSection
      icon={Mail}
      iconColor="bg-blue-500/10 text-blue-600 dark:text-blue-400"
      title="Email (SMTP)"
      description={description}
      enabled={enabled}
      onToggle={onToggle}
      connected={connected}
      isFirst={isFirst}
    >
      {(showSecrets: boolean) => (
        <div className="space-y-4">
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <Label className={labelClass}>SMTP Host</Label>
              <Input {...register("email.smtpHost")} placeholder="smtp.example.com" disabled={readOnly} aria-invalid={Boolean(errors?.smtpHost)} />
              <FieldError message={errors?.smtpHost?.message} />
            </div>
            <div>
              <Label className={labelClass}>SMTP Port</Label>
              <Input type="number" {...register("email.smtpPort", { valueAsNumber: true })} placeholder="587" disabled={readOnly} aria-invalid={Boolean(errors?.smtpPort)} />
              <FieldError message={errors?.smtpPort?.message} />
            </div>
            <div>
              <Label className={labelClass}>Username</Label>
              <Input {...register("email.username")} placeholder="user@example.com" disabled={readOnly} aria-invalid={Boolean(errors?.username)} />
              <FieldError message={errors?.username?.message} />
            </div>
            <div>
              <Label className={labelClass}>Password</Label>
              <Input
                type={showSecrets ? "text" : "password"}
                {...register("email.password")}
                placeholder="••••••••"
                autoComplete="new-password"
                disabled={readOnly}
                aria-invalid={Boolean(errors?.password)}
              />
              <FieldError message={errors?.password?.message} />
            </div>
            <div>
              <Label className={labelClass}>Encryption</Label>
              <Select value={encryption} onValueChange={(value) => setSelect("email.encryption", value)} disabled={readOnly}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  <SelectItem value="ssl">SSL</SelectItem>
                  <SelectItem value="tls">TLS</SelectItem>
                </SelectContent>
              </Select>
              <FieldError message={errors?.encryption?.message} />
            </div>
            <div>
              <Label className={labelClass}>From Name</Label>
              <Input {...register("email.fromName")} placeholder={fromNamePlaceholder} disabled={readOnly} aria-invalid={Boolean(errors?.fromName)} />
              <FieldError message={errors?.fromName?.message} />
            </div>
            <div>
              <Label className={labelClass}>From Email</Label>
              <Input type="email" {...register("email.fromEmail")} placeholder={fromEmailPlaceholder} disabled={readOnly} aria-invalid={Boolean(errors?.fromEmail)} />
              <FieldError message={errors?.fromEmail?.message} />
            </div>
            {showDigestFrequency && (
              <div>
                <Label className={labelClass}>Digest Frequency</Label>
                <Select value={digestFrequency} onValueChange={(value) => setSelect("email.digestFrequency", value)} disabled={readOnly}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="realtime">Real-time</SelectItem>
                    <SelectItem value="hourly">Hourly Digest</SelectItem>
                    <SelectItem value="daily">Daily Digest</SelectItem>
                    <SelectItem value="weekly">Weekly Digest</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>
          {onSendTest && (
            <div className="flex items-center gap-2 pt-1">
              <button type="button" onClick={onSendTest} disabled={isSendingTest} className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline disabled:opacity-60 disabled:no-underline">
                <TestTube className="w-3.5 h-3.5" />
                {isSendingTest ? "Sending Test Email..." : "Send Test Email"}
              </button>
            </div>
          )}
        </div>
      )}
    </NotificationChannelSection>
  );
}
