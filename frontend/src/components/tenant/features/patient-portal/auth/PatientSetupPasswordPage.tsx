"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, EyeOff, Loader2, RefreshCw, Smartphone } from "lucide-react";
import { Controller, useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { PatientAuthShell } from "./PatientAuthShell";
import { buildPatientPostAuthPath } from "./patient-auth-routing";
import {
  completePatientPasswordSetup,
  requestPatientPasswordSetup,
  verifyPatientMobileCode,
  type PatientMobileVerification,
} from "@/services/patient-auth.service";
import {
  PATIENT_IDENTIFIER_ERROR,
  describeCodeDelivery,
  parsePatientIdentifier,
  profileToUseAutomatically,
  selectableProfiles,
  type PatientIdentifier,
} from "./patient-identifier";
import { PatientProfileChooser } from "./PatientProfileChooser";

// A mobile number works too: the clinic registers every patient with one.
const requestSetupSchema = z.object({
  identifier: z
    .string()
    .trim()
    .refine((value) => parsePatientIdentifier(value) !== null, {
      message: PATIENT_IDENTIFIER_ERROR,
    }),
});

const completeSetupSchema = z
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

type RequestSetupValues = z.infer<typeof requestSetupSchema>;
type CompleteSetupValues = z.infer<typeof completeSetupSchema>;

export function PatientSetupPasswordPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantSlug = searchParams.get("tenantSlug");
  const next = searchParams.get("next");
  const defaultIdentifier =
    searchParams.get("identifier") ?? searchParams.get("email") ?? "";
  const [requested, setRequested] = useState<PatientIdentifier | null>(null);
  const [delivery, setDelivery] = useState<{
    maskedPhone?: string | null;
    deliveredVia?: string | null;
  }>({});
  // After a mobile code is verified: the proof, and who is on the number.
  const [verification, setVerification] =
    useState<PatientMobileVerification | null>(null);
  const [chosenProfileId, setChosenProfileId] = useState<string | null>(null);
  const [setupRequested, setSetupRequested] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const requestForm = useForm<RequestSetupValues>({
    resolver: zodResolver(requestSetupSchema),
    defaultValues: {
      identifier: defaultIdentifier,
    },
  });
  const completeForm = useForm<CompleteSetupValues>({
    resolver: zodResolver(completeSetupSchema),
    defaultValues: {
      code: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  useEffect(() => {
    if (resendCooldown <= 0) {
      return;
    }

    const timer = window.setInterval(() => {
      setResendCooldown((current) => (current > 0 ? current - 1 : 0));
    }, 1000);

    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const loginHref = useMemo(() => {
    const url = new URL(patientPortalRoutes.login, "https://patient.local");
    if (tenantSlug) {
      url.searchParams.set("tenantSlug", tenantSlug);
    }
    if (next) {
      url.searchParams.set("next", next);
    }
    return `${url.pathname}${url.search}`;
  }, [next, tenantSlug]);

  const handleRequestSetup = requestForm.handleSubmit(async (values) => {
    const identifier = parsePatientIdentifier(values.identifier);
    if (!identifier) {
      return;
    }
    try {
      const response = await requestPatientPasswordSetup({
        identifier: identifier.value,
      });
      setRequested(identifier);
      setDelivery({
        maskedPhone: response.maskedPhone,
        deliveredVia: response.deliveredVia,
      });
      setVerification(null);
      setChosenProfileId(null);
      setSetupRequested(true);
      setResendCooldown(30);
    } catch (error) {
      requestForm.setError("identifier", {
        type: "server",
        message:
          error instanceof Error
            ? error.message
            : "Unable to send the setup code right now.",
      });
    }
  });

  const handleResendCode = async () => {
    if (!requested || isResending || resendCooldown > 0) {
      return;
    }

    try {
      setIsResending(true);
      // Asks again with what the patient typed. The server no longer hands
      // back a patient id (it gave away which emails have an account), so
      // email and mobile resend the same way.
      const response = await requestPatientPasswordSetup({
        identifier: requested.value,
      });
      setDelivery({
        maskedPhone: response.maskedPhone,
        deliveredVia: response.deliveredVia,
      });
      setVerification(null);
      setChosenProfileId(null);
      completeForm.setValue("code", "", { shouldValidate: false });
      completeForm.clearErrors("code");
      completeForm.clearErrors("root");
      setResendCooldown(30);
    } catch (error) {
      completeForm.setError("root", {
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

  const handleCompleteSetup = completeForm.handleSubmit(async (values) => {
    if (!requested) {
      return;
    }
    try {
      if (requested.kind === "email") {
        await completePatientPasswordSetup({
          email: requested.value,
          code: values.code,
          newPassword: values.newPassword,
        });
      } else {
        // Mobile: verify the code once, then set the chosen member's password.
        const verified =
          verification ??
          (await verifyPatientMobileCode({
            phone: requested.value,
            code: values.code,
            purpose: "password_setup",
          }));
        setVerification(verified);
        if (!selectableProfiles(verified.profiles, "password_setup").length) {
          completeForm.setError("root", {
            type: "server",
            message:
              "Everyone on this mobile number already has a password. Use Forgot password instead.",
          });
          return;
        }
        const patientId =
          chosenProfileId ??
          profileToUseAutomatically(verified.profiles, "password_setup");
        if (!patientId) {
          // Several people share the number: ask who this is for.
          return;
        }
        await completePatientPasswordSetup({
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
          : "Unable to complete password setup right now.";

      if (message.toLowerCase().includes("otp")) {
        completeForm.setError("code", { type: "server", message });
        return;
      }

      if (message.toLowerCase().includes("expired")) {
        setVerification(null);
      }

      if (message.toLowerCase().includes("already set")) {
        requestForm.setError("identifier", { type: "server", message });
        setSetupRequested(false);
        return;
      }

      completeForm.setError("root", { type: "server", message });
    }
  });

  return (
    <PatientAuthShell
      title="Set Up Password"
      description="Create your patient password using the verification code sent to your mobile number or email."
      backHref={loginHref}
      backLabel="Back to login"
    >
      {!setupRequested ? (
        <form onSubmit={handleRequestSetup} className="space-y-6">
          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
              Mobile Number or Email <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                <Smartphone className="h-5 w-5 text-gray-400" />
              </div>
              <Input
                type="text"
                autoComplete="username"
                {...requestForm.register("identifier")}
                className="pl-10 h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                placeholder="Mobile number or email address"
                aria-invalid={!!requestForm.formState.errors.identifier}
              />
            </div>
            <p className="text-xs text-gray-500 dark:text-zinc-400">
              Use the mobile number you gave the clinic.
            </p>
            {requestForm.formState.errors.identifier?.message ? (
              <p className="text-xs text-red-500">
                {requestForm.formState.errors.identifier.message}
              </p>
            ) : null}
          </div>

          <Button
            type="submit"
            disabled={requestForm.formState.isSubmitting}
            className="w-full text-white h-12 text-sm font-semibold shadow-lg"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            {requestForm.formState.isSubmitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              "Send Setup Code"
            )}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleCompleteSetup} className="space-y-6">
          {completeForm.formState.errors.root?.message ? (
            <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-lg">
              {completeForm.formState.errors.root.message}
            </div>
          ) : null}

          <div className="rounded-lg bg-gray-50 dark:bg-zinc-900 px-4 py-3 text-sm text-gray-600 dark:text-zinc-300">
            {requested
              ? describeCodeDelivery({
                  identifier: requested,
                  maskedPhone: delivery.maskedPhone,
                  deliveredVia: delivery.deliveredVia,
                })
              : null}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
              Verification Code <span className="text-red-500">*</span>
            </label>
            <Controller
              control={completeForm.control}
              name="code"
              render={({ field }) => (
                <InputOTP
                  maxLength={6}
                  value={field.value}
                  onChange={field.onChange}
                  disabled={verification !== null}
                  containerClassName="justify-start"
                >
                  <InputOTPGroup className="gap-2">
                    {Array.from({ length: 6 }).map((_, index) => (
                      <InputOTPSlot
                        key={index}
                        index={index}
                        className="h-12 w-12 rounded-lg border border-gray-200 bg-gray-50 text-base font-semibold text-gray-900 first:rounded-lg first:border last:rounded-lg last:border dark:border-zinc-800 dark:bg-zinc-900 dark:text-white md:h-14 md:w-14 md:text-lg"
                      />
                    ))}
                  </InputOTPGroup>
                </InputOTP>
              )}
            />
            {completeForm.formState.errors.code?.message ? (
              <p className="text-xs text-red-500">
                {completeForm.formState.errors.code.message}
              </p>
            ) : null}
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
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
              New Password <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <Input
                type={showNewPassword ? "text" : "password"}
                {...completeForm.register("newPassword")}
                autoComplete="new-password"
                className="h-12 bg-gray-50 pr-10 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                placeholder="At least 8 characters"
                aria-invalid={!!completeForm.formState.errors.newPassword}
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((current) => !current)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
              >
                {showNewPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            {completeForm.formState.errors.newPassword?.message ? (
              <p className="text-xs text-red-500">
                {completeForm.formState.errors.newPassword.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-2">
            <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
              Confirm Password <span className="text-red-500">*</span>
            </label>
            <div className="relative">
              <Input
                type={showConfirmPassword ? "text" : "password"}
                {...completeForm.register("confirmPassword")}
                autoComplete="new-password"
                className="h-12 bg-gray-50 pr-10 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                placeholder="Re-enter your password"
                aria-invalid={!!completeForm.formState.errors.confirmPassword}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((current) => !current)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
              >
                {showConfirmPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
            {completeForm.formState.errors.confirmPassword?.message ? (
              <p className="text-xs text-red-500">
                {completeForm.formState.errors.confirmPassword.message}
              </p>
            ) : null}
          </div>

          {verification &&
          !profileToUseAutomatically(verification.profiles, "password_setup") &&
          selectableProfiles(verification.profiles, "password_setup").length >
            0 ? (
            <PatientProfileChooser
              profiles={verification.profiles}
              selectableIds={selectableProfiles(
                verification.profiles,
                "password_setup",
              ).map((profile) => profile.patientId)}
              selectedId={chosenProfileId}
              onSelect={setChosenProfileId}
              disabledNote="password already set"
            />
          ) : null}

          <Button
            type="submit"
            disabled={
              completeForm.formState.isSubmitting ||
              (verification !== null &&
                !chosenProfileId &&
                !profileToUseAutomatically(
                  verification.profiles,
                  "password_setup",
                ))
            }
            className="w-full text-white h-12 text-sm font-semibold shadow-lg"
            style={{ backgroundColor: "var(--brand-primary)" }}
          >
            {completeForm.formState.isSubmitting ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              "Create Password"
            )}
          </Button>
        </form>
      )}
    </PatientAuthShell>
  );
}
