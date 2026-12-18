"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useRouter, useSearchParams } from "next/navigation";
import { Routes } from "@/config/routes";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { ArrowLeft, Loader2, Lock, QrCode } from "lucide-react";
import QRCode from "qrcode";
import { toast } from "sonner";
import { authService } from "@/services/auth.service";
import { useTheme } from "@/contexts/ThemeContext";
import {
  buildTenantAwareRedirect,
  navigateAfterSignIn,
  resolveTenantSlug,
} from "@/lib/auth-redirect";
import {
  otpCodeSchema,
  resolveStaffAuthErrorField,
} from "@/lib/staff-auth-forms";

const codeFormSchema = z.object({ code: otpCodeSchema });
type CodeFormValues = z.infer<typeof codeFormSchema>;

export default function AuthenticatorSetup({
  managed = false,
}: {
  managed?: boolean;
}) {
  const router = useRouter();
  const { appName } = useTheme();
  const searchParams = useSearchParams();
  const challengeToken = searchParams.get("challengeToken");
  const tenantSlug = searchParams.get("tenantSlug") ?? undefined;

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  // Enrolment must start once: each start issues a new secret, so a second
  // start (React StrictMode, a remount) left the QR on screen out of step
  // with the secret the server would check against.
  const enrollmentStarted = useRef(false);
  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors, isSubmitting: submitting },
  } = useForm<CodeFormValues>({
    resolver: zodResolver(codeFormSchema),
    defaultValues: { code: "" },
  });
  const [setupToken, setSetupToken] = useState("");
  const [secret, setSecret] = useState("");
  const [otpauthUri, setOtpauthUri] = useState("");
  const [qrCodeUrl, setQrCodeUrl] = useState("");
  const [showManualSetup, setShowManualSetup] = useState(false);
  const managedReturnPath = useMemo(() => {
    if (typeof window === "undefined") {
      return "/account/profile";
    }

    const hostname = window.location.hostname;
    if (hostname === "localhost") {
      return "/account/profile";
    }

    if (hostname.endsWith(".localhost")) {
      const subdomain = hostname.split(".")[0];
      return subdomain === "admin"
        ? "/account/profile"
        : Routes.DashboardOverview;
    }

    return hostname.startsWith("admin.")
      ? "/account/profile"
      : Routes.DashboardOverview;
  }, []);

  useEffect(() => {
    if (!managed && !challengeToken) {
      setError("Missing enrollment challenge. Please login again.");
      setLoading(false);
      return;
    }
    if (enrollmentStarted.current) {
      return;
    }
    enrollmentStarted.current = true;

    const startEnrollment = async () => {
      try {
        setLoading(true);
        if (managed) {
          const response = await authService.startAuthenticatorChange();
          setSecret(response.secret);
          setOtpauthUri(response.otpauthUri);
          return;
        }

        if (!challengeToken) {
          throw new Error("Missing enrollment challenge. Please login again.");
        }

        const response = await authService.startAuthenticatorEnrollment({
          challengeToken,
        });

        setSetupToken(response.challengeToken);
        setSecret(response.secret);
        setOtpauthUri(response.otpauthUri);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to start setup");
      } finally {
        setLoading(false);
      }
    };

    void startEnrollment();
  }, [challengeToken, managed]);

  useEffect(() => {
    if (!otpauthUri) return;

    const generateQr = async () => {
      try {
        const dataUrl = await QRCode.toDataURL(otpauthUri, {
          width: 220,
          margin: 1,
        });
        setQrCodeUrl(dataUrl);
      } catch {
        setError(
          "The QR code could not be drawn. Use \"Show manual setup\" and type the setup key into your app instead.",
        );
      }
    };

    void generateQr();
  }, [otpauthUri]);

  const handleVerify = async ({ code }: CodeFormValues) => {
    if (!managed && !setupToken) return;

    try {
      setError("");

      if (managed) {
        await authService.verifyAuthenticatorChange({ code });
        toast.success("Authenticator app updated successfully");
        router.push(managedReturnPath);
        return;
      }

      const response = await authService.verifyAuthenticatorEnrollment({
        challengeToken: setupToken,
        code,
      });

      if (!response.access_token) {
        throw new Error("Authentication token missing in enrollment response");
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
        err instanceof Error ? err.message : "Failed to verify authenticator";
      if (resolveStaffAuthErrorField(message) === "code") {
        setFieldError("code", { type: "server", message });
      } else {
        setError(message);
      }
    }
  };

  return (
    <div className="min-h-screen w-full flex bg-white dark:bg-black">
      <div className="hidden lg:flex lg:w-1/2 xl:w-3/5 relative overflow-hidden p-12 flex-col justify-between bg-primary">
        <div className="absolute inset-0 opacity-10">
          <div className="absolute top-0 left-0 w-96 h-96 bg-white rounded-full -translate-x-1/2 -translate-y-1/2" />
          <div className="absolute bottom-0 right-0 w-96 h-96 bg-white rounded-full translate-x-1/2 translate-y-1/2" />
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
              Complete Your 2FA Setup
            </h1>
            <p className="text-lg text-white/90 leading-relaxed">
              Your tenant policy requires authenticator app verification. Scan
              the QR code and enter your 6-digit code to continue.
            </p>
          </div>
        </div>

        <div className="relative z-10">
          <p className="text-white/70 text-sm">
            © {new Date().getFullYear()} {appName}. All rights reserved.
          </p>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-white dark:bg-black relative overflow-hidden">
        <div className="lg:hidden absolute top-0 left-0 right-0 h-1/2 overflow-hidden bg-primary">
          <div className="absolute inset-0 opacity-10">
            <div className="absolute top-0 right-0 w-64 h-64 bg-white rounded-full translate-x-1/2 -translate-y-1/2" />
            <div className="absolute top-1/2 left-0 w-48 h-48 bg-white rounded-full -translate-x-1/2" />
          </div>
        </div>

        <div className="w-full max-w-md relative z-10">
          <div className="bg-white dark:bg-black rounded-2xl p-6 md:p-8">
            <button
              onClick={() =>
                router.push(managed ? managedReturnPath : Routes.Login)
              }
              className="flex items-center gap-2 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white mb-6 transition-colors"
              type="button"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="text-sm">
                {managed ? "Back to profile" : "Back to login"}
              </span>
            </button>

            <div className="mb-6">
              <h2 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-2">
                {managed
                  ? "Change Authenticator App"
                  : "Set Up Authenticator App"}
              </h2>
              <p className="text-gray-600 dark:text-zinc-400 text-sm">
                Scan this QR in Google Authenticator, Microsoft Authenticator,
                or Authy.
              </p>
            </div>

            {error ? (
              <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-lg mb-4">
                {error}
              </div>
            ) : null}

            <div className="space-y-4">
              <div className="border border-gray-200 dark:border-zinc-800 rounded-lg p-4 flex flex-col items-center gap-2 bg-gray-50 dark:bg-zinc-900">
                {loading ? (
                  <div className="w-[220px] h-[220px] bg-gray-200 dark:bg-zinc-800 animate-pulse rounded" />
                ) : qrCodeUrl ? (
                  <img
                    src={qrCodeUrl}
                    alt="Authenticator setup QR"
                    className="w-[220px] h-[220px] rounded"
                  />
                ) : (
                  <div className="w-[220px] h-[220px] bg-gray-200 dark:bg-zinc-800 animate-pulse rounded" />
                )}
                <div className="flex items-center gap-1 text-xs text-gray-500 dark:text-zinc-400">
                  <QrCode className="w-3.5 h-3.5" />
                  Scan this QR code in your app
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowManualSetup((prev) => !prev)}
                className="text-xs font-medium text-primary hover:underline"
              >
                {showManualSetup
                  ? "Hide manual setup details"
                  : "Having trouble scanning? Show manual setup"}
              </button>

              {showManualSetup && (
                <div className="space-y-3 p-3 rounded-lg border border-dashed border-gray-300 dark:border-zinc-700 bg-gray-50/60 dark:bg-zinc-900/40">
                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Secret Key
                    </Label>
                    <Input
                      value={secret}
                      readOnly
                      className="bg-white dark:bg-zinc-900 font-mono text-xs"
                    />
                  </div>

                  <div>
                    <Label className="text-xs font-medium text-gray-900 dark:text-white mb-2 block">
                      Manual OTPAuth URI (Optional)
                    </Label>
                    <Input
                      value={otpauthUri}
                      readOnly
                      className="bg-white dark:bg-zinc-900 font-mono text-xs"
                    />
                  </div>
                </div>
              )}

              <form onSubmit={handleSubmit(handleVerify)} className="space-y-3">
                <div>
                  <Label
                    htmlFor="code"
                    className="text-xs font-medium text-gray-900 dark:text-white mb-2 block"
                  >
                    6-digit authenticator code
                  </Label>
                  <Input
                    id="code"
                    {...register("code")}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    disabled={loading}
                    aria-invalid={Boolean(errors.code)}
                    className="bg-white dark:bg-zinc-900"
                  />
                  {errors.code?.message ? (
                    <p className="mt-1 text-xs text-red-500">
                      {errors.code.message}
                    </p>
                  ) : null}
                </div>

                <Button
                  type="submit"
                  disabled={submitting || loading}
                  className="w-full text-white h-12 text-sm font-semibold shadow-lg bg-primary hover:bg-primary-hover"
                >
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : submitting ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : managed ? (
                    "Save and Continue"
                  ) : (
                    "Verify and Sign In"
                  )}
                </Button>
              </form>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
