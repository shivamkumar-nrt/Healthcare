"use client";

import { Routes } from "@/config/routes";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Lock, ArrowLeft } from "lucide-react";
import { useRef } from "react";
import React from "react";

import { useState, useEffect, Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { authService } from "@/services/auth.service";
import {
  otpCodeSchema,
  readOtpNotice,
  resolveStaffAuthErrorField,
} from "@/lib/staff-auth-forms";
import {
  buildTenantAwareRedirect,
  navigateAfterSignIn,
  resolveTenantSlug,
} from "@/lib/auth-redirect";
import { useTheme } from "@/contexts/ThemeContext";

const otpFormSchema = z.object({ code: otpCodeSchema });
type OtpFormValues = z.infer<typeof otpFormSchema>;

function OtpVerificationContent() {
  const router = useRouter();
  const { appName } = useTheme();
  const searchParams = useSearchParams();
  const userId = searchParams.get("userId");
  const mode = searchParams.get("mode") || "email";
  const challengeToken = searchParams.get("challengeToken");
  const tenantSlug = searchParams.get("tenantSlug") ?? undefined;

  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [isResending, setIsResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [error, setError] = useState("");
  // Where the code really went, as the server reported it. A resend can move
  // an SMS sign-in to email when the clinic has no SMS set up.
  const [channel, setChannel] = useState<"email" | "sms">(
    mode === "sms" ? "sms" : "email",
  );
  const [notice, setNotice] = useState<string | null>(null);
  const {
    handleSubmit: submitForm,
    setValue,
    setError: setFieldError,
    clearErrors,
    formState: { errors, isSubmitting: isLoading },
  } = useForm<OtpFormValues>({
    resolver: zodResolver(otpFormSchema),
    defaultValues: { code: "" },
  });
  const isCodeMode = mode === "email" || mode === "sms";

  const inputRefs = [
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
    useRef<HTMLInputElement>(null),
  ];

  useEffect(() => {
    if ((mode === "email" || mode === "sms") && !userId) {
      setError("Invalid session. Please login again.");
      return;
    }

    if (mode === "auth_app" && !challengeToken) {
      setError("Invalid authenticator challenge. Please login again.");
    }
  }, [challengeToken, mode, userId]);

  useEffect(() => {
    if (isCodeMode) {
      setNotice(readOtpNotice());
    }
  }, [isCodeMode]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setResendCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendCooldown]);

  const updateOtp = (next: string[]) => {
    setOtp(next);
    setValue("code", next.join(""));
    clearErrors("code");
  };

  const handleInputChange = (index: number, rawValue: string) => {
    // Digits only; a typed character replaces what was in the box.
    const value = rawValue.replace(/\D/g, "").slice(-1);

    const newOtp = [...otp];
    newOtp[index] = value;
    updateOtp(newOtp);

    if (value.length === 1 && index < 5) {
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
    const pastedData = e.clipboardData
      .getData("text/plain")
      .replace(/\D/g, "");

    if (!pastedData || pastedData.length === 0) return;

    const codeArray = pastedData.slice(0, 6).split("");

    const newOtp = ["", "", "", "", "", ""];
    codeArray.forEach((char, index) => {
      newOtp[index] = char;
    });

    updateOtp(newOtp);

    // Focus the next empty input or the last input
    const nextIndex = Math.min(codeArray.length, 5);
    inputRefs[nextIndex].current?.focus();
  };

  const onSubmit = async ({ code }: OtpFormValues) => {
    if (isCodeMode && !userId) return;
    if (mode === "auth_app" && !challengeToken) return;

    setError("");

    try {
      const response =
        mode === "auth_app"
          ? await authService.verifyAuthenticator({
              challengeToken: challengeToken as string,
              code,
            })
          : await authService.verifyOtp({ userId: userId as string, code });

      // Set cookie
      if (!response.access_token) {
        throw new Error(
          "Authentication token missing in verification response",
        );
      }

      const redirectUrl = buildTenantAwareRedirect(
        response.requiresPaymentGate
          ? Routes.TenantPendingPayment
          : Routes.DashboardOverview,
        resolveTenantSlug(response) ?? tenantSlug,
      );
      navigateAfterSignIn(redirectUrl);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred";
      if (resolveStaffAuthErrorField(message) === "code") {
        setFieldError("code", { type: "server", message });
      } else {
        setError(message);
      }
    }
  };

  const handleResend = async () => {
    if (
      (mode !== "email" && mode !== "sms") ||
      !userId ||
      isResending ||
      resendCooldown > 0
    ) {
      return;
    }

    try {
      setIsResending(true);
      const result = await authService.resendOtp({ userId, channel });
      updateOtp(["", "", "", "", "", ""]);
      inputRefs[0].current?.focus();
      setChannel(result.channel);
      setNotice(result.message);
      setResendCooldown(30);
      toast.success(result.message);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to resend code");
    } finally {
      setIsResending(false);
    }
  };

  const handleBack = () => {
    router.push(Routes.Login);
  };

  return (
    <div className="min-h-screen w-full flex bg-white dark:bg-black">
      {/* Left Side - Branding */}
      <div className="hidden lg:flex lg:w-1/2 xl:w-3/5 relative overflow-hidden p-12 flex-col justify-between bg-primary">
        {/* Background Pattern */}
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-0 left-0 w-96 h-96 bg-white rounded-full -translate-x-1/2 -translate-y-1/2"></div>
          <div className="absolute bottom-0 right-0 w-96 h-96 bg-white rounded-full translate-x-1/2 translate-y-1/2"></div>
        </div>

        {/* Content */}
        <div className="relative z-10">
          {/* Logo */}
          <div className="flex items-center gap-3 mb-12">
            <div className="w-12 h-12 bg-white/20 backdrop-blur-sm rounded-xl flex items-center justify-center">
              <Lock className="w-6 h-6 text-white" />
            </div>
            <span className="text-2xl font-bold text-white">
              {appName} Admin
            </span>
          </div>

          {/* Hero Text */}
          <div className="max-w-lg">
            <h1 className="text-4xl xl:text-5xl font-bold text-white mb-6 leading-tight">
              Enhanced Security for Your Account
            </h1>
            <p className="text-lg text-white/90 leading-relaxed">
              {mode === "auth_app"
                ? "Open your authenticator app and enter its current code below to complete sign-in."
                : (notice ??
                  (channel === "sms"
                    ? "We have sent a verification code to the mobile number on your profile. Please enter it below to complete sign-in."
                    : "We have sent a verification code to your registered email address. Please enter it below to complete the sign-in process."))}
            </p>
          </div>
        </div>

        {/* Footer */}
        <div className="relative z-10">
          <p className="text-white/70 text-sm">
            © {new Date().getFullYear()} {appName}. All rights reserved.
          </p>
        </div>
      </div>

      {/* Right Side - OTP Form */}
      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-white dark:bg-black relative overflow-hidden">
        {/* Mobile Background Gradient Header */}
        <div className="lg:hidden absolute top-0 left-0 right-0 h-1/2 overflow-hidden bg-primary">
          {/* Pattern */}
          <div className="absolute inset-0 opacity-10">
            <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full translate-x-1/2 -translate-y-1/2"></div>
            <div className="absolute top-1/2 left-0 w-48 h-48 bg-white rounded-full -translate-x-1/2"></div>
          </div>
        </div>

        <div className="w-full max-w-md relative z-10">
          {/* Mobile Logo & Header */}
          <div className="lg:hidden text-center mb-8 pt-12">
            <div className="w-20 h-20 mx-auto bg-white/20 backdrop-blur-lg rounded-2xl flex items-center justify-center mb-4 shadow-xl border border-white/30">
              <Lock className="w-10 h-10 text-white drop-shadow-lg" />
            </div>
            <h1
              className="text-2xl font-bold text-white mb-3"
              style={{ textShadow: "0 2px 10px rgba(0,0,0,0.3)" }}
            >
              Verify Your Identity
            </h1>
            <p
              className="text-base font-medium text-white px-4"
              style={{ textShadow: "0 2px 8px rgba(0,0,0,0.3)" }}
            >
              Enter the 6-digit code we sent
            </p>
          </div>

          {/* Form Card */}
          <div className="bg-white dark:bg-black rounded-2xl p-6 md:p-8">
            {/* Back Button */}
            <button
              onClick={handleBack}
              className="flex items-center gap-2 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white mb-6 transition-colors"
              type="button"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="text-sm">Back to login</span>
            </button>

            {/* Form Header - Desktop Only */}
            <div className="mb-8 hidden lg:block">
              <h2 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-2">
                Enter Verification Code
              </h2>
              <p className="text-gray-600 dark:text-zinc-400">
                {mode === "auth_app"
                  ? "Enter the 6-digit code from your authenticator app"
                  : (notice ??
                    (channel === "sms"
                      ? "We have sent a 6-digit code to your mobile number"
                      : "We have sent a 6-digit code to your email address"))}
              </p>
            </div>

            {/* Form Header - Mobile */}
            <div className="mb-6 lg:hidden">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                Verification Code
              </h2>
              <p className="text-sm text-gray-600 dark:text-zinc-400">
                {mode === "auth_app"
                  ? "Enter the current code from your app"
                  : (notice ??
                    (channel === "sms"
                      ? "Enter the 6-digit code sent to your mobile"
                      : "Enter the 6-digit code from your email"))}
              </p>
            </div>

            {/* OTP Form */}
            <form onSubmit={submitForm(onSubmit)} className="space-y-6">
              {(error || errors.code?.message) && (
                <div
                  role="alert"
                  className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-lg"
                >
                  {error || errors.code?.message}
                </div>
              )}

              {/* OTP Input Boxes */}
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
                    aria-invalid={Boolean(errors.code)}
                    maxLength={1}
                    value={otp[index]}
                    className="w-10 h-12 md:w-12 md:h-14 text-center text-lg md:text-xl font-semibold bg-white dark:bg-zinc-900 border-2 border-gray-200 dark:border-zinc-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary focus:border-primary focus:ring-offset-2 dark:focus:ring-offset-black transition-all text-gray-900 dark:text-white"
                    onChange={(e) => handleInputChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(index, e)}
                    onPaste={handlePaste}
                  />
                ))}
              </div>

              {/* Verify Button */}
              <Button
                type="submit"
                disabled={isLoading}
                className="w-full text-white h-12 text-sm font-semibold shadow-lg bg-primary hover:bg-primary-hover"
              >
                {isLoading ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  "Verify & Continue"
                )}
              </Button>

              {/* Resend Code */}
              <div className="text-center pt-2">
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  {mode === "auth_app" ? (
                    "Open your authenticator app and use the latest code."
                  ) : (
                    <>
                      Did not receive the code?{" "}
                      <button
                        type="button"
                        onClick={handleResend}
                        disabled={isResending || resendCooldown > 0}
                        className="font-medium hover:underline text-primary disabled:opacity-60 disabled:no-underline"
                      >
                        {isResending
                          ? "Resending..."
                          : resendCooldown > 0
                            ? `Resend in ${resendCooldown}s`
                            : "Resend Code"}
                      </button>
                    </>
                  )}
                </p>
              </div>
            </form>
          </div>

          {/* Mobile Footer */}
          <div className="lg:hidden text-center mt-6">
            <p className="text-xs text-gray-500 dark:text-zinc-500">
              © {new Date().getFullYear()} {appName}. All rights reserved.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OtpVerification() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen w-full flex bg-white dark:bg-black">
          <div className="hidden lg:flex lg:w-1/2 xl:w-3/5 bg-primary" />
          <div className="flex-1 flex items-center justify-center bg-white dark:bg-black">
            <Loader2 className="w-8 h-8 animate-spin text-primary" />
          </div>
        </div>
      }
    >
      <OtpVerificationContent />
    </Suspense>
  );
}
