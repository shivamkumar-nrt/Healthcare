"use client";

import { Routes } from "@/config/routes";
import { AuthHero } from "@/components/shared/AuthHero";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Lock, ArrowLeft, Loader2, Mail } from "lucide-react";
import React, { useState } from "react";
import { authService } from "@/services/auth.service";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { staffEmailSchema } from "@/lib/staff-auth-forms";
import { useTheme } from "@/contexts/ThemeContext";

const forgotPasswordSchema = z.object({
  email: staffEmailSchema,
});

type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export default function ForgotPassword() {
  const router = useRouter();
  const { appName } = useTheme();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const {
    register,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      email: "",
    },
  });

  const onSubmit = async (values: ForgotPasswordValues) => {
    setError("");
    setSuccess("");

    try {
      await authService.forgotPassword({ email: values.email });

      setSuccess(
        "If that email is in our system, we've sent you a reset code.",
      );

      // Short delay before redirecting to code entry
      setTimeout(() => {
        router.push(
          `${Routes.ResetPassword}?email=${encodeURIComponent(values.email)}`,
        );
      }, 2000);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "An unexpected error occurred";
      setError(message);
      setFocus("email");
    }
  };

  return (
    <div className="auth-screen min-h-screen w-full flex bg-white dark:bg-black">
      {/* Left Side - Branding */}
      <AuthHero eyebrow="Account recovery" headline="Password recovery" body={"Don't worry, it happens to the best of us. Enter your email and we'll send you a recovery code."} />

      {/* Right Side - Form */}
      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-white dark:bg-black relative overflow-hidden">
        {/* Mobile Background Gradient Header */}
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
          {/* Mobile Header */}
          <div className="lg:hidden text-center mb-8 pt-12">
            <div className="w-20 h-20 mx-auto bg-white/20 backdrop-blur-lg rounded-2xl flex items-center justify-center mb-4 shadow-xl border border-white/30">
              <Lock className="w-10 h-10 text-white drop-shadow-lg" />
            </div>
            <h1
              className="text-2xl font-bold text-white mb-3"
              style={{ textShadow: "0 2px 10px rgba(0,0,0,0.3)" }}
            >
              Forgot Password
            </h1>
          </div>

          {/* Form Card */}
          <div className="bg-white dark:bg-black rounded-none p-2 md:p-4">
            <button
              onClick={() => router.push(Routes.Login)}
              className="flex items-center gap-2 text-gray-600 dark:text-zinc-400 hover:text-gray-900 dark:hover:text-white mb-6 transition-colors"
              type="button"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="text-sm">Back to login</span>
            </button>

            <div className="mb-8 hidden lg:block">
              <h2 className="font-display text-2xl md:text-3xl font-semibold tracking-tight text-gray-900 dark:text-white mb-2">
                Forgot Password
              </h2>
              <p className="text-gray-600 dark:text-zinc-400">
                Enter your email to receive a reset code.
              </p>
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
              {error && (
                <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-sm border border-red-200 dark:border-red-900/40">
                  {error}
                </div>
              )}
              {success && (
                <div className="p-3 text-sm text-green-600 bg-green-50 dark:bg-green-900/20 rounded-sm border border-red-200 dark:border-red-900/40">
                  {success}
                </div>
              )}

              <div className="space-y-2">
                <label className="text-sm font-medium text-gray-700 dark:text-zinc-300">
                  Email Address <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <Mail className="h-5 w-5 text-gray-400" />
                  </div>
                  <Input
                    type="email"
                    {...register("email")}
                    className="pl-10 h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
                    placeholder="admin@klinivate.com"
                    aria-invalid={!!errors.email}
                  />
                </div>
                {errors.email ? (
                  <p className="text-xs text-red-500">{errors.email.message}</p>
                ) : null}
              </div>

              <Button
                type="submit"
                disabled={isSubmitting || !!success}
                className="w-full h-10 text-sm font-semibold"
                style={{ backgroundColor: "var(--brand-primary)" }}
              >
                {isSubmitting ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : (
                  "Send Reset Code"
                )}
              </Button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
