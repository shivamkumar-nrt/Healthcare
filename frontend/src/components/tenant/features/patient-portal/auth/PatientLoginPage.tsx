"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { Lock, Loader2, Smartphone } from "lucide-react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { patientPortalRoutes } from "@/lib/patient-portal-paths";
import { PatientAuthShell } from "./PatientAuthShell";
import { buildPatientPostAuthPath } from "./patient-auth-routing";
import { loginPatientWithPassword } from "@/services/patient-auth.service";
import {
  PATIENT_IDENTIFIER_ERROR,
  parsePatientIdentifier,
} from "./patient-identifier";

// The clinic registers every patient with a mobile number; email is
// optional there, so either signs in here.
const patientLoginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .refine((value) => parsePatientIdentifier(value) !== null, {
      message: PATIENT_IDENTIFIER_ERROR,
    }),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

type PatientLoginValues = z.infer<typeof patientLoginSchema>;

export function PatientLoginPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const tenantSlug = searchParams.get("tenantSlug");
  const next = searchParams.get("next");
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<PatientLoginValues>({
    resolver: zodResolver(patientLoginSchema),
    defaultValues: {
      identifier:
        searchParams.get("identifier") ?? searchParams.get("email") ?? "",
      password: "",
    },
  });

  const onSubmit = async (values: PatientLoginValues) => {
    try {
      const response = await loginPatientWithPassword(values);

      if (response.challengeType === "PASSWORD_SETUP_REQUIRED") {
        const setupUrl = new URL(
          patientPortalRoutes.setupPassword,
          window.location.origin,
        );
        setupUrl.searchParams.set("identifier", values.identifier);
        if (tenantSlug) {
          setupUrl.searchParams.set("tenantSlug", tenantSlug);
        }
        if (next) {
          setupUrl.searchParams.set("next", next);
        }
        router.push(`${setupUrl.pathname}${setupUrl.search}`);
        return;
      }

      if (response.challengeType === "LOGIN_SUCCESS") {
        router.push(
          buildPatientPostAuthPath({
            next,
            tenantSlug,
          }),
        );
        return;
      }

      setError("root", {
        type: "server",
        message: response.message || "Unable to login right now.",
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unable to login right now.";
      if (message.toLowerCase().includes("credential")) {
        setError("password", { type: "server", message });
        return;
      }

      setError("root", { type: "server", message });
    }
  };

  const querySuffix = new URLSearchParams(
    Object.fromEntries(
      [
        tenantSlug ? ["tenantSlug", tenantSlug] : null,
        next ? ["next", next] : null,
      ].filter((entry): entry is [string, string] => Array.isArray(entry)),
    ),
  ).toString();
  const query = querySuffix ? `?${querySuffix}` : "";

  return (
    <PatientAuthShell
      title="Patient Login"
      description="Access your appointments, invoices, and medical records with your patient account."
    >
      <div className="auth-tabs" role="tablist">
        <button type="button" role="tab" aria-selected="true" className="auth-tab">
          Sign in
        </button>
        <Link
          href={`${patientPortalRoutes.setupPassword}${query}`}
          role="tab"
          aria-selected="false"
          className="auth-tab"
        >
          First-time setup
        </Link>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-5">
        {errors.root?.message ? (
          <div className="p-3 text-sm text-red-500 bg-red-50 dark:bg-red-900/20 rounded-sm">
            {errors.root.message}
          </div>
        ) : null}

        <div className="space-y-2">
          <label className="auth-label text-gray-900 dark:text-white">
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
              className="pl-10 h-10"
              placeholder="Mobile number or email address"
              aria-invalid={!!errors.identifier}
            />
          </div>
          {errors.identifier?.message ? (
            <p className="text-xs text-red-500">{errors.identifier.message}</p>
          ) : null}
        </div>

        <div className="space-y-2">
          <label className="auth-label text-gray-900 dark:text-white">
            Password <span className="text-red-500">*</span>
          </label>
          <PasswordInput
            {...register("password")}
            autoComplete="current-password"
            leftIcon={<Lock className="h-5 w-5 text-gray-400" />}
            className="h-10"
            placeholder="Enter your password"
            aria-invalid={!!errors.password}
          />
          {errors.password?.message ? (
            <p className="text-xs text-red-500">{errors.password.message}</p>
          ) : null}
        </div>

        <Button
          type="submit"
          disabled={isSubmitting}
          className="w-full h-10 text-sm font-medium"
        >
          {isSubmitting ? (
            <Loader2 className="w-5 h-5 animate-spin" />
          ) : (
            "Login"
          )}
        </Button>

        <div className="flex items-center justify-between gap-3 text-sm">
          <Link
            href={`${patientPortalRoutes.setupPassword}${query}`}
            className="text-[var(--brand-primary)] hover:underline"
          >
            First-time setup
          </Link>
          <Link
            href={`${patientPortalRoutes.forgotPassword}${query}`}
            className="text-[var(--brand-primary)] hover:underline"
          >
            Forgot password?
          </Link>
        </div>
      </form>
    </PatientAuthShell>
  );
}
