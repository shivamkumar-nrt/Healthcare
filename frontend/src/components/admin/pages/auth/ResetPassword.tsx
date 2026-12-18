"use client";
/* eslint-disable react-hooks/refs */

import { Routes } from "@/config/routes";
import { useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { Lock, ArrowLeft, Loader2, KeyRound } from "lucide-react";
import React, { useMemo, useState, useRef, Suspense } from "react";
import { authService } from "@/services/auth.service";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { usePasswordPolicy } from "@/hooks/use-password-policy";
import {
  describePasswordPolicy,
  type PasswordPolicy,
} from "@/lib/password-policy";
import {
  buildNewPasswordSchema,
  MAX_PASSWORD_LENGTH,
  otpCodeSchema,
  resolveStaffAuthErrorField,
} from "@/lib/staff-auth-forms";
import { useTheme } from "@/contexts/ThemeContext";

/**
 * Held to the clinic's own password policy once it has loaded. A setup link
 * (`?token=`, emailed when a tenant is created) is its own proof, so no code
 * is asked for then.
 */
function buildResetPasswordSchema(
  policy: PasswordPolicy | null,
  requireCode: boolean,
) {
  return z
    .object({
      code: requireCode ? otpCodeSchema : z.string(),
      newPassword: buildNewPasswordSchema(policy),
      confirmPassword: z
        .string()
        .min(1, "Please confirm your password")
        .max(MAX_PASSWORD_LENGTH),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ["confirmPassword"],
      message: "Passwords do not match",
    });
}

type ResetPasswordValues = z.infer<ReturnType<typeof buildResetPasswordSchema>>;

function ResetPasswordContent() {
  const router = useRouter();
  const { appName } = useTheme();
  const searchParams = useSearchParams();
  const email = searchParams.get("email");
  const setupToken = searchParams.get("token");
  const isSetup = Boolean(setupToken);

  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const { policy } = usePasswordPolicy();
  const resetPasswordSchema = useMemo(
    () => buildResetPasswordSchema(policy, !isSetup),
    [policy, isSetup],
  );
  const {
    register,
    handleSubmit,
    setValue,
    setFocus,
    setError: setFieldError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: {
      code: "",
      newPassword: "",
      confirmPassword: "",
    },
  });

  const inputRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  const handleInputChange = (index: number, value: string) => {
    const normalizedValue = value.replace(/\D/g, "");
    if (normalizedValue.length > 1) return;

    const newOtp = [...otp];
    newOtp[index] = normalizedValue;
    setOtp(newOtp);
    setValue("code", newOtp.join(""), { shouldValidate: true });

    if (normalizedValue.length === 1 && index < 5) {
      inputRefs[index + 1].current?.focus();
    }
  };

  const handleKeyDown = (
    index: number,
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "Backspace" && !otp[index] && index > 0) {
      inputRefs[index - 1].current?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    e.preventDefault();
    const pastedData = e.clipboardData.getData("text/plain").replace(/\D/g, "");
    if (!pastedData || pastedData.length === 0) return;

    const codeArray = pastedData.slice(0, 6).split("");
    const newOtp = [...otp];
    codeArray.forEach((char, index) => {
      if (index < 6) {
        newOtp[index] = char;
      }
    });

    setOtp(newOtp);
    setValue("code", newOtp.join(""), { shouldValidate: true });
    const nextIndex = Math.min(codeArray.length, 5);
    inputRefs[nextIndex].current?.focus();
  };

  const onSubmit = async (values: ResetPasswordValues) => {
    if (setupToken) {
      setError("");
      setSuccess("");
      try {
        await authService.setupPassword({
          token: setupToken,
          newPassword: values.newPassword,
        });
        setSuccess("Your password has been set. Redirecting to sign in...");
        setTimeout(() => {
          router.push(Routes.Login);
        }, 2000);
      } catch (err) {
        const message =
          err instanceof Error ? err.message : "An unexpected error occurred";
        if (resolveStaffAuthErrorField(message) === "newPassword") {
          setFieldError("newPassword", { type: "server", message });
          setFocus("newPassword");
          return;
        }
        setError(message);
      }
      return;
    }

    if (!email) {
      setError("Email is missing. Please start the recovery process again.");
      return;
    }

    setError("");
    setSuccess("");

    try {
      await authService.resetPassword({
        email,
        code: values.code,
        newPassword: values.newPassword,
      });

      setSuccess(
        "Your password has been reset successfully. Redirecting to login...",
      );

      setTimeout(() => {
        router.push(Routes.Login);
      }, 2000);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred";
      const field = resolveStaffAuthErrorField(message);
      if (field === "newPassword") {
        setFieldError("newPassword", { type: "server", message });
        setFocus("newPassword");
        return;
      }
      if (field === "code") {
        setFieldError("code", { type: "server", message });
      } else {
        setError(message);
      }
      inputRefs[0].current?.focus();
    }
  };

  const onInvalid = () => {
    if (errors.code) {
      inputRefs[0].current?.focus();
      return;
    }

    if (errors.newPassword) {
      setFocus("newPassword");
      return;
    }

    if (errors.confirmPassword) {
      setFocus("confirmPassword");
    }
  };

  return (
    <div className="min-h-screen w-full flex bg-white dark:bg-black">
      {/* Left Side */}
      <div
        className="hidden lg:flex lg:w-1/2 xl:w-3/5 relative overflow-hidden p-12 flex-col justify-between"
        style={{ backgroundColor: "var(--brand-primary)" }}
      >
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-0 left-0 w-96 h-96 bg-white rounded-full -translate-x-1/2 -translate-y-1/2"></div>
          <div className="absolute bottom-0 right-0 w-96 h-96 bg-white rounded-full translate-x-1/2 translate-y-1/2"></div>
        </div>

        <div className="relative z-10">
          <div className="flex items-center gap-3 mb-12">
            <div className="w-12 h-12 bg-white/20 backdrop-blur-sm rounded-xl flex items-center justify-center">
              <Lock className="w-6 h-6 text-white" />
            </div>
            <span className="text-2xl font-bold text-white">
              {appName} Admin
            </span>
          </div>

          <div className="max-w-lg">
            <h1 className="text-4xl xl:text-5xl font-bold text-white mb-6 leading-tight">
              {isSetup ? "Set Your Password" : "Create New Password"}
            </h1>
            <p className="text-lg text-white/90 leading-relaxed">
              {isSetup
                ? "Your clinic account is ready. Choose a password to finish setting it up, then sign in."
                : "If an account exists for this email, a reset code has been sent to it. Enter the code along with your new password below."}
            </p>
          </div>
        </div>

        <div className="relative z-10">
          <p className="text-white/70 text-sm">
            © {new Date().getFullYear()} {appName}. All rights reserved.
          </p>
        </div>
      </div>

      {/* Right Side */}
      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-white dark:bg-black relative overflow-hidden">
        {/* Mobile Header Gradient */}
        <div
          className="lg:hidden absolute top-0 left-0 right-0 h-1/2 overflow-hidden"
          style={{ backgroundColor: "var(--brand-primary)" }}
        >
          <div className="absolute inset-0 opacity-10">
            <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full translate-x-1/2 -translate-y-1/2"></div>
            <div className="absolute top-1/2 left-0 w-48 h-48 bg-white rounded-full -translate-x-1/2"></div>
          </div>
        </div>

        <div className="w-full max-w-md relative z-10">
          <div className="lg:hidden text-center mb-8 pt-12">
            <div className="w-20 h-20 mx-auto bg-white/20 backdrop-blur-lg rounded-2xl flex items-center justify-center mb-4 shadow-xl border border-white/30">
              <Lock className="w-10 h-10 text-white drop-shadow-lg" />
            </div>
            <h1
              className="text-2xl font-bold text-white mb-3"
              style={{ textShadow: "0 2px 10px rgba(0,0,0,0.3)" }}
            >
              {isSetup ? "Set Password" : "New Password"}
            </h1>
          </div>

          <div className="bg-white dark:bg-black rounded-2xl p-6 md:p-8">
            <button
              onClick={() =>
                router.push(isSetup ? Routes.Login : Routes.ForgotPassword)
              }
              className="flex items-center gap-2 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white mb-6 transition-colors"
              type="button"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="text-sm">Back</span>
            </button>

            <div className="mb-8 hidden lg:block">
              <h2 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-2">
                {isSetup ? "Set Your Password" : "Reset Password"}
              </h2>
              <p className="text-gray-600 dark:text-zinc-400">
                {isSetup
                  ? "Choose a password for your new account."
                  : "Enter your 6-digit code and a new password."}
              </p>
            </div>

            <form
              onSubmit={handleSubmit(onSubmit, onInvalid)}
              className="space-y-6"
            >
              {error && (
                <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-lg">
                  {error}
                </div>
              )}
              {success && (
                <div className="p-3 text-sm text-green-600 bg-green-50 dark:bg-green-900/20 rounded-lg">
                  {success}
                </div>
              )}

              {/* OTP Input Boxes — not needed when the setup link is the proof */}
              <div className={isSetup ? "hidden" : "space-y-2"}>
                <input type="hidden" {...register("code")} />
                <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
                  Reset Code <span className="text-red-500">*</span>
                </label>
                <div className="flex gap-2 md:gap-3 justify-center">
                  {inputRefs.map((ref, index) => (
                    <input
                      key={index}
                      ref={ref}
                      type="text"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      autoComplete={index === 0 ? "one-time-code" : "off"}
                      aria-label={`Digit ${index + 1} of 6`}
                      maxLength={1}
                      value={otp[index]}
                      className="w-10 h-10 md:w-12 md:h-12 text-center text-lg md:text-xl font-semibold bg-white dark:bg-zinc-900 border-2 border-gray-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-offset-2 dark:focus:ring-offset-black transition-all text-gray-900 dark:text-white"
                      onChange={(e) => handleInputChange(index, e.target.value)}
                      onKeyDown={(e) => handleKeyDown(index, e)}
                      onPaste={handlePaste}
                      onFocus={(e) => {
                        e.target.style.borderColor = "var(--brand-primary)";
                        e.target.style.boxShadow = `0 0 0 2px var(--brand-primary)`;
                      }}
                      onBlur={(e) => {
                        e.target.style.borderColor = "";
                        e.target.style.boxShadow = "";
                      }}
                    />
                  ))}
                </div>
                {errors.code ? (
                  <p className="text-xs text-red-500 text-center">
                    {errors.code.message}
                  </p>
                ) : null}
              </div>

              {/* New Password */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
                  New Password <span className="text-red-500">*</span>
                </label>
                <PasswordInput
                  {...register("newPassword")}
                  leftIcon={<KeyRound className="h-5 w-5 text-gray-400" />}
                  className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                  placeholder={
                    policy
                      ? `At least ${policy.minPasswordLength} characters`
                      : "Choose a new password"
                  }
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

              {/* Confirm Password */}
              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
                  Confirm Password <span className="text-red-500">*</span>
                </label>
                <PasswordInput
                  {...register("confirmPassword")}
                  leftIcon={<KeyRound className="h-5 w-5 text-gray-400" />}
                  className="h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                  placeholder="Retype your new password"
                  aria-invalid={!!errors.confirmPassword}
                />
                {errors.confirmPassword ? (
                  <p className="text-xs text-red-500">
                    {errors.confirmPassword.message}
                  </p>
                ) : null}
              </div>

              <Button
                type="submit"
                disabled={isSubmitting || !!success}
                className="w-full text-white h-12 text-sm font-semibold shadow-lg"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isSetup ? (
                  "Set Password"
                ) : (
                  "Reset Password"
                )}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function ResetPassword() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <Loader2 className="w-8 h-8 animate-spin text-primary" />
        </div>
      }
    >
      <ResetPasswordContent />
    </Suspense>
  );
}
