"use client";

import Link from "next/link";
import { ArrowLeft, HeartPulse } from "lucide-react";
import { AuthHero } from "@/components/shared/AuthHero";

/**
 * Patient auth frame — mirrors the reference login: a photo panel with the
 * burn-in headline on the left, a quiet hairline form column on the right.
 */
export function PatientAuthShell({
  title,
  description,
  backHref,
  backLabel,
  children,
}: {
  title: string;
  description: string;
  backHref?: string;
  backLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen w-full flex bg-white dark:bg-black">
      <AuthHero
        eyebrow="Patient portal"
        headline={title}
        body={description}
        bullets={[
          "Appointments, invoices and records in one place",
          "Secure sign-in with your registered mobile or email",
          "Message your clinic without picking up the phone",
        ]}
      />

      <div className="flex-1 flex items-center justify-center p-6 md:p-12 bg-white dark:bg-black relative overflow-hidden">
        <div className="w-full max-w-md relative z-10 rd-stagger">
          <div className="lg:hidden mb-8 flex items-center gap-3">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-sm bg-stone-900 text-white">
              <HeartPulse className="h-5 w-5" />
            </span>
            <span className="font-mono text-[11px] uppercase tracking-wider text-stone-500">
              Patient portal
            </span>
          </div>

          <div className="p-0 md:p-2">
            {backHref ? (
              <Link
                href={backHref}
                className="mb-6 inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider text-stone-500 transition-colors hover:text-stone-900 dark:hover:text-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{backLabel ?? "Back"}</span>
              </Link>
            ) : null}

            <div className="mb-6">
              <h2 className="font-display mb-2 text-2xl md:text-3xl font-semibold text-gray-900 dark:text-white">
                {title}
              </h2>
              <p className="text-sm text-gray-600 dark:text-zinc-400">
                {description}
              </p>
            </div>

            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
