"use client";

import { AuthHero } from "@/components/shared/AuthHero";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useMemo, useState } from "react";
import { z } from "zod";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Lock, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { authService } from "@/services/auth.service";
import { Routes } from "@/config/routes";
import {
  buildTenantAwareRedirect,
  navigateAfterSignIn,
  navigateClient,
  resolveTenantSlug,
} from "@/lib/auth-redirect";
import { usePasswordPolicy } from "@/hooks/use-password-policy";
import {
  describePasswordPolicy,
  type PasswordPolicy,
} from "@/lib/password-policy";
import {
  buildNewPasswordSchema,
  MAX_PASSWORD_LENGTH,
  resolveStaffAuthErrorField,
  saveOtpNotice,
} from "@/lib/staff-auth-forms";
import { useTheme } from "@/contexts/ThemeContext";

/** Held to the clinic's own password policy once it has loaded. */
function buildFormSchema(policy: PasswordPolicy | null) {
  return z
    .object({
      // The temporary password is whatever was issued; only its presence is
      // checked here (it used to demand 8 characters, with a message that
      // said "required").
      currentPassword: z
        .string()
        .min(1, "Current password is required")
        .max(MAX_PASSWORD_LENGTH),
      newPassword: buildNewPasswordSchema(policy),
      confirmPassword: z
        .string()
        .min(1, "Please confirm your password")
        .max(MAX_PASSWORD_LENGTH),
    })
    .refine((value) => value.newPassword === value.confirmPassword, {
      path: ["confirmPassword"],
      message: "Passwords do not match",
    })
    .refine((value) => value.newPassword !== value.currentPassword, {
      path: ["newPassword"],
      message: "New password must be different from current password",
    });
}

type FormValues = z.infer<ReturnType<typeof buildFormSchema>>;

function ForcePasswordChangeContent() {
  const router = useRouter();
  const { appName } = useTheme();
  const searchParams = useSearchParams();
  const challengeToken = searchParams.get("challengeToken");
  const tenantSlugParam = searchParams.get("tenantSlug") ?? undefined;
  const [error, setError] = useState("");
  const { policy } = usePasswordPolicy();
  const formSchema = useMemo(() => buildFormSchema(policy), [policy]);

  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const onSubmit = async (values: FormValues) => {
    setError("");
    if (!challengeToken) {
      setError("Invalid session. Please login again.");
      return;
    }

    try {
      const response = await authService.completeInitialPasswordChange({
        challengeToken,
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      const tenantSlug = resolveTenantSlug(response) ?? tenantSlugParam;
      saveOtpNotice(
        response.challengeType === "EMAIL_OTP_CHALLENGE" ||
          response.challengeType === "SMS_OTP_CHALLENGE"
          ? response.message
          : null,
      );

      if (response.challengeType === "LOGIN_SUCCESS" && response.access_token) {
        const redirectUrl = buildTenantAwareRedirect(
          response.requiresPaymentGate
            ? Routes.TenantPendingPayment
            : Routes.DashboardOverview,
          tenantSlug,
        );
        navigateAfterSignIn(redirectUrl);
        return;
      }

      if (
        response.challengeType === "ONBOARDING_REQUIRED" &&
        response.challengeToken
      ) {
        router.push(
          `/onboarding/select-plan?onboardingToken=${encodeURIComponent(response.challengeToken)}`,
        );
        return;
      }

      if (response.challengeType === "EMAIL_OTP_CHALLENGE" && response.userId) {
        const tenantQuery = tenantSlug
          ? `&tenantSlug=${encodeURIComponent(tenantSlug)}`
          : "";
        const redirectUrl = buildTenantAwareRedirect(
          `${Routes.OtpVerification}?userId=${response.userId}&mode=email${tenantQuery}`,
          tenantSlug,
        );
        navigateClient(redirectUrl, router.push);
        return;
      }

      if (response.challengeType === "SMS_OTP_CHALLENGE" && response.userId) {
        const tenantQuery = tenantSlug
          ? `&tenantSlug=${encodeURIComponent(tenantSlug)}`
          : "";
        const redirectUrl = buildTenantAwareRedirect(
          `${Routes.OtpVerification}?userId=${response.userId}&mode=sms${tenantQuery}`,
          tenantSlug,
        );
        navigateClient(redirectUrl, router.push);
        return;
      }

      if (
        response.challengeType === "AUTH_APP_CHALLENGE" &&
        response.challengeToken
      ) {
        const tenantQuery = tenantSlug
          ? `&tenantSlug=${encodeURIComponent(tenantSlug)}`
          : "";
        const redirectUrl = buildTenantAwareRedirect(
          `${Routes.OtpVerification}?mode=auth_app&challengeToken=${encodeURIComponent(response.challengeToken)}${tenantQuery}`,
          tenantSlug,
        );
        navigateClient(redirectUrl, router.push);
        return;
      }

      if (
        response.challengeType === "AUTH_APP_ENROLL_REQUIRED" &&
        response.challengeToken
      ) {
        const tenantQuery = tenantSlug
          ? `&tenantSlug=${encodeURIComponent(tenantSlug)}`
          : "";
        const redirectUrl = buildTenantAwareRedirect(
          `${Routes.AuthenticatorSetup}?challengeToken=${encodeURIComponent(response.challengeToken)}${tenantQuery}`,
          tenantSlug,
        );
        navigateClient(redirectUrl, router.push);
        return;
      }

      throw new Error("Unexpected server response.");
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Failed to update password";
      const field = resolveStaffAuthErrorField(message);
      if (field === "currentPassword" || field === "newPassword") {
        setFieldError(field, { type: "server", message });
      } else {
        setError(message);
      }
    }
  };

  return (
    <div className="auth-screen min-h-screen w-full flex bg-white dark:bg-black">
      <AuthHero eyebrow="Account security" headline="Set your new password" body={"Your account uses a temporary password. You must set a new one before continuing."} />

      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-white dark:bg-black">
        <div className="w-full max-w-md">
          <div className="bg-white dark:bg-black rounded-none p-2 md:p-4">
            <div className="mb-8">
              <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-gray-900 dark:text-white mb-2">
                Change Password
              </h2>
              <p className="text-gray-600 dark:text-zinc-400">
                Create a new secure password to finish sign-in.
              </p>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              {error ? (
                <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-sm border border-red-200 dark:border-red-900/40">
                  {error}
                </div>
              ) : null}

              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
                  Current Password <span className="text-red-500">*</span>
                </label>
                <PasswordInput
                  {...register("currentPassword")}
                  leftIcon={<KeyRound className="h-5 w-5 text-gray-400" />}
                  className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                />
                {errors.currentPassword ? (
                  <p className="text-xs text-red-500">
                    {errors.currentPassword.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
                  New Password <span className="text-red-500">*</span>
                </label>
                <PasswordInput
                  {...register("newPassword")}
                  leftIcon={<KeyRound className="h-5 w-5 text-gray-400" />}
                  className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                  autoComplete="new-password"
                  maxLength={MAX_PASSWORD_LENGTH}
                  aria-invalid={!!errors.newPassword}
                />
                {errors.newPassword ? (
                  <p className="text-xs text-red-500">
                    {errors.newPassword.message}
                  </p>
                ) : policy ? (
                  <p className="text-xs text-gray-500 dark:text-zinc-400">
                    {describePasswordPolicy(policy)}
                  </p>
                ) : null}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
                  Confirm Password <span className="text-red-500">*</span>
                </label>
                <PasswordInput
                  {...register("confirmPassword")}
                  leftIcon={<KeyRound className="h-5 w-5 text-gray-400" />}
                  className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                />
                {errors.confirmPassword ? (
                  <p className="text-xs text-red-500">
                    {errors.confirmPassword.message}
                  </p>
                ) : null}
              </div>

              <Button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-10 text-sm font-semibold"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  "Update Password"
                )}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ForcePasswordChange() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      }
    >
      <ForcePasswordChangeContent />
    </Suspense>
  );
}
