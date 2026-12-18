"use client";

import { Routes } from "@/config/routes";
import {
  PHARMACY_ACCESS_DENIED,
  PHARMACY_ACCESS_DENIED_MESSAGE,
} from "@/lib/pharmacy-access";

import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Lock, Mail, Shield, Zap, BarChart3, Eye, EyeOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import JSEncrypt from "jsencrypt";
import { authService } from "@/services/auth.service";
import {
  buildTenantAwareRedirect,
  navigateAfterSignIn,
  navigateClient,
  resolveTenantSlug,
} from "@/lib/auth-redirect";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import {
  resolveDemoLoginAccounts,
  type DemoLoginAccount,
} from "@/lib/demo-login-accounts";
import {
  existingPasswordSchema,
  saveOtpNotice,
  staffEmailSchema,
} from "@/lib/staff-auth-forms";
import { parseOnboardedLoginHash } from "@/lib/onboarding-login-handoff";
import { toast } from "sonner";
import { useTheme } from "@/contexts/ThemeContext";

const loginSchema = z.object({
  email: staffEmailSchema,
  password: existingPasswordSchema,
  rememberDevice: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export default function Login() {
  const router = useRouter();
  const { appName } = useTheme();
  const [error, setError] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [throttleUntil, setThrottleUntil] = useState<number | null>(null);
  const [demoAccounts, setDemoAccounts] = useState<
    readonly DemoLoginAccount[]
  >([]);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const {
    control,
    register,
    handleSubmit,
    setFocus,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: "",
      password: "",
      rememberDevice: false,
    },
  });

  const buildAdminOnboardingRedirect = (pathWithQuery: string) => {
    const currentHost = window.location.host;
    const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN || "localhost";
    const isLocalhost = currentHost.includes("localhost");
    const portSegment = window.location.port ? `:${window.location.port}` : "";
    const protocol = window.location.protocol;

    if (isLocalhost) {
      return pathWithQuery;
    }

    return `${protocol}//admin.${rootDomain}${portSegment}${pathWithQuery}`;
  };

  useEffect(() => {
    if (!throttleUntil) {
      return;
    }

    const timer = window.setInterval(() => {
      setNowTs(Date.now());
    }, 1000);

    return () => {
      window.clearInterval(timer);
    };
  }, [throttleUntil]);

  // Sent back from the pharmacy hand-off: signed in, but the hospital runs the
  // pharmacy at none of this user's branches. Read after mount (the query is
  // not known on the server).
  useEffect(() => {
    const denied = new URLSearchParams(window.location.search).get("denied");
    if (denied === PHARMACY_ACCESS_DENIED) setError(PHARMACY_ACCESS_DENIED_MESSAGE);
  }, []);

  // Resolved after mount rather than during render: the gate reads the hostname,
  // which the server does not have, so deciding on the server would either
  // render the chips for every tenant or disagree with the client and trip a
  // hydration mismatch.
  useEffect(() => {
    setDemoAccounts(
      resolveDemoLoginAccounts(
        window.location.hostname,
        process.env.NEXT_PUBLIC_DEMO_LOGIN_TENANTS,
        process.env.NEXT_PUBLIC_DEMO_LOGIN_ACCOUNTS,
      ),
    );
  }, []);

  // Arriving from the signup success page: fill in the new owner's email and
  // say why they are here, then drop the fragment so a reload does not repeat it.
  useEffect(() => {
    const handoff = parseOnboardedLoginHash(window.location.hash);
    if (!handoff) {
      return;
    }
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${window.location.search}`,
    );
    if (handoff.email) {
      setValue("email", handoff.email, { shouldValidate: true });
      setFocus("password");
    }
    toast.success("Your clinic is ready. Sign in to open your dashboard.");
  }, [setFocus, setValue]);

  const fillDemoAccount = (account: DemoLoginAccount) => {
    setValue("email", account.email, { shouldValidate: true });
    setValue("password", account.password, { shouldValidate: true });
    setFocus("password");
  };

  const throttleSecondsRemaining = throttleUntil
    ? Math.max(0, Math.ceil((throttleUntil - nowTs) / 1000))
    : 0;
  const isThrottled = throttleSecondsRemaining > 0;

  const onSubmit = async (values: LoginFormValues) => {
    if (isThrottled) {
      const minutes = Math.ceil(throttleSecondsRemaining / 60);
      setError(
        `Too many attempts. Please wait about ${minutes} minute(s) before trying again.`,
      );
      return;
    }

    setError("");

    try {
      const encryptor = new JSEncrypt();
      const publicKey = process.env.NEXT_PUBLIC_RSA_PUBLIC_KEY;

      if (!publicKey) {
        throw new Error("Encryption key is missing");
      }

      encryptor.setPublicKey(publicKey);
      const encryptedData = encryptor.encrypt(
        JSON.stringify({
          email: values.email,
          password: values.password,
          rememberDevice: values.rememberDevice,
        }),
      );

      if (!encryptedData) {
        throw new Error("Encryption failed");
      }

      const response = await authService.login({ data: encryptedData });
      setThrottleUntil(null);
      const tenantSlug = resolveTenantSlug(response);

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
        const redirectUrl = buildAdminOnboardingRedirect(
          `/onboarding/select-plan?onboardingToken=${encodeURIComponent(response.challengeToken)}`,
        );
        navigateClient(redirectUrl, router.push);
        return;
      }

      // The code screen shows the server's own account of where the code
      // went (SMS to a masked number, or emailed because SMS is not set up).
      saveOtpNotice(
        response.challengeType === "EMAIL_OTP_CHALLENGE" ||
          response.challengeType === "SMS_OTP_CHALLENGE"
          ? response.message
          : null,
      );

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

      if (
        response.challengeType === "PASSWORD_CHANGE_REQUIRED" &&
        response.challengeToken
      ) {
        const tenantQuery = tenantSlug
          ? `&tenantSlug=${encodeURIComponent(tenantSlug)}`
          : "";
        const redirectUrl = buildTenantAwareRedirect(
          `${Routes.ForcePasswordChange}?challengeToken=${encodeURIComponent(response.challengeToken)}${tenantQuery}`,
          tenantSlug,
        );
        navigateClient(redirectUrl, router.push);
        return;
      }

      throw new Error("Unexpected login response from server");
    } catch (err: unknown) {
      const fallbackMessage = "An unexpected error occurred";
      const message = err instanceof Error ? err.message : fallbackMessage;
      const normalizedError = message.toUpperCase();
      const isRateLimited =
        normalizedError.includes("THROTTLEREXCEPTION") ||
        normalizedError.includes("TOO MANY REQUESTS") ||
        normalizedError.includes("RATE_LIMITED");

      if (isRateLimited) {
        const ttlMs = 15 * 60 * 1000;
        setThrottleUntil(Date.now() + ttlMs);
        setError(
          "Too many login attempts. Please wait 15 minutes before trying again.",
        );
        return;
      }

      setError(message);
      setFocus("email");
    }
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
              Manage Your Platform with Confidence
            </h1>
            <p className="text-lg text-white/90 mb-12 leading-relaxed">
              Powerful admin tools to streamline your workflow, monitor
              performance, and drive growth.
            </p>

            {/* Features */}
            <div className="space-y-6">
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-white font-semibold mb-1">
                    Enterprise Security
                  </h3>
                  <p className="text-white/80 text-sm">
                    Bank-level encryption and multi-factor authentication
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4">
                <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center shrink-0">
                  <Zap className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-white font-semibold mb-1">
                    Lightning Fast
                  </h3>
                  <p className="text-white/80 text-sm">
                    Optimized performance for seamless management
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-4">
                <div className="w-10 h-10 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center shrink-0">
                  <BarChart3 className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-white font-semibold mb-1">
                    Real-time Analytics
                  </h3>
                  <p className="text-white/80 text-sm">
                    Monitor your platform with comprehensive insights
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="relative z-10">
          <p className="text-white/70 text-sm">
            © {new Date().getFullYear()} {appName}. All rights reserved.
          </p>
        </div>
      </div>

      {/* Right Side - Login Form */}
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
              {appName} Admin
            </h1>
            <p
              className="text-base font-medium text-white px-4"
              style={{ textShadow: "0 2px 8px rgba(0,0,0,0.3)" }}
            >
              Powerful tools for your platform
            </p>
          </div>

          {/* Form Card */}
          <div className="bg-white dark:bg-black rounded-2xl p-6 md:p-8">
            {/* Form Header - Desktop Only */}
            <div className="mb-8 hidden lg:block">
              <h2 className="text-2xl md:text-3xl font-bold text-gray-900 dark:text-white mb-2">
                Welcome back
              </h2>
              <p className="text-gray-600 dark:text-zinc-400">
                Sign in to your account to continue
              </p>
            </div>

            {/* Form Header - Mobile */}
            <div className="mb-6 lg:hidden">
              <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-1">
                Sign In
              </h2>
              <p className="text-sm text-gray-600 dark:text-zinc-400">
                Enter your credentials to continue
              </p>
            </div>

            {/* Login Form */}
            <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
              {error && (
                <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-lg">
                  {error}
                </div>
              )}

              {/* Email Field */}
              <div className="space-y-2">
                <Label
                  htmlFor="email"
                  className="text-xs font-medium text-gray-900 dark:text-white"
                >
                  Email Address <span className="text-red-500">*</span>
                </Label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="email"
                    type="email"
                    {...register("email")}
                    placeholder="admin@example.com"
                    className="pl-10 h-11 bg-white dark:bg-zinc-900"
                    aria-invalid={!!errors.email}
                    disabled={isSubmitting || isThrottled}
                  />
                </div>
                {errors.email ? (
                  <p className="text-xs text-red-500">{errors.email.message}</p>
                ) : null}
              </div>

              {/* Password Field */}
              <div className="space-y-2">
                <Label
                  htmlFor="password"
                  className="text-xs font-medium text-gray-900 dark:text-white"
                >
                  Password <span className="text-red-500">*</span>
                </Label>
                <div className="relative">
                  <Lock className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 dark:text-zinc-500" />
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    {...register("password")}
                    placeholder="Enter your password"
                    className="pl-10 pr-10 h-11 bg-white dark:bg-zinc-900"
                    aria-invalid={!!errors.password}
                    disabled={isSubmitting || isThrottled}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 dark:text-zinc-500 hover:text-gray-600 dark:hover:text-zinc-300 transition-colors"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>
                {errors.password ? (
                  <p className="text-xs text-red-500">
                    {errors.password.message}
                  </p>
                ) : null}
              </div>

              {/* Remember Me & Forgot Password */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Controller
                    control={control}
                    name="rememberDevice"
                    render={({ field }) => (
                      <Checkbox
                        id="remember"
                        checked={field.value}
                        onCheckedChange={(checked) =>
                          field.onChange(checked === true)
                        }
                      />
                    )}
                  />
                  <Label
                    htmlFor="remember"
                    className="text-sm font-normal text-gray-600 dark:text-zinc-400 cursor-pointer"
                  >
                    Remember me
                  </Label>
                </div>
                <Link
                  href={Routes.ForgotPassword}
                  className="text-sm font-medium hover:underline transition-colors text-primary"
                >
                  Forgot password?
                </Link>
              </div>

              {/* Sign In Button */}
              <Button
                type="submit"
                disabled={isSubmitting || isThrottled}
                className="w-full text-white h-12 text-sm font-semibold shadow-lg bg-primary hover:bg-primary-hover"
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : isThrottled ? (
                  `Try again in ${Math.ceil(throttleSecondsRemaining / 60)}m`
                ) : (
                  "Sign In"
                )}
              </Button>

              {/* Demo Accounts — rendered only on an allowlisted demo tenant */}
              {demoAccounts.length > 0 ? (
                <div className="pt-2">
                  <p className="text-xs text-gray-500 dark:text-zinc-500 mb-2">
                    Demo accounts
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {demoAccounts.map((account) => (
                      <button
                        key={account.email}
                        type="button"
                        onClick={() => fillDemoAccount(account)}
                        className="rounded-full border border-gray-200 dark:border-zinc-700 px-3 py-1.5 text-xs font-medium text-gray-600 dark:text-zinc-300 hover:border-primary hover:text-primary transition-colors"
                      >
                        {account.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Support */}
              <div className="text-center pt-4">
                <p className="text-sm text-gray-600 dark:text-zinc-400">
                  Need help?{" "}
                  <a
                    href="mailto:support@klinivate.com"
                    className="font-medium hover:underline text-primary"
                  >
                    Contact Support
                  </a>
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
