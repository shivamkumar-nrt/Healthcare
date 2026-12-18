"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { Check, Loader2, RotateCcw } from "lucide-react";
import { useDashboard } from "@/contexts/DashboardContext";
import { useAuth } from "@/contexts/AuthContext";
import { PageHeader } from "@/components/admin/layout/PageHeader";
import { SmtpEmailSettingsSection } from "@/components/shared/settings/SmtpEmailSettingsSection";
import {
  buildEmailOnlyUpdatePayload,
  buildSmtpEmailSettingsSchema,
  isSmtpConfigured,
  mapSmtpServerErrors,
  toSmtpEmailFormValues,
} from "@/components/shared/settings/smtp-email-settings";
import {
  settingsService,
  type NotificationSettings,
} from "@/services/settings.service";

const platformSmtpFormSchema = z.object({
  email: buildSmtpEmailSettingsSchema({ requireServer: true }),
});

type PlatformSmtpFormValues = z.infer<typeof platformSmtpFormSchema>;

const EMPTY_FORM: PlatformSmtpFormValues = {
  email: {
    smtpHost: "",
    smtpPort: 587,
    username: "",
    password: "",
    encryption: "tls",
    fromName: "",
    fromEmail: "",
    digestFrequency: "realtime",
  },
};

/**
 * Super Admin -> Settings -> Email (SMTP): the platform's own SMTP server.
 *
 * Saved on the platform tenant's notification settings (the same record and
 * endpoints a clinic's Notifications page uses; the API scopes a super admin's
 * request to the platform tenant). Mail goes out through a clinic's own SMTP
 * when it has one, then this one, then the server's MAIL_* environment.
 */
export function EmailSmtpSettings() {
  const { activeTab, isHeaderPinned, setIsHeaderPinned } = useDashboard();
  const { can } = useAuth();
  const canSettingUpdate = can("setting", "update");

  const [savedSettings, setSavedSettings] =
    useState<NotificationSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sendingTest, setSendingTest] = useState(false);

  const form = useForm<PlatformSmtpFormValues>({
    resolver: zodResolver(platformSmtpFormSchema),
    defaultValues: EMPTY_FORM,
  });
  const { handleSubmit, reset, setError, formState } = form;

  const applySettings = useCallback(
    (data: NotificationSettings) => {
      setSavedSettings(data);
      reset({ email: toSmtpEmailFormValues(data.email) });
    },
    [reset],
  );

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        setLoading(true);
        const data = await settingsService.getNotificationSettings();
        if (active) applySettings(data);
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to load email settings",
        );
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [applySettings]);

  const connected = useMemo(
    () => (savedSettings ? isSmtpConfigured(savedSettings) : false),
    [savedSettings],
  );

  const handleSave = handleSubmit(
    async (values) => {
      if (!savedSettings) return;
      // A blank password keeps the stored one, so it is only required while
      // nothing is stored yet.
      if (!savedSettings.emailPasswordConfigured && !values.email.password?.trim()) {
        setError("email.password", {
          type: "required",
          message: "Password is required",
        });
        toast.error("Please fix the highlighted fields");
        return;
      }

      try {
        setSaving(true);
        const updated = await settingsService.updateNotificationSettings(
          buildEmailOnlyUpdatePayload(savedSettings, values.email),
        );
        applySettings(updated);
        toast.success("Email settings saved");
      } catch (error) {
        const message =
          error instanceof Error ? error.message : "Failed to save email settings";
        const { fieldErrors } = mapSmtpServerErrors(message);
        for (const fieldError of fieldErrors) {
          setError(`email.${fieldError.field}`, {
            type: "server",
            message: fieldError.message,
          });
        }
        toast.error(message);
      } finally {
        setSaving(false);
      }
    },
    () => {
      toast.error("Please fix the highlighted fields");
    },
  );

  const handleReset = () => {
    reset(
      savedSettings
        ? { email: toSmtpEmailFormValues(savedSettings.email) }
        : EMPTY_FORM,
    );
    toast.info("Settings reverted to last saved state");
  };

  const handleSendTest = async () => {
    // The test goes through what is stored, not what is on screen.
    if (formState.isDirty) {
      toast.error("Save your changes first - the test uses the saved SMTP settings.");
      return;
    }
    try {
      setSendingTest(true);
      await settingsService.sendNotificationTest("email");
      toast.success("Test email sent");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Failed to send test email",
      );
    } finally {
      setSendingTest(false);
    }
  };

  return (
    <>
      <PageHeader
        title={activeTab.label}
        breadcrumbs={[
          { label: "Settings", onClick: () => undefined },
          { label: activeTab.label },
        ]}
        actions={[
          ...(canSettingUpdate
            ? [
                {
                  label: "Reset",
                  icon: RotateCcw,
                  onClick: handleReset,
                  variant: "outline" as const,
                  disabled: saving || loading,
                },
                {
                  label: saving
                    ? "Saving..."
                    : loading
                      ? "Loading..."
                      : "Save Changes",
                  icon: saving || loading ? Loader2 : Check,
                  onClick: () => void handleSave(),
                  variant: "primary" as const,
                  disabled: saving || loading,
                },
              ]
            : []),
        ]}
        layout="breadcrumb-left"
        isPinned={isHeaderPinned}
        onPinToggle={() => setIsHeaderPinned(!isHeaderPinned)}
      />

      <div className="px-4 py-4">
        <div className="border border-gray-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-black overflow-hidden">
          <SmtpEmailSettingsSection
            form={form}
            connected={connected}
            description="SMTP server for platform emails, and for every clinic that has not set up its own"
            fromNamePlaceholder="Your platform name"
            fromEmailPlaceholder="noreply@klinivate.com"
            showDigestFrequency={false}
            readOnly={!canSettingUpdate || loading}
            onSendTest={
              canSettingUpdate ? () => void handleSendTest() : undefined
            }
            isSendingTest={sendingTest}
            isFirst
          />
        </div>
      </div>
    </>
  );
}
