"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, RefreshCw } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { PatientAuthShell } from "./PatientAuthShell";
import { buildPatientPostAuthPath } from "./patient-auth-routing";
import {
  requestPatientPasswordReset,
  resetPatientPassword,
  verifyPatientMobileCode,
  type PatientMobileVerification,
} from "@/services/patient-auth.service";
import {
  describeCodeDelivery,
  parsePatientIdentifier,
  profileToUseAutomatically,
} from "./patient-identifier";
import { PatientProfileChooser } from "./PatientProfileChooser";

const resetPasswordSchema = z
  .object({
    code: z.string().regex(/^\d{6}$/, "Please enter a valid 6-digit code"),
    newPassword: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(72, "Password must be at most 72 characters"),
    confirmPassword: z.string().min(1, "Please confirm your password"),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

type ResetPasswordValues = z.infer<typeof resetPasswordSchema>;

export function PatientResetPasswordPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantSlug = searchParams.get("tenantSlug");
  const next = searchParams.get("next");
  const rawIdentifier =
    searchParams.get("identifier") ?? searchParams.get("email") ?? "";
  const identifier = useMemo(
    () => parsePatientIdentifier(rawIdentifier),
    [rawIdentifier],
  );
  // Where the code went: from the forgot-password page, then from a resend.
  const [delivery, setDelivery] = useState<{
    deliveredVia?: string | null;
    maskedPhone?: string | null;
  }>(() => ({
    deliveredVia: searchParams.get("via"),
    maskedPhone: searchParams.get("to"),
  }));
  const deliveryNote = identifier
    ? describeCodeDelivery({
        identifier,
        deliveredVia: delivery.deliveredVia,
        maskedPhone: delivery.maskedPhone,
      })
    : null;
  // After a mobile code is verified: the proof, and who is on the number.
  const [verification, setVerification] =
    useState<PatientMobileVerification | null>(null);
  const [chosenProfileId, setChosenProfileId] = useState<string | null>(null);
  const [isResending, setIsResending] = useState(false);
  // The forgot-password page has just sent a code.
  const [resendCooldown, setResendCooldown] = useState(30);

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setResendCooldown((current) => (current > 0 ? current - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);
  const forgotHref = useMemo(() => {
    const url = new URL(
      patientPortalRoutes.forgotPassword,
      "https://patient.local",
    );
    if (tenantSlug) {
      url.searchParams.set("tenantSlug", tenantSlug);
    }
    if (next) {
      url.searchParams.set("next", next);
    }
    if (rawIdentifier) {
      url.searchParams.set("identifier", rawIdentifier);
    }
    return `${url.pathname}${url.search}`;
  }, [rawIdentifier, next, tenantSlug]);
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      code: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const handleResendCode = async () => {
    if (!identifier || isResending || resendCooldown > 0) {
      return;
    }
    try {
      setIsResending(true);
      const response = await requestPatientPasswordReset({
        identifier: identifier.value,
      });
      setDelivery({
        deliveredVia: response.deliveredVia,
        maskedPhone: response.maskedPhone,
      });
      setVerification(null);
      setChosenProfileId(null);
      setValue("code", "", { shouldValidate: false });
      clearErrors();
      setResendCooldown(30);
    } catch (error) {
      setError("root", {
        type: "server",
        message:
          error instanceof Error
            ? error.message
            : "Unable to resend the verification code right now.",
      });
    } finally {
      setIsResending(false);
    }
  };

  const onSubmit = async (values: ResetPasswordValues) => {
    if (!identifier) {
      setError("root", {
        type: "server",
        message:
          "Mobile number or email is missing. Please start the reset flow again.",
      });
      return;
    }

    try {
      if (identifier.kind === "email") {
        await resetPatientPassword({
          email: identifier.value,
          code: values.code,
          newPassword: values.newPassword,
        });
      } else {
        // Mobile: verify the code once, then reset the chosen member's password.
        const verified =
          verification ??
          (await verifyPatientMobileCode({
            phone: identifier.value,
            code: values.code,
            purpose: "password_reset",
          }));
        setVerification(verified);
        const patientId =
          chosenProfileId ??
          profileToUseAutomatically(verified.profiles, "password_reset");
        if (!patientId) {
          // Several people share the number: ask whose password this is.
          return;
        }
        await resetPatientPassword({
          verificationToken: verified.verificationToken,
          patientId,
          newPassword: values.newPassword,
        });
      }

      router.push(
        buildPatientPostAuthPath({
          next,
          tenantSlug,
        }),
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to reset your password right now.";

      if (message.toLowerCase().includes("expired")) {
        setVerification(null);
      }

      if (message.toLowerCase().includes("otp")) {
        setError("code", { type: "server", message });
        return;
      }

      setError("root", { type: "server", message });
    }
  };

  const needsProfileChoice =
    verification !== null &&
    !profileToUseAutomatically(verification.profiles, "password_reset");

  return (
    <PatientAuthShell
      title="Reset Password"
      description="Enter the verification code we sent you along with your new patient password."
      backHref={forgotHref}
      backLabel="Back"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
        {errors.root?.message ? (
          <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-lg">
            {errors.root.message}
          </div>
        ) : null}

        {deliveryNote ? (
          <div className="rounded-lg bg-gray-50 dark:bg-zinc-900 px-4 py-3 text-sm text-gray-600 dark:text-zinc-300">
            {deliveryNote}
          </div>
        ) : null}

        <div className="space-y-2">
          <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
            Verification Code <span className="text-red-500">*</span>
          </label>
          <Input
            type="text"
            inputMode="numeric"
            maxLength={6}
            readOnly={verification !== null}
            {...register("code")}
            autoComplete="one-time-code"
            className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800 tracking-[0.4em] text-center"
            placeholder="••••••"
            aria-invalid={!!errors.code}
          />
          {errors.code?.message ? (
            <p className="text-xs text-red-500">{errors.code.message}</p>
          ) : null}
          {identifier ? (
            <div className="pt-1">
              <button
                type="button"
                onClick={handleResendCode}
                disabled={isResending || resendCooldown > 0}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[var(--brand-primary)] transition-colors hover:opacity-80 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${isResending ? "animate-spin" : ""}`}
                />
                {isResending
                  ? "Resending..."
                  : resendCooldown > 0
                    ? `Resend Code in ${resendCooldown}s`
                    : "Resend Code"}
              </button>
            </div>
          ) : null}
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
            New Password <span className="text-red-500">*</span>
          </label>
          <PasswordInput
            {...register("newPassword")}
            autoComplete="new-password"
            className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
            placeholder="At least 8 characters"
            aria-invalid={!!errors.newPassword}
          />
          {errors.newPassword?.message ? (
            <p className="text-xs text-red-500">{errors.newPassword.message}</p>
          ) : null}
        </div>

        <div className="space-y-2">
          <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
            Confirm Password <span className="text-red-500">*</span>
          </label>
          <PasswordInput
            {...register("confirmPassword")}
            autoComplete="new-password"
            className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
            placeholder="Re-enter your password"
            aria-invalid={!!errors.confirmPassword}
          />
          {errors.confirmPassword?.message ? (
            <p className="text-xs text-red-500">
              {errors.confirmPassword.message}
            </p>
          ) : null}
        </div>

        {needsProfileChoice && verification ? (
          <PatientProfileChooser
            profiles={verification.profiles}
            selectableIds={verification.profiles.map(
              (profile) => profile.patientId,
            )}
            selectedId={chosenProfileId}
            onSelect={setChosenProfileId}
            disabledNote=""
          />
        ) : null}

        <Button
          type="submit"
          disabled={isSubmitting || (needsProfileChoice && !chosenProfileId)}
          className="w-full text-white h-12 text-sm font-semibold shadow-lg"
          style={{ backgroundColor: "var(--brand-primary)" }}
        >
          {isSubmitting ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            "Reset Password"
          )}
        </Button>
      </form>
    </PatientAuthShell>
  );
}
