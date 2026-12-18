"use client";

import { useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Smartphone } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { PatientAuthShell } from "./PatientAuthShell";
import { requestPatientPasswordReset } from "@/services/patient-auth.service";
import {
  PATIENT_IDENTIFIER_ERROR,
  parsePatientIdentifier,
} from "./patient-identifier";

const forgotPasswordSchema = z.object({
  identifier: z
    .string()
    .trim()
    .refine((value) => parsePatientIdentifier(value) !== null, {
      message: PATIENT_IDENTIFIER_ERROR,
    }),
});

type ForgotPasswordValues = z.infer<typeof forgotPasswordSchema>;

export function PatientForgotPasswordPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantSlug = searchParams.get("tenantSlug");
  const next = searchParams.get("next");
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
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: {
      identifier:
        searchParams.get("identifier") ?? searchParams.get("email") ?? "",
    },
  });

  const onSubmit = async (values: ForgotPasswordValues) => {
    const identifier = parsePatientIdentifier(values.identifier);
    if (!identifier) {
      return;
    }
    try {
      const response = await requestPatientPasswordReset({
        identifier: identifier.value,
      });

      const redirectUrl = new URL(
        patientPortalRoutes.resetPassword,
        window.location.origin,
      );
      redirectUrl.searchParams.set("identifier", identifier.value);
      // Only where the code went, never the code: lets the next page say so.
      if (response.deliveredVia) {
        redirectUrl.searchParams.set("via", response.deliveredVia);
      }
      if (response.maskedPhone) {
        redirectUrl.searchParams.set("to", response.maskedPhone);
      }
      if (tenantSlug) {
        redirectUrl.searchParams.set("tenantSlug", tenantSlug);
      }
      if (next) {
        redirectUrl.searchParams.set("next", next);
      }

      router.push(`${redirectUrl.pathname}${redirectUrl.search}`);
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to start password reset right now.";
      setError("identifier", { type: "server", message });
    }
  };

  return (
    <PatientAuthShell
      title="Forgot Password"
      description="Enter your mobile number or email and we will send a verification code to reset your password."
      backHref={loginHref}
      backLabel="Back to login"
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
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
              {...register("identifier")}
              className="pl-10 h-12 bg-gray-50 dark:bg-zinc-900 border-gray-200 dark:border-zinc-800"
              placeholder="Mobile number or email address"
              aria-invalid={!!errors.identifier}
            />
          </div>
          {errors.identifier?.message ? (
            <p className="text-xs text-red-500">{errors.identifier.message}</p>
          ) : null}
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="w-full text-white h-12 text-sm font-semibold shadow-lg"
          style={{ backgroundColor: "var(--brand-primary)" }}
        >
          {isSubmitting ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            "Send Reset Code"
          )}
        </Button>
      </form>
    </PatientAuthShell>
  );
}
