"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Fingerprint,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { BrandMark } from "@/components/shared/BrandMark";
import { useTheme } from "@/contexts/ThemeContext";
import { buildOnboardingPath } from "@/lib/onboarding-storage";
import { onboardingService } from "@/services/onboarding.service";
import { secondsUntil } from "@/lib/onboarding-verify-email";

const verifyEmailSchema = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit verification code."),
});

type VerifyEmailFormValues = z.infer<typeof verifyEmailSchema>;

const OTP_LENGTH = 6;

export default function VerifyEmail() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { appName } = useTheme();
  const [otp, setOtp] = useState<string[]>(Array(OTP_LENGTH).fill(""));
  const [isVerifying, setIsVerifying] = useState(false);
  const [isVerified, setIsVerified] = useState(false);
  // Counts down to the server's own cooldown, read from the session.
  const [resendTimer, setResendTimer] = useState(0);
  const [canResend, setCanResend] = useState(false);
  const [isResending, setIsResending] = useState(false);
  const [loadingSession, setLoadingSession] = useState(true);
  const [sessionData, setSessionData] = useState<Awaited<
    ReturnType<typeof onboardingService.getRegistrationSession>
  > | null>(null);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  const verificationTokenFromQuery = searchParams.get("verificationToken");
  const verificationToken = useMemo(() => verificationTokenFromQuery ?? "", [verificationTokenFromQuery]);

  const maskedEmail = sessionData?.registration.email
    ? sessionData.registration.email.replace(/(.{2})(.*)(@.*)/, "$1***$3")
    : "your email";

  const {
    handleSubmit,
    setValue,
    setError,
    clearErrors,
    formState: { errors },
  } = useForm<VerifyEmailFormValues>({
    resolver: zodResolver(verifyEmailSchema),
    shouldFocusError: true,
    mode: "onSubmit",
    defaultValues: {
      code: "",
    },
  });

  useEffect(() => {
    if (!verificationToken) {
      router.replace("/onboarding/register");
    }
  }, [router, verificationToken]);

  useEffect(() => {
    if (!verificationToken) {
      return;
    }

    let active = true;
    setLoadingSession(true);

    void onboardingService
      .getRegistrationSession({ verificationToken })
      .then((response) => {
        if (!active) {
          return;
        }

        if (response.emailVerified && response.onboardingToken) {
          router.replace(
            buildOnboardingPath("/onboarding/select-plan", {
              onboardingToken: response.onboardingToken,
            }),
          );
          return;
        }

        setSessionData(response);
        setResendTimer(secondsUntil(response.resendAvailableAt));
      })
      .catch(() => {
        if (!active) {
          return;
        }

        setSessionData(null);
        router.replace("/onboarding/register");
      })
      .finally(() => {
        if (active) {
          setLoadingSession(false);
        }
      });

    return () => {
      active = false;
    };
  }, [router, verificationToken]);

  useEffect(() => {
    if (loadingSession) {
      return;
    }
    if (resendTimer > 0) {
      setCanResend(false);
      const timer = setTimeout(() => setResendTimer((previous) => previous - 1), 1000);
      return () => clearTimeout(timer);
    }

    setCanResend(true);
  }, [loadingSession, resendTimer]);

  useEffect(() => {
    inputRefs.current[0]?.focus();
  }, []);

  const syncCode = (digits: string[]) => {
    const value = digits.join("");
    setValue("code", value, { shouldDirty: true, shouldValidate: false });
    if (errors.code) {
      clearErrors("code");
    }
  };

  const handleChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value) || isVerified) return;

    const nextOtp = [...otp];
    nextOtp[index] = value.slice(-1);
    setOtp(nextOtp);
    syncCode(nextOtp);

    if (value && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handleKeyDown = (index: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    if (isVerified) return;

    if (event.key === "Backspace" && !otp[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }

    if (event.key === "ArrowLeft" && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }

    if (event.key === "ArrowRight" && index < OTP_LENGTH - 1) {
      inputRefs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
    if (isVerified) return;

    event.preventDefault();
    const pasteData = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, OTP_LENGTH);
    if (!pasteData) return;

    const nextOtp = [...otp];
    pasteData.split("").forEach((character, index) => {
      if (index < OTP_LENGTH) {
        nextOtp[index] = character;
      }
    });

    setOtp(nextOtp);
    syncCode(nextOtp);

    const focusIndex = Math.min(pasteData.length, OTP_LENGTH - 1);
    inputRefs.current[focusIndex]?.focus();
  };

  const handleResend = async () => {
    if (!canResend || isResending || !verificationToken) return;

    setCanResend(false);
    setIsResending(true);
    try {
      const response = await onboardingService.resendVerificationCode({ verificationToken });
      const emptyOtp = Array(OTP_LENGTH).fill("");
      setOtp(emptyOtp);
      setValue("code", "");
      clearErrors("code");
      setResendTimer(secondsUntil(response.resendAvailableAt));
      toast.success(`A new code was sent to ${maskedEmail}. The previous code no longer works.`);
      inputRefs.current[0]?.focus();
    } catch (error) {
      // Nothing was sent: say so, and let them try again.
      setCanResend(true);
      setError("code", {
        type: "server",
        message: error instanceof Error ? error.message : "We could not send a new code. Please try again.",
      });
    } finally {
      setIsResending(false);
    }
  };

  const onSubmit = async (values: VerifyEmailFormValues) => {
    if (!verificationToken) return;

    try {
      setIsVerifying(true);
      const response = await onboardingService.verifyEmail({
        verificationToken,
        code: values.code.trim(),
      });

      setIsVerified(true);
      setTimeout(() => {
        router.push(
          buildOnboardingPath("/onboarding/select-plan", {
            onboardingToken: response.onboardingToken,
          }),
        );
      }, 1200);
    } catch (error) {
      setError("code", {
        type: "manual",
        message: error instanceof Error ? error.message : "Email verification failed",
      });
    } finally {
      setIsVerifying(false);
    }
  };

  const otpFilled = otp.every((digit) => digit !== "");

  if (loadingSession) {
    return null;
  }

  return (
    <div className="min-h-screen bg-linear-to-b from-white to-gray-50 dark:from-black dark:to-zinc-950">
      <div className="border-b border-gray-200 dark:border-zinc-800 bg-white dark:bg-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <BrandMark className="w-8 h-8" />
              <span className="text-xl font-bold text-gray-900 dark:text-white">{appName}</span>
            </div>
            <div className="text-sm text-gray-600 dark:text-zinc-400">
              Already have an account?{" "}
              <button
                onClick={() => router.push("/login")}
                className="text-[var(--brand-primary)] hover:underline font-medium"
              >
                Sign in
              </button>
            </div>
          </div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
        <div className="flex items-center justify-between mb-12">
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center">
              <Check className="w-5 h-5" />
            </div>
            <div className="flex-1 h-1 bg-[var(--brand-primary)]"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-[var(--brand-primary)] text-white flex items-center justify-center font-semibold">
              2
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
              3
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
              4
            </div>
            <div className="flex-1 h-1 bg-gray-200 dark:bg-zinc-800"></div>
          </div>
          <div className="w-10 h-10 rounded-full bg-gray-200 dark:bg-zinc-800 text-gray-500 dark:text-zinc-500 flex items-center justify-center font-semibold">
            5
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2">
            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardHeader>
                <CardTitle className="text-2xl text-gray-900 dark:text-white">Verify Your Account</CardTitle>
                <CardDescription className="text-gray-600 dark:text-zinc-400">
                  We&apos;ve sent a 6-digit verification code to confirm your identity
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Verification Sent To</h3>
                  <div className="flex flex-col sm:flex-row gap-4">
                    <div className="flex items-center gap-3 px-4 py-3 rounded-lg bg-gray-50 dark:bg-zinc-800/50 border border-gray-200 dark:border-zinc-800">
                      <Mail className="w-4 h-4 text-[var(--brand-primary)]" />
                      <div>
                        <p className="text-xs text-gray-500 dark:text-zinc-500">Email</p>
                        <p className="text-sm text-gray-900 dark:text-white font-medium">{maskedEmail}</p>
                      </div>
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-lg font-semibold mb-4 text-gray-900 dark:text-white">Enter Verification Code</h3>
                  <div className="space-y-4">
                    <div className="flex gap-3" onPaste={handlePaste}>
                      {otp.map((digit, index) => (
                        <input
                          key={index}
                          ref={(element) => {
                            inputRefs.current[index] = element;
                          }}
                          type="text"
                          inputMode="numeric"
                          maxLength={1}
                          value={digit}
                          onChange={(event) => handleChange(index, event.target.value)}
                          onKeyDown={(event) => handleKeyDown(index, event)}
                          disabled={isVerified}
                          className={`w-12 h-14 sm:w-14 sm:h-16 text-center text-xl sm:text-2xl font-semibold rounded-lg border-2 outline-none transition-all
                            bg-white dark:bg-zinc-900
                            ${
                              isVerified
                                ? "border-green-500 text-green-600 dark:text-green-400"
                                : errors.code
                                  ? "border-red-400 dark:border-red-500 text-red-600 dark:text-red-400"
                                  : digit
                                    ? "border-[var(--brand-primary)] text-gray-900 dark:text-white"
                                    : "border-gray-300 dark:border-zinc-700 text-gray-900 dark:text-white"
                            }
                            focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20
                            disabled:opacity-60 disabled:cursor-not-allowed
                          `}
                        />
                      ))}
                    </div>

                    {errors.code?.message ? (
                      <p className="text-xs text-red-500 dark:text-red-400">{errors.code.message}</p>
                    ) : null}

                    {isVerified ? (
                      <div className="flex items-center gap-2 py-2">
                        <div className="w-5 h-5 rounded-full bg-green-500 flex items-center justify-center">
                          <Check className="w-3 h-3 text-white" />
                        </div>
                        <span className="text-sm font-medium text-green-600 dark:text-green-400">
                          Verified successfully! Redirecting...
                        </span>
                      </div>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-4">
                      <p className="text-sm text-gray-500 dark:text-zinc-500">Didn&apos;t receive the code?</p>
                      <button
                        type="button"
                        onClick={() => void handleResend()}
                        disabled={!canResend || isResending}
                        className={`inline-flex items-center gap-1.5 text-sm font-medium transition-colors
                          ${
                            canResend
                              ? "text-[var(--brand-primary)] hover:text-[var(--brand-primary-hover)] cursor-pointer"
                              : "text-gray-400 dark:text-zinc-600 cursor-not-allowed"
                          }`}
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        {isResending ? "Sending..." : canResend ? "Resend Code" : `Resend in ${resendTimer}s`}
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-4">
                  {!isVerified ? (
                    <div className="flex items-center gap-4">
                      <Button
                        variant="outline"
                        className="border-gray-300 dark:border-zinc-700"
                        onClick={() =>
                          router.push(
                            buildOnboardingPath("/onboarding/register", {
                              verificationToken,
                            }),
                          )
                        }
                        disabled={isVerifying}
                      >
                        <ArrowLeft className="w-4 h-4 mr-2" />
                        Back
                      </Button>
                      <Button
                        onClick={handleSubmit(onSubmit)}
                        disabled={!otpFilled || isVerifying}
                        className="flex-1 bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white disabled:opacity-50"
                      >
                        {isVerifying ? (
                          <div className="flex items-center gap-2">
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                            Verifying...
                          </div>
                        ) : (
                          <>
                            Verify &amp; Continue
                            <ArrowRight className="ml-2 w-4 h-4" />
                          </>
                        )}
                      </Button>
                    </div>
                  ) : (
                    <Button disabled className="w-full bg-green-600 text-white opacity-80">
                      <Check className="w-4 h-4 mr-2" />
                      Verified - Redirecting...
                    </Button>
                  )}
                  <p className="text-xs text-center text-gray-500 dark:text-zinc-500 mt-4">
                    Enter the 6 digits sent to your email to continue
                  </p>
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="space-y-6">
            <Card className="bg-gradient-to-br from-[var(--brand-primary)]/10 to-purple-500/10 border-[var(--brand-primary)]/20">
              <CardHeader>
                <ShieldCheck className="w-12 h-12 text-[var(--brand-primary)] mb-2" />
                <CardTitle className="text-gray-900 dark:text-white">Secure Verification</CardTitle>
              </CardHeader>
              <CardContent>
                <ul className="space-y-3">
                  <li className="flex items-start gap-2">
                    <Lock className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Each code works once, for this signup only</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Clock className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Code expires in 10 minutes</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Fingerprint className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">A code is retired after 5 wrong attempts</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Mail className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Sent to the email address you registered with</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check className="w-5 h-5 text-[var(--brand-primary)] flex-shrink-0 mt-0.5" />
                    <span className="text-sm text-gray-700 dark:text-zinc-300">Requesting a new code cancels the previous one</span>
                  </li>
                </ul>
              </CardContent>
            </Card>

            <Card className="bg-white dark:bg-zinc-900 border-gray-200 dark:border-zinc-800">
              <CardContent className="pt-6">
                <p className="text-sm text-gray-600 dark:text-zinc-400 mb-4">Need help getting started?</p>
                <Button
                  variant="outline"
                  className="w-full border-gray-300 dark:border-zinc-700"
                  onClick={() => window.open("mailto:support@klinivate.com")}
                >
                  Contact Support
                </Button>
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
}
